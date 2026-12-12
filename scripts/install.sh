#!/usr/bin/env bash
#
# install.sh — Instalación completa de BHK WhatsApp Bot
#
# Deja el bot listo para arrancar de una sola pasada, sin pasos manuales:
#   1. Comprueba/instala git y Node.js (en Termux los instala solo)
#   2. Instala las dependencias de npm (dotenv, Baileys, etc.)
#   3. Crea el .env desde .env.example si no existe
#   4. Instala ffmpeg (Termux: binario estático; en Linux avisa si falta)
#   5. Verifica la sintaxis del proyecto
#   6. Arranca el bot (o deja todo listo con --no-start)
#
# Uso:
#   bash scripts/install.sh              # instala y arranca el bot
#   bash scripts/install.sh --no-start   # solo instala
#
# Es idempotente: puedes ejecutarlo las veces que quieras.

set -euo pipefail

REPO_URL="https://github.com/BenhackDev/bhk-whatsapp-bot.git"
DESTINO_CLON="${BHK_DIR:-$HOME/bhk-whatsapp-bot}"

info() { printf '\n→ %s\n' "$*"; }
hecho() { printf '  ✓ %s\n' "$*"; }
aviso() { printf '  ! %s\n' "$*"; }
error() { printf '\n✖ %s\n' "$*" >&2; }

# --- 0. Opciones -----------------------------------------------------------
ARRANCAR=1
for opcion in "$@"; do
    case "$opcion" in
        --no-start|--solo-instalar) ARRANCAR=0 ;;
        -h|--help)
            sed -n '3,18p' "${BASH_SOURCE[0]:-${0}}"
            exit 0
            ;;
        *)
            error "Opción desconocida: $opcion (usa --help)"
            exit 1
            ;;
    esac
done

fuente="${BASH_SOURCE[0]:-}"
if [ -n "$fuente" ]; then
    ROOT="$(cd "$(dirname "$fuente")/.." && pwd)"
else
    ROOT="$(pwd)"
fi

# ¿Estamos en Termux? (tiene $PREFIX y el comando pkg)
ES_TERMUX=0
if [ -n "${PREFIX:-}" ] && [ -d "${PREFIX}/bin" ] && command -v pkg >/dev/null 2>&1; then
    ES_TERMUX=1
fi

asegurar_cache_apt() {
    # Android borra la caché de la app cuando el espacio libre baja del umbral;
    # si /data/data/com.termux/cache/apt/archives/partial desaparece, apt falla con
    # "Could not open file .../partial/*.deb - open (2: No such file or directory)".
    local cache="${TERMUX__CACHE_DIR:-/data/data/com.termux/cache}"
    mkdir -p "$cache/apt/archives/partial" 2>/dev/null || true
}

instalar_paquete() {
    # Solo se usa en Termux: en Linux/macOS nunca instalamos paquetes del sistema.
    if [ "$ES_TERMUX" -eq 1 ]; then
        asegurar_cache_apt
        pkg install -y "$@" || true
    fi
}

node_suficiente() {
    command -v node >/dev/null 2>&1 || return 1
    node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 5) ? 0 : 1)' >/dev/null 2>&1
}

# --- 1. git ---------------------------------------------------------------
info "Comprobando git"
if command -v git >/dev/null 2>&1; then
    hecho "git $(git --version | awk '{print $3}')"
else
    aviso "git no está instalado"
    if [ "$ES_TERMUX" -ne 1 ]; then
        error "Instala git y vuelve a ejecutar el script."
        exit 1
    fi
    info "Instalando git"
    instalar_paquete git openssh
    if ! command -v git >/dev/null 2>&1; then
        error "No se pudo instalar git. Ejecuta 'pkg install -y git' y reintenta."
        exit 1
    fi
    hecho "git instalado"
fi

# --- 2. ¿Estamos dentro del proyecto? Si no, clonarlo ----------------------
if [ ! -f "$ROOT/package.json" ] || [ ! -f "$ROOT/bhk-bot.js" ]; then
    info "No encuentro el proyecto en esta carpeta; clonando en $DESTINO_CLON"
    if [ -d "$DESTINO_CLON/.git" ]; then
        hecho "ya estaba clonado"
    elif ! git clone "$REPO_URL" "$DESTINO_CLON"; then
        error "No se pudo clonar $REPO_URL"
        exit 1
    fi
    ROOT="$DESTINO_CLON"
fi

cd "$ROOT"
# --- 1b. openssh (dependencias git+ssh como libsignal) ---
if [ "$ES_TERMUX" -eq 1 ]; then
    if ! command -v ssh >/dev/null 2>&1; then
        info "Instalando openssh (necesario para libsignal)"
        instalar_paquete openssh
        if ! command -v ssh >/dev/null 2>&1; then
            aviso "openssh no se pudo instalar; 'npm install' podría fallar con libsignal."
        else
            hecho "openssh instalado"
        fi
    else
        hecho "openssh $(ssh -V 2>&1 | head -1)"
    fi
fi

hecho "proyecto: $ROOT"

