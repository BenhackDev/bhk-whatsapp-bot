# 📱 Termux (Android)

Guía completa para instalar el bot en **Termux** (Android).

> 📖 **Guía definitiva y detallada: [TERMUX.md](../TERMUX.md)** — no te la saltes, incluye pasos únicos para Android.

## Resumen

```bash
# 1. Actualizar e instalar
pkg update && pkg upgrade -y
pkg install -y git nodejs-lts ffmpeg python
pip install -U yt-dlp

# 2. Clonar e instalar
git clone https://github.com/BenhackDev/bhk-whatsapp-bot.git
cd bhk-whatsapp-bot
npm install

# 3. Configurar
cp .env.example .env
nano .env            # pon tu GEMINI_API_KEY

# 4. Ejecutar
npm start            # tu número (código) o Enter (QR)
```

## Vincular con código o QR

Al arrancar sin sesión, el bot pregunta en la terminal: escribe tu número con
código de país (solo dígitos, ej. `521234567890`) para recibir un código de 8
caracteres, o pulsa **Enter** para usar el QR. Si no quieres que pregunte,
define `PAIRING_NUMBER` en `.env`. En segundo plano (`nohup` sin tmux) el bot
no puede preguntar y usa el QR.

## Base de datos local (SQLite)

No hay que instalar nada: el bot crea `data/bhk.db` al arrancar con la base
que incluye Node (`node:sqlite`).

```bash
node --version     # 22.5+ (24+ recomendado)
```

En Node 22.5 – 23.3 arranca con `node --experimental-sqlite bhk-bot.js`; en
Node 24+ basta `npm start`.

> `data/` está en `.gitignore`: copia esa carpeta (con el bot detenido) para
> conservar usuarios, grupos y activaciones al cambiar de dispositivo.

## Puntos clave

- **Termux desde F-Droid**, no de Play Store
- **Sin navegador**: el bot usa Baileys — no hace falta Chromium ni Puppeteer
- **Mantener el proceso vivo:** `tmux` o `nohup` (Android mata procesos en segundo plano)
- **Actualizar:** `git pull origin main && npm install`
- **Borrar sesión:** `rm -rf session/*` y vuelve a vincular (código o QR)

## Errores comunes en Termux

| Error | Solución |
|---|---|
| QR cortado en pantalla | Rota el teléfono a horizontal |
| El bot muere al bloquear pantalla | Usa `tmux`: `tmux new -s bot` → `npm start` → `Ctrl+B` + `D` |
| `ffmpeg: not found` | `pkg install -y ffmpeg` |
