# 📥 Instalación

Guías de instalación completas:

- [**INSTALL.md**](../INSTALL.md) — Windows, Linux, macOS y Termux (guía principal)
- [**TERMUX.md**](../TERMUX.md) — Instalación paso a paso en Android (Termux)

## Resumen rápido

```bash
# 1. Clonar
git clone https://github.com/BenhackDev/bhk-whatsapp-bot.git
cd bhk-whatsapp-bot

# 2. Dependencias
npm install

# 3. Configurar
cp .env.example .env   # luego edita .env y pon tu GEMINI_API_KEY

# 4. Ejecutar
npm start              # tu número (código) o Enter (QR)
```

## Vincular WhatsApp (QR o código)

Al arrancar sin sesión, el bot pregunta en la terminal:

```
🔑 ¿Vincular con código? Escribe tu número con código de país (solo dígitos) o pulsa Enter para usar el QR:
```

- **Enter** → se muestra el QR: WhatsApp → Dispositivos vinculados → Vincular dispositivo.
- **Tu número** (solo dígitos, con código de país; ej. `521234567890`) → el bot imprime un código de 8 caracteres: WhatsApp → Dispositivos vinculados → Vincular con número de teléfono.

Para que no pregunte, pon `PAIRING_NUMBER=521234567890` en `.env`. En segundo plano (sin terminal interactiva, como `nohup` o pm2) usa el QR.

## Requisitos

| Requisito | Necesario para |
|---|---|
| Node.js ≥ 22.5 | Todo (incluye `node:sqlite`) |
| ffmpeg | Comando `.voz` |
| yt-dlp | Comandos `.tiktok` / `.tk` |
| SQLite | Incluido en Node (base local automática) |

> 🚨 **IMPORTANTE:** `session/`, `temp/` y `.env` están en `.gitignore`. Nunca los subas a GitHub.
