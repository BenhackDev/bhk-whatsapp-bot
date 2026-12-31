# 🩹 Troubleshooting — Solución de problemas

## 🚨 El bot dice «Desconectado de WhatsApp» y el QR no aparece

**Causa:** tu copia tiene Baileys `7.0.0-rc14`. WhatsApp rechaza esa versión y el bot se reconecta sin mostrar el QR. La versión correcta es `7.0.0`.

**Termux** — copia estos dos comandos y pégalos en Termux. El script arregla todo: código nuevo, Baileys 7.0.0, ffmpeg, yt-dlp, sesión vieja y arranque.

```bash
cd ~/bhk-whatsapp-bot
git pull && bash scripts/fix-termux.sh
```

Si `git pull` falla por cambios locales, salta ese paso:

```bash
cd ~/bhk-whatsapp-bot
git checkout -- package.json package-lock.json && git pull && bash scripts/fix-termux.sh
```

<details><summary>Pasos manuales, uno por uno</summary>

```bash
cd ~/bhk-whatsapp-bot
git checkout -- package.json package-lock.json
git pull
npm install
node -e "console.log(require('@whiskeysockets/baileys/package.json').version)"
rm -rf session
npm start
```
</details>

El comando `node -e ...` debe imprimir `7.0.0`. Si imprime `7.0.0-rc14`, la instalación no cambió: ejecuta el bloque corto de abajo.

**Si `git pull` falla o la versión sigue igual** — un solo comando:

```bash
cd ~/bhk-whatsapp-bot && npm install @whiskeysockets/baileys@7.0.0 && rm -rf session && npm start
```

**ffmpeg avisa `Unknown signal 31`** — el binario estático no corre en Android nuevo. El script ya prueba `pkg install -y ffmpeg` primero. Si lo haces a mano:

```bash
pkg install -y ffmpeg python-yt-dlp
```

**Windows** (PowerShell) — copia este bloque completo:

```powershell
cd $HOME\bhk-whatsapp-bot
git checkout -- package.json package-lock.json
git pull
npm install
Remove-Item -Recurse -Force session -ErrorAction SilentlyContinue
npm start
```

Cuando aparezca el QR, escanéalo con WhatsApp > Menú > Dispositivos vinculados > Vincular dispositivo. El bot es el número con el que escaneas.

## Errores de arranque

### `SyntaxError` al iniciar
El código tiene un error de sintaxis (cambios manuales, fusión de ramas, etc.).

```bash
npm run check     # muestra el archivo exacto con el error
```

Corrige el archivo señalado y vuelve a iniciar.

### `GEMINI_API_KEY no configurada en .env`
El comando `.ia`, `.img` e `.img-ia` no funcionarán sin la clave.

1. Ve a https://aistudio.google.com/apikey
2. Crea una API key gratuita
3. Agrégala al `.env`: `GEMINI_API_KEY=TU_CLAVE`
4. Reinicia el bot

### El QR no aparece (o solo dice "Desconectado de WhatsApp")
- **Primero actualiza Baileys.** WhatsApp rechaza versiones viejas con el código **405** y el bot se queda reconectando sin mostrar el QR:
  ```bash
  npm install @whiskeysockets/baileys@latest
  rm -rf session/session-client-one    # Windows: Remove-Item session\session-client-one -Recurse
  npm start
  ```
  Escanea el QR nuevo: el bot es el número con el que escaneas.
- **Comprueba la versión instalada.** `npm install` dice "up to date" si la copia local sigue con la versión vieja (`7.0.0-rc14`). Debe imprimir `7.0.0`:
  ```bash
  node -e "console.log(require('@whiskeysockets/baileys/package.json').version)"
  ```
- **¿`git pull` falla con "local changes would be overwritten"?** Los cambios locales de `package.json` y `package-lock.json` salen de `npm install`; descártalos y vuelve a traer el código:
  ```bash
  git checkout -- package.json package-lock.json
  git pull
  npm install
  ```
- **Mira el código de cierre.** El bot ahora imprime el código en el aviso, por ejemplo `Desconectado de WhatsApp (código 405)`. Para ver el motivo completo usa `LOG_LEVEL=debug npm start`.
- **¿Ya había sesión?** Borra la carpeta de tu sesión (por defecto `session/session-client-one`, o el valor de `SESSION_NAME`) y reinicia para forzar un QR nuevo.
- **¿El QR salió y expiró?** El bot imprime un QR nuevo cada vez que WhatsApp lo regenera; si la terminal se quedó sin QR, reinicia el bot.
- **¿Vinculación con código?** Al arrancar sin sesión el bot pregunta si quieres código o QR. Si escribiste tu número (o pusiste `PAIRING_NUMBER`), no muestra QR: imprime `🔑 CÓDIGO DE VINCULACIÓN`. Revisa que el número tenga código de país y solo dígitos (sin `+`, espacios ni guiones), por ejemplo `521234567890`. Con Enter sale el QR.
- **¿El puerto de WhatsApp quedó libre?** Cierra otra instancia del bot (WhatsApp solo permite un vínculo a la vez).