# --- 3. Node.js -----------------------------------------------------------
info "Comprobando Node.js"
if node_suficiente; then
    hecho "Node $(node -v)"
else
    if command -v node >/dev/null 2>&1; then
        aviso "Node $(node -v) es anterior a la versión mínima (v22.5.0)"
    else
        aviso "Node.js no está instalado"
    fi

    if [ "$ES_TERMUX" -ne 1 ]; then
        error "Instala Node.js >= 22.5 desde https://nodejs.org y vuelve a ejecutar."
        exit 1
    fi

    info "Instalando Node.js"
    instalar_paquete nodejs
    if ! node_suficiente; then
        error "Node sigue siendo anterior a v22.5.0. Ejecuta 'pkg upgrade -y' y reintenta."
        exit 1
    fi
    hecho "Node $(node -v)"
fi

if ! command -v npm >/dev/null 2>&1; then
    error "npm no está disponible. Reinstala Node.js y vuelve a ejecutar."
    exit 1
fi

# --- 4. Dependencias de npm (dotenv incluido) -----------------------------
info "Instalando dependencias de npm (dotenv, Baileys, etc.)"
if ! npm install --no-audit --no-fund --allow-git=all; then
    error "npm install falló. Si fue un problema de red, vuelve a ejecutar el script."
    exit 1
fi
hecho "dependencias instaladas"

if [ ! -d node_modules/dotenv ]; then
    error "Falta el módulo dotenv en node_modules. Ejecuta 'npm install' y reintenta."
    exit 1
fi

# --- 5. Archivo .env ------------------------------------------------------
info "Configurando .env"
if [ -f .env ]; then
    hecho ".env ya existe (no se sobrescribe)"
elif [ -f .env.example ]; then
    cp .env.example .env
    hecho ".env creado desde .env.example"
else
    aviso "no hay .env ni .env.example; el bot usará los valores por defecto"
fi

if [ -f .env ]; then
    # tail -1: si la clave está repetida, gana la última, igual que dotenv
    clave="$(grep -E '^[[:space:]]*GEMINI_API_KEY=' .env | tail -1 | cut -d= -f2- | tr -d "\"' \r" || true)"
    if [ -z "$clave" ]; then
        aviso "GEMINI_API_KEY está vacía: el bot arranca, pero .ia/.img/.editar dirán que falta la clave."
        aviso "Consíguela gratis en https://aistudio.google.com/apikey y edítala con: nano .env"
    else
        hecho "GEMINI_API_KEY configurada"
    fi
fi

# --- 6. ffmpeg ------------------------------------------------------------
info "Comprobando ffmpeg"
if command -v ffmpeg >/dev/null 2>&1; then
    hecho "ffmpeg $(ffmpeg -version 2>/dev/null | head -1 | cut -d' ' -f3)"
elif [ -f scripts/install-ffmpeg-termux.sh ] && [ "$ES_TERMUX" -eq 1 ]; then
    info "Instalando ffmpeg estático"
    if ! bash scripts/install-ffmpeg-termux.sh; then
        aviso "No se pudo instalar ffmpeg: el bot funciona igual, pero .voz/.s/.sts lo necesitan."
        aviso "Reintenta más tarde con: bash scripts/install-ffmpeg-termux.sh"
    fi
else
    aviso "ffmpeg no encontrado: .voz/.s/.sts lo necesitan"
    aviso "Termux: bash scripts/install-ffmpeg-termux.sh"
    aviso "Debian/Ubuntu: sudo apt install -y ffmpeg"
fi

# --- 7. Verificación del proyecto ----------------------------------------
info "Verificando la sintaxis del proyecto"
if ! npm run check; then
    error "Hay errores de sintaxis: el bot no arrancaría. Revisa los archivos señalados."
    exit 1
fi

# --- 8. Opcionales --------------------------------------------------------
if ! command -v yt-dlp >/dev/null 2>&1 && [ "$ES_TERMUX" -eq 1 ]; then
    info "Instalando yt-dlp (.tiktok y .yt)"
    instalar_paquete python-yt-dlp
    if ! command -v yt-dlp >/dev/null 2>&1; then
        instalar_paquete python-pip
    fi
    if ! command -v yt-dlp >/dev/null 2>&1 && command -v pip >/dev/null 2>&1; then
        pip install -U yt-dlp >/dev/null 2>&1 || \
            pip install -U --break-system-packages yt-dlp >/dev/null 2>&1 || true
    fi
fi

if command -v yt-dlp >/dev/null 2>&1; then
    hecho "yt-dlp $(yt-dlp --version 2>/dev/null | head -1) disponible (.tiktok y .yt)"
else
    aviso "yt-dlp no está instalado: .tiktok y .yt no funcionarán (pkg install python-yt-dlp)"
fi

# --- 9. Arrancar ----------------------------------------------------------
if [ "$ARRANCAR" -eq 1 ]; then
    printf '\n▶ Arrancando el bot. Escanea el QR con WhatsApp → Dispositivos vinculados.\n'
    printf '  (Ctrl+C para detenerlo)\n\n'
    exec npm start
fi

printf '\n✔ Instalación completa. Arranca el bot con: npm start\n'
