# 📱 BHK WhatsApp Bot en Termux (Android)

Guía **completa desde cero** para instalar y ejecutar el bot en tu teléfono Android con **Termux**. No se salta ningún paso.

> **Requiere:** Android 8 o superior, ~300 MB de espacio libre. **Sin navegador**: el bot usa Baileys, nada de Chromium ni Puppeteer.

---

## 📋 Índice

1. [Instalar Termux](#1-instalar-termux)
2. [Preparar el almacenamiento](#2-preparar-el-almacenamiento)
3. [Actualizar paquetes](#3-actualizar-paquetes)
4. [Instalar los paquetes necesarios](#4-instalar-los-paquetes-necesarios)
5. [Instalar yt-dlp y ffmpeg](#5-instalar-yt-dlp-y-ffmpeg)
6. [Clonar el proyecto](#6-clonar-el-proyecto)
7. [Instalar dependencias npm](#7-instalar-dependencias-npm)
8. [Configurar variables de entorno](#8-configurar-variables-de-entorno)
9. [Ejecutar el bot](#9-ejecutar-el-bot)
10. [Mantener el bot activo (sin cerrar sesión)](#10-mantener-el-bot-activo)
11. [Actualizar el bot](#11-actualizar-el-bot)
12. [Solución de errores](#12-solución-de-errores)

---

## 1. Instalar Termux

1. Abre **F-Droid** (recomendado) o la [página oficial de Termux](https://f-droid.org/packages/com.termux/)
   > ⚠️ **No** uses la versión de Play Store: está desactualizada y da problemas.
2. Instala **Termux** y ábrelo.

## 2. Preparar el almacenamiento

Permite que Termux acceda al almacenamiento del teléfono (para compartir el QR con tu PC si quieres):

```bash
termux-setup-storage
```

Te pedirá permisos de almacenamiento: **permitir**.

## 3. Actualizar paquetes

Antes de instalar nada, asegura la caché de apt (Android la borra cuando el espacio libre baja y apt falla con `No such file or directory .../partial/`):

```bash
mkdir -p /data/data/com.termux/cache/apt/archives/partial
pkg update && pkg upgrade -y
```

Si pregunta algo, pulsa `Enter` (aceptar). Puede tardar varios minutos.

## 4. Instalar los paquetes necesarios

Necesitas `git`, `openssh` (para la dependencia `libsignal` vía git+ssh) y `python` (para yt-dlp). Node.js y ffmpeg los instala el script del paso 7:

```bash
pkg install -y git openssh python
```

Verifica:

```bash
git --version
python --version
```

## 5. Instalar yt-dlp

```bash
pip install -U yt-dlp
yt-dlp --version
```

(ffmpeg se instala automáticamente con `scripts/install.sh` en el paso 7; si prefieres instalarlo aparte: `bash scripts/install-ffmpeg-termux.sh`.)

## 6. Clonar el proyecto

```bash
cd ~
git clone https://github.com/BenhackDev/bhk-whatsapp-bot.git
cd bhk-whatsapp-bot
```

## 7. Ejecutar el instalador

```bash
bash scripts/install.sh
```

El script instala Node.js (si falta), las dependencias de npm (con `--allow-git=all`, necesario para `libsignal`), crea `.env` desde `.env.example` si no existe y instala ffmpeg (binario estático). Para solo instalar sin arrancar el bot:

```bash
bash scripts/install.sh --no-start
```

Si ya tienes ffmpeg y solo quieres reinstalarlo:

```bash
bash scripts/install-ffmpeg-termux.sh
```

## 8. Configurar variables de entorno

Si el instalador creó `.env`, edítalo:

```bash
nano .env
```

Edita al menos `GEMINI_API_KEY`:

```bash
GEMINI_API_KEY=TU-CLAVE-AQUI
```

Guarda con `Ctrl + O`, `Enter`, y sal con `Ctrl + X`.

> 💡 Sin `GEMINI_API_KEY` el bot funciona, pero `.ia`, `.img` e `.img-ia` no responden.

> 💡 **Control de logs:** puedes ajustar cuánta información ves en la terminal con `LOG_LEVEL` en `.env`:
> - `silent` → solo errores críticos
> - `info` → lo importante (por defecto)
> - `debug` → información para desarrolladores
> - `trace` → absolutamente todo (incluye logs de Baileys/SQLite)

### Base de datos local (SQLite)

No hay que instalar nada: el bot guarda usuarios, grupos y uso en `data/bhk.db`
con la base SQLite que incluye Node.js (`node:sqlite`).

```bash
node --version     # necesitas 22.5+ (24+ recomendado)
```

En **Node 22.5 – 23.3** hay que arrancar con el flag:

```bash
node --experimental-sqlite bhk-bot.js
```

En **Node 24+** funciona directo con `npm start`.

> ⚠️ `data/` está en `.gitignore`: contiene los números y grupos registrados.
> Si cambias de teléfono, copia esa carpeta (con el bot detenido) para conservar
> los usuarios y sus activaciones.

> Si `node:sqlite` no está disponible, el bot arranca igual y lo indica en el resumen inicial (sin registro ni control de acceso).

## 9. Ejecutar el bot

```bash
npm start
```

Espera a que aparezca el **código QR** en pantalla:

```
╔══════════════════════════════════════════╗
║            🤖 BHK-BOT                    ║
╚══════════════════════════════════════════╝

🖥️ Sistema       Android (Termux)
🟢 Node          v22.x (compatible)
🟢 WhatsApp      Disponible
🟡 Base de datos No configurada (funciones limitadas)
🟢 IA            Disponible
🟢 Voz           Google TTS
🟢 Descargas     Disponible

────────────────────────────────────────────

📱 Esperando escaneo QR...
```

1. Abre **WhatsApp** en el mismo teléfono
2. **Menú ⋮ → Dispositivos vinculados → Vincular dispositivo**
3. Escanea el QR

🎉 **¡El bot está corriendo en tu teléfono!**

### 🔑 Vincular con código (sin QR)

La primera vez (sin sesión) el bot pregunta en la terminal:

```
🔑 ¿Vincular con código? Escribe tu número con código de país (solo dígitos) o pulsa Enter para usar el QR:
```

- **Enter** → aparece el QR de siempre.
- **Tu número** (solo dígitos, con código de país, sin `+` ni espacios; ej. `521234567890`) → el bot pide el código y lo muestra en pantalla (`🔑 CÓDIGO DE VINCULACIÓN: XXXX...`):

  1. Abre **WhatsApp** → **Dispositivos vinculados** → **Vincular con número de teléfono**
  2. Escribe el código de 8 caracteres que muestra la terminal
  3. Espera a que el bot diga que está listo

Si no quieres que pregunte, fija el número en `.env`:

```bash
PAIRING_NUMBER=521234567890
```

En segundo plano (sin terminal interactiva, por ejemplo `nohup` o pm2) el bot no pregunta y usa el QR.

## 10. Mantener el bot activo (sin cerrar sesión)

Termux se cierra cuando bloqueas el teléfono o si la app se cierra. Soluciones:

**Opción A — No cerrar Termux:**
- Activa la opción de "mantener pantalla encendida" en el menú de Termux (icono 🔒)
- No cierres la app con el gesto de apps recientes

**Opción B — Ejecutar con `nohup` (fondo):**

```bash
cd ~/bhk-whatsapp-bot
nohup npm start > bot.log 2>&1 &
```

- Ver logs: `tail -f bot.log`
- Detener: `pkill -f bhk-bot.js`

**Opción C — `tmux` (recomendado):**

```bash
pkg install -y tmux
tmux new -s bot
npm start
```

- Salir sin cerrar: `Ctrl + B`, luego `D`
- Volver: `tmux attach -t bot`

**Opción D — App "Termux:Tasker" / Boot:** configura Termux para autoiniciar el bot al arrancar el teléfono (avanzado, busca tutoriales en YouTube).

> ⚠️ **Nota:** en Android, el sistema puede matar procesos en segundo plano. Para uso 24/7 se recomienda un VPS o una PC.

## 11. Actualizar el bot

```bash
cd ~/bhk-whatsapp-bot
git pull origin main
npm install --allow-git=all
npm start
```

**Si tras actualizar el bot sigue iniciando con la versión vieja** (errores de Chrome/Chromium o `whatsapp-web.js`), fuerza la actualización con limpieza total:

```bash
cd ~/bhk-whatsapp-bot
git reset --hard origin/main
rm -rf node_modules package-lock.json
npm install --allow-git=all
node -e "console.log(require('./package.json').version)"   # debe imprimir 1.1.0
npm start
```

> `git reset --hard` sobrescribe tus archivos locales con la versión de GitHub. Tu `.env` no se borra: está en `.gitignore`.

## 12. Solución de errores

### 🚨 Arreglo rápido: «Desconectado de WhatsApp» y no sale el QR

Tu copia tiene Baileys `7.0.0-rc14`. WhatsApp rechaza esa versión. Copia estos dos comandos y pégalos en Termux:

```bash
cd ~/bhk-whatsapp-bot
git pull && bash scripts/fix-termux.sh
```

El script arregla todo de una vez: código nuevo, Baileys `7.0.0`, ffmpeg, yt-dlp, sesión vieja y arranque. Al final debe imprimir `Baileys 7.0.0`.

Si `git pull` falla por cambios locales, ejecuta primero:

```bash
cd ~/bhk-whatsapp-bot && git checkout -- package.json package-lock.json && git pull && bash scripts/fix-termux.sh
```

Luego escanea el QR: WhatsApp > Menú > Dispositivos vinculados > Vincular dispositivo.

### Tabla de errores

| Error | Causa | Solución |
|---|---|---|
| `ECONNREFUSED` o errores de red | Sin conexión estable | Repite `pkg install` / `npm install` |
| La terminal muestra `Base de datos No disponible` en el resumen | Node sin `node:sqlite` o `data/` sin permisos | Comprueba `node --version` (22.5+; 24+ recomendado) y la ruta `DB_FILE`. Para el detalle técnico usa `LOG_LEVEL=debug` |
| `bash: schema.sql: No such file or directory` | Clon desactualizado (falta `schema.sql`) | `git pull origin main` (sección 11) y repite la importación |
| Pantalla del QR se ve cortada | Terminal pequeña | Rota el teléfono a horizontal o reduce el tamaño de letra |
| `Unknown signal 31` al instalar ffmpeg | El binario estático usa glibc y Android lo bloquea | `pkg install -y ffmpeg` (el instalador ya lo intenta primero); si falla, `bash scripts/install-ffmpeg-termux.sh` |
| `The program pip is not installed` | Falta el paquete de Python | `pkg install -y python-yt-dlp` (instala yt-dlp y deja `.tiktok`/`.yt` funcionando) |
| `Termux` se cierra al instalar | Memoria insuficiente | Cierra apps en segundo plano |
| El bot responde `El paquete está corrompido` | npm cache | `npm cache clean --force && npm install` |
| `ffmpeg: not found` | ffmpeg no instalado | `bash scripts/install-ffmpeg-termux.sh` |
| El bot se cierra solo | Android mata el proceso | Usa `tmux` o `nohup` (sección 10) |
| El QR no sale, solo dice `Desconectado de WhatsApp` | Baileys viejo: WhatsApp rechaza la conexión (código 405) | `npm install @whiskeysockets/baileys@latest && rm -rf session/session-client-one && npm start` |
| `Sesión expirada` en WhatsApp | WhatsApp cerró la sesión | Borra `session/` y vuelve a escanear el QR |
| El bot inicia con la versión vieja (`whatsapp-web.js`) o error `Browser was not found ... chrome.exe` | Actualización incompleta | Fuerza la actualización limpia (sección 11) y verifica que `package.json` diga `1.1.0` |
| `.ia` / `.img` no responden | `GEMINI_API_KEY` no configurada | Agrega `GEMINI_API_KEY=...` al `.env` (sección 8) |
| Instalación de paquetes lenta | Red lenta | Sé paciente; `pkg` retoma donde se quedó |

**¿Error raro?** Revisa el log completo:

```bash
cd ~/bhk-whatsapp-bot
npm start 2>&1 | tee error.log
```

Y abre un issue en el repositorio con el contenido de `error.log`.

---

## 🧹 Extras útiles

- **Carpeta de trabajo:** el proyecto vive en `~/bhk-whatsapp-bot`
- **Compartir el QR con tu PC:** `cd ~/bhk-whatsapp-bot` y usa `scp` o apps de captura
- **Vuelve a escanear el QR:** borra la sesión: `rm -rf session/* && npm start`
- **Actualiza yt-dlp:** `pip install -U yt-dlp` (TikTok cambia y yt-dlp se actualiza seguido)

¿Listo para dominar Termux? 🚀 Mira la serie completa en [YouTube](https://www.youtube.com/@BenhackDev).
