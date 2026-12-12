#!/usr/bin/env bash
#
# fix-termux.sh — Arregla de una sola vez los fallos más comunes en Termux
#
# Hace todo en orden y avisa de cada paso:
#   1. Descarta los cambios locales de package.json / package-lock.json
#   2. Trae el código nuevo de GitHub (si se puede)
#   3. Instala Baileys 7.0.0 y comprueba la versión
#   4. Instala ffmpeg con pkg (el estático se atasca en Android nuevo)
#   5. Instala yt-dlp
#   6. Borra la sesión para forzar un QR nuevo
#   7. Verifica la sintaxis y arranca el bot
#
# Uso:
#   bash scripts/fix-termux.sh              # arregla y arranca el bot
#   bash scripts/fix-termux.sh --no-start   # arregla sin arrancar
#
# Es idempotente: puedes ejecutarlo las veces que quieras.

set -euo pipefail

VERSION_BAILEYS="7.0.0"

info() { printf '\n→ %s\n' "$*"; }
hecho() { printf '  ✓ %s\n' "$*"; }
aviso() { printf '  ! %s\n' "$*"; }
error() { printf '\n✖ %s\n' "$*" >&2; }

# --- 0. Opciones -----------------------------------------------------------
ARRANCAR=1
for opcion in "$@"; do
    case "$opcion" in
        --no-start|--solo-arreglar) ARRANCAR=0 ;;
        -h|--help)
            sed -n '3,20p' "${BASH_SOURCE[0]:-${0}}"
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

if [ ! -f "$ROOT/package.json" ] || [ ! -f "$ROOT/bhk-bot.js" ]; then
    error "No encuentro el proyecto en $ROOT."
    echo "  Entra en la carpeta del bot (cd ~/bhk-whatsapp-bot) y repite." >&2
    exit 1
fi

cd "$ROOT"
echo "→ Proyecto: $ROOT"

ES_TERMUX=0
if [ -n "${PREFIX:-}" ] && [ -d "${PREFIX}/bin" ] && command -v pkg >/dev/null 2>&1; then
    ES_TERMUX=1
fi

instalar_paquete() {
    # Solo en Termux: en un PC nunca instalamos paquetes del sistema.
    if [ "$ES_TERMUX" -eq 1 ]; then
        # Android borra la caché de apt cuando baja el espacio libre.
        mkdir -p "${TERMUX__CACHE_DIR:-/data/data/com.termux/cache}/apt/archives/partial" 2>/dev/null || true
        pkg install -y "$@" || true
    fi
}

# --- 1. Código nuevo de GitHub --------------------------------------------
info "Trayendo el código nuevo de GitHub"
if [ -d .git ] && command -v git >/dev/null 2>&1; then
    # npm install cambia estos dos archivos; git pull los rechaza.
    git checkout -- package.json package-lock.json 2>/dev/null || true
    if git pull --ff-only >/dev/null 2>&1; then
        hecho "$(git log --oneline -1)"
    else
        aviso "No se pudo hacer git pull (sin red o cambios propios). Sigo con tu copia."
    fi
else
    aviso "Esta carpeta no es un repositorio git. Sigo con tu copia."
fi

# --- 2. Baileys 7.0.0 -----------------------------------------------------
info "Comprobando Baileys"
version_actual="$(node -e "try{console.log(require('@whiskeysockets/baileys/package.json').version)}catch(e){console.log('falta')}" 2>/dev/null || echo falta)"
if [ "$version_actual" = "$VERSION_BAILEYS" ]; then
    hecho "Baileys $version_actual"