### `Sesión cerrada desde WhatsApp`
El vínculo se eliminó desde el teléfono o la sesión expiró. El bot lo detecta, borra la sesión local y genera un QR nuevo al reconectar. Si no vuelve a aparecer, reinicia el bot con `npm start`.

## Errores de comandos

### `.tiktok` → "yt-dlp no está instalado"
| Sistema | Comando |
|---|---|
| Windows | `pip install -U yt-dlp` (se detecta en las carpetas de Python) o binario en el PATH |
| Linux/macOS | `pip3 install -U yt-dlp` o `brew install yt-dlp` |
| Termux | `pkg install -y yt-dlp` o `pip install -U yt-dlp` |

### `.tiktok` → `HTTP Error 403`
TikTok bloqueó la descarga (IP de datacenter, bloqueo temporal o video restringido).

- Espera unos minutos y prueba otro video
- Actualiza yt-dlp: `pip install -U yt-dlp`
- Si usas VPS, prueba desde una IP doméstica

### `.voz` → error de ffmpeg
ffmpeg no está instalado o no está en el PATH.

```bash
ffmpeg -version        # ¿responde?
```
- Windows: descarga de gyan.dev y agrega `C:\ffmpeg\bin` al PATH (reinicia terminal)
- Linux: `sudo apt install -y ffmpeg`
- macOS: `brew install ffmpeg`
- Termux: `pkg install -y ffmpeg`

### `.voz` → falla con ElevenLabs configurada
- Sin crédito (402/401): el bot cae automáticamente a Google TTS — es normal
- Otros errores: revisa la consola con `LOG_LEVEL=debug` para ver el detalle técnico

### `.ia` → "Límite de la cuota gratuita de Gemini excedido"
Espera un minuto (el bot reintenta 2 veces automáticamente) o genera una API key nueva en https://aistudio.google.com/apikey.

### `.tagall` no funciona
- Solo funciona en **grupos**
- Solo para **administradores** del grupo
- Verifica que el bot sea miembro del grupo

## Errores de conexión

### El bot se desconecta solo
- Revisa tu conexión a internet
- WhatsApp Web puede cerrar sesiones de IPs cambiantes frecuentemente
- La reconexión automática está en el roadmap (v1.1); por ahora reinicia el bot

### `Sesión expirada` / te pide QR otra vez
- WhatsApp cerró la sesión (cambio de IP, uso anormal, reporte)
- Borra `session/` y vuelve a vincular:
  ```bash
  rm -rf session/*    # Windows: Remove-Item session\* -Recurse
  npm start
  ```

### "Número bloqueado" o no conecta
- Usar el bot con spam o demasiadas sesiones puede provocar bloqueos temporales
- Espera un tiempo y vuelve a intentar; considera WhatsApp Business API para uso masivo

## Errores de base de datos

### La terminal muestra `Base de datos No configurada` en el resumen
El bot arranca igual (solo se desactiva el registro y el control de acceso).
La base es un archivo local, así que casi siempre es el motor de Node:
1. Comprueba `node --version`: necesitas **22.5+** (24+ recomendado).
2. En Node 22.5 – 23.3 arranca con `node --experimental-sqlite bhk-bot.js`.
3. Revisa que la carpeta `data/` tenga permisos de escritura.

> 💡 Para ver el detalle técnico usa `LOG_LEVEL=debug` en `.env`.

### `SQLITE_CANTOPEN` o el bot no guarda usuarios
La ruta de `DB_FILE` no es escribible. Déjala por defecto (`data/bhk.db`) o apunta a una ruta con permisos.

## Otros

### El bot responde lento
- Gemini tarda 2-10 s según carga; es normal
- El comando `.tiktok` depende del servidor de TikTok

### Los mensajes del bot llegan cortados o sin formato
- WhatsApp ignora saltos de línea dobles; el bot usa el formato `*negrita*` y `_cursiva_` estándar
- Mensajes muy largos se truncan visualmente en móvil

### `npm install` falla con errores de red
```bash
npm cache clean --force
npm install
```

### ¿Todo sigue roto?
1. Captura el log completo: `npm start 2>&1 | tee error.log`
2. Abre un issue en el repositorio con: SO, versión de Node (`node --version`), pasos y el contenido de `error.log` (sin datos privados)
