#!/usr/bin/env bash
#
# install-ffmpeg-termux.sh — Instala ffmpeg y ffprobe estáticos en $PREFIX/bin
# (armhf en equipos arm de 32 bits, arm64 en los de 64 bits)
#
# Por qué un binario estático y no `pkg install ffmpeg`:
# en Android, /data/data/com.termux/cache es la caché de la app y el sistema la
# borra cuando el espacio libre baja del umbral. apt descarga ahí los 66 paquetes
# de ffmpeg (142 MB) y al borrarse la carpeta falla con:
#   "Could not open file /data/data/com.termux/cache/apt/archives/partial/*.deb
#    - open (2: No such file or directory)"
# Este script evita apt, la caché y las dependencias: baja un único binario
# estático de ~15 MB (con libopus y libwebp, que es lo que usan .sts/.sta),
# verifica su md5 con el .md5 oficial y lo deja en $PREFIX/bin, que es donde
# el bot ya lo busca. Al final corre scripts/check-ffmpeg.js.
#
# Uso:  bash scripts/install-ffmpeg-termux.sh
#
# Es idempotente: si ya está instalado, lo reemplaza.

set -euo pipefail

BASE_URL="https://johnvansickle.com/ffmpeg/releases"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PREFIJO="${PREFIX:-/data/data/com.termux/files/usr}"
DESTINO="$PREFIJO/bin"

info() { printf '\n→ %s\n' "$*"; }
hecho() { printf '  %s\n' "$*"; }
error() { printf '\n✖ %s\n' "$*" >&2; }

# --- 1. Elegir el build según la arquitectura ------------------------------
case "$(uname -m)" in
    armv7l|armv8l|arm) SUFIJO=armhf ;;
    aarch64|arm64)     SUFIJO=arm64 ;;
    *)
        error "Arquitectura $(uname -m) no soportada: este script es para Termux arm."
        echo "  En Linux de escritorio usa el ffmpeg de tu distribución." >&2
        exit 1
        ;;
esac
ARCHIVO="ffmpeg-release-${SUFIJO}-static.tar.xz"

if [ ! -d "$DESTINO" ]; then
    error "No existe $DESTINO. ¿Estás dentro de Termux y con el prefijo montado?"
    exit 1
fi

# --- 1b. Primero el paquete de Termux --------------------------------------
# El binario estático de johnvansickle usa glibc. Android 12 o superior lo mata
# con "Unknown signal 31" (SIGSYS): el sistema bloquea llamadas al sistema que
# bionic no usa. Por eso se intenta primero el paquete de Termux y el estático
# queda como reserva.
intentar_pkg() {
    command -v pkg >/dev/null 2>&1 || return 1
    mkdir -p "${TERMUX__CACHE_DIR:-/data/data/com.termux/cache}/apt/archives/partial" 2>/dev/null || true
    pkg install -y ffmpeg >/dev/null 2>&1 || return 1
    command -v ffmpeg >/dev/null 2>&1 || return 1
    ffmpeg -version >/dev/null 2>&1 || return 1
    return 0
}

ffmpeg_ok() {
    command -v ffmpeg >/dev/null 2>&1 && ffmpeg -version >/dev/null 2>&1
}

verificar_con_el_bot() {
    info "Verificando con el bot"
    cd "$ROOT"
    node scripts/check-ffmpeg.js
    printf '\n✔ Listo. Prueba un .sts sin reiniciar el bot: la detección se repite en cada uso.\n'
}

if ffmpeg_ok; then
    info "ffmpeg ya funciona"
    hecho "$(ffmpeg -version 2>&1 | head -1)"
    verificar_con_el_bot
    exit 0
fi

info "Instalando ffmpeg con pkg (paquete de Termux)"
if intentar_pkg; then
    hecho "$(ffmpeg -version 2>&1 | head -1)"
    verificar_con_el_bot
    exit 0
fi
hecho "pkg no lo instaló; usando el binario estático de reserva"

# --- 2. Herramientas necesarias --------------------------------------------
info "Comprobando herramientas"
for herramienta in tar md5sum; do
    if ! command -v "$herramienta" >/dev/null 2>&1; then
        error "Falta '$herramienta'. Instálalo y vuelve a ejecutar el script."
        exit 1
    fi
done