else
    aviso "Baileys $version_actual no sirve: WhatsApp lo rechaza (código 405)"
    info "Instalando Baileys $VERSION_BAILEYS"
    npm install --no-audit --no-fund --allow-git=all "@whiskeysockets/baileys@$VERSION_BAILEYS" >/dev/null 2>&1 || true
    version_actual="$(node -e "try{console.log(require('@whiskeysockets/baileys/package.json').version)}catch(e){console.log('falta')}" 2>/dev/null || echo falta)"
    if [ "$version_actual" = "$VERSION_BAILEYS" ]; then
        hecho "Baileys $version_actual"
    else
        aviso "Sigue en $version_actual. Borro node_modules y lo intento otra vez."
        rm -rf node_modules
        npm install --no-audit --no-fund --allow-git=all >/dev/null 2>&1 || true
        version_actual="$(node -e "try{console.log(require('@whiskeysockets/baileys/package.json').version)}catch(e){console.log('falta')}" 2>/dev/null || echo falta)"
        if [ "$version_actual" = "$VERSION_BAILEYS" ]; then
            hecho "Baileys $version_actual"
        else
            error "No pude instalar Baileys $VERSION_BAILEYS (quedó en $version_actual)."
            echo "  Revisa la red y repite: npm install @whiskeysockets/baileys@$VERSION_BAILEYS" >&2
            exit 1
        fi
    fi
fi

# --- 3. ffmpeg ------------------------------------------------------------
info "Comprobando ffmpeg"
if command -v ffmpeg >/dev/null 2>&1 && ffmpeg -version >/dev/null 2>&1; then
    hecho "$(ffmpeg -version 2>&1 | head -1)"
else
    info "Instalando ffmpeg con pkg"
    instalar_paquete ffmpeg
    if command -v ffmpeg >/dev/null 2>&1 && ffmpeg -version >/dev/null 2>&1; then
        hecho "$(ffmpeg -version 2>&1 | head -1)"
    elif [ "$ES_TERMUX" -eq 1 ] && [ -f scripts/install-ffmpeg-termux.sh ]; then
        aviso "pkg no lo instaló. Probando la caché de apt fuera de /data/data"
        mkdir -p "$HOME/aptcache/partial" 2>/dev/null || true
        apt-get -o Dir::Cache::archives="$HOME/aptcache" install -y ffmpeg >/dev/null 2>&1 || true
        if command -v ffmpeg >/dev/null 2>&1 && ffmpeg -version >/dev/null 2>&1; then
            hecho "$(ffmpeg -version 2>&1 | head -1)"
        else
            aviso "Sin ffmpeg: .voz/.s/.sts no funcionarán. El bot arranca igual."
        fi
    fi
fi

# --- 4. yt-dlp ------------------------------------------------------------
info "Comprobando yt-dlp"
if command -v yt-dlp >/dev/null 2>&1; then
    hecho "yt-dlp $(yt-dlp --version 2>/dev/null | head -1)"
else
    info "Instalando yt-dlp"
    instalar_paquete python-yt-dlp
    if ! command -v yt-dlp >/dev/null 2>&1; then
        instalar_paquete python-pip
        if command -v pip >/dev/null 2>&1; then
            pip install -U yt-dlp >/dev/null 2>&1 || \
                pip install -U --break-system-packages yt-dlp >/dev/null 2>&1 || true
        fi
    fi
    if command -v yt-dlp >/dev/null 2>&1; then
        hecho "yt-dlp $(yt-dlp --version 2>/dev/null | head -1)"
    else
        aviso "Sin yt-dlp: .tiktok y .yt no funcionarán. El bot arranca igual."
    fi
fi

# --- 5. Sesión vieja ------------------------------------------------------
info "Borrando la sesión para pedir un QR nuevo"
if [ "$ES_TERMUX" -ne 1 ]; then
    aviso "No es Termux: no toco la sesión. Bórrala a mano si quieres un QR nuevo."
elif [ -d session ]; then
    rm -rf session
    hecho "carpeta session borrada"
else
    hecho "no había sesión guardada"
fi

# --- 6. Sintaxis ----------------------------------------------------------
info "Verificando la sintaxis del proyecto"
if npm run check >/dev/null 2>&1; then
    hecho "sintaxis correcta"
else
    error "Hay errores de sintaxis. Ejecuta 'npm run check' para ver el archivo."
    exit 1
fi

# --- 7. Arrancar ----------------------------------------------------------
if [ "$ARRANCAR" -eq 1 ]; then
    printf '\n▶ Arrancando el bot. Escanea el QR con WhatsApp → Dispositivos vinculados.\n'
    printf '  (Ctrl+C para detenerlo)\n\n'
    exec npm start
fi

printf '\n✔ Todo listo. Arranca el bot con: npm start\n'