# xz hace falta para descomprimir .tar.xz (suele venir con tar, pero no siempre).
if ! command -v xz >/dev/null 2>&1; then
    info "Falta xz; intentando instalar xz-utils (paquete pequeño)"
    if command -v pkg >/dev/null 2>&1; then
        mkdir -p "${TERMUX__CACHE_DIR:-/data/data/com.termux/cache}/apt/archives/partial" 2>/dev/null || true
        pkg install -y xz-utils || true
    fi
    if ! command -v xz >/dev/null 2>&1; then
        error "No se pudo instalar xz. Ejecuta 'pkg install -y xz-utils' y reintenta."
        exit 1
    fi
fi

descargar() {
    if command -v curl >/dev/null 2>&1; then
        curl -fL --retry 3 --retry-delay 2 -o "$2" "$1"
    elif command -v wget >/dev/null 2>&1; then
        wget -O "$2" "$1"
    else
        error "Necesitas curl o wget para descargar."
        exit 1
    fi
}

copiar_bin() {
    if command -v install >/dev/null 2>&1; then
        install -m755 "$1" "$2"
    else
        cp "$1" "$2"
        chmod 755 "$2"
    fi
}

# --- 3. Descargar en un temporal (no en la caché de apt) -------------------
mkdir -p "${TMPDIR:-$PREFIJO/tmp}" 2>/dev/null || true
TMP="$(mktemp -d "${TMPDIR:-$PREFIJO/tmp}/ffmpeg-static.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

info "Descargando $ARCHIVO (~15 MB)"
descargar "$BASE_URL/$ARCHIVO" "$TMP/$ARCHIVO"
descargar "$BASE_URL/$ARCHIVO.md5" "$TMP/$ARCHIVO.md5"

# --- 4. Verificar md5 ------------------------------------------------------
info "Verificando md5"
esperado="$(tr -d '\r' < "$TMP/$ARCHIVO.md5" | grep -oiE '[0-9a-f]{32}' | head -1 | tr 'A-F' 'a-f' || true)"
if [ -z "$esperado" ]; then
    error "No se pudo leer el md5 esperado desde $ARCHIVO.md5"
    exit 1
fi

obtenido="$(md5sum "$TMP/$ARCHIVO" | cut -d' ' -f1)"
if [ "$esperado" != "$obtenido" ]; then
    error "El md5 no coincide (esperado $esperado, obtenido $obtenido)."
    echo "  La descarga se corrompió: vuelve a ejecutar el script." >&2
    exit 1
fi
hecho "md5 OK: $obtenido"

# --- 5. Descomprimir e instalar -------------------------------------------
info "Descomprimiendo"
tar -xJf "$TMP/$ARCHIVO" -C "$TMP"

BUILD="$(ls -d "$TMP"/ffmpeg-*-${SUFIJO}-static 2>/dev/null | head -1 || true)"
if [ -z "$BUILD" ] || [ ! -f "$BUILD/ffmpeg" ]; then
    error "No se encontró el binario ffmpeg dentro del .tar.xz"
    exit 1
fi

info "Instalando en $DESTINO"
copiar_bin "$BUILD/ffmpeg" "$DESTINO/ffmpeg"
hecho "ffmpeg"
if [ -f "$BUILD/ffprobe" ]; then
    copiar_bin "$BUILD/ffprobe" "$DESTINO/ffprobe"
    hecho "ffprobe"
fi

# --- 6. Comprobar que el binario se ejecuta -------------------------------
info "Ejecutando el binario instalado"
if ! "$DESTINO/ffmpeg" -version > "$TMP/version.txt" 2>&1; then
    error "El binario estático no se ejecuta en este Android:"
    sed -n '1,5p' "$TMP/version.txt" >&2 || true
    echo "" >&2
    echo "  Probando el paquete de Termux otra vez:" >&2
    if intentar_pkg; then
        hecho "$(ffmpeg -version 2>&1 | head -1)"
        verificar_con_el_bot
        printf '\n✔ ffmpeg quedó instalado con pkg.\n'
        exit 0
    fi
    echo "  Tampoco funcionó 'pkg install -y ffmpeg'. Reintenta:" >&2
    echo "    pkg update && pkg install -y ffmpeg" >&2
    exit 1
fi
hecho "$(head -1 "$TMP/version.txt")"

# --- 7. Confirmar con el diagnóstico del bot ------------------------------
verificar_con_el_bot
