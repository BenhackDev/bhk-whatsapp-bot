# ⌨️ Comandos

Todos los comandos responden con **cualquier prefijo** configurado en `PREFIX_LIST` (default: `.`).

## Comandos disponibles

| Comando | Descripción | Requisitos |
|---|---|---|
| `.menu` / `.ayuda` | Muestra el menú del bot | — |
| `.ia <pregunta>` | Chat con Gemini AI | `GEMINI_API_KEY` |
| `.img <descripción>` | Genera imagen con IA | `GEMINI_API_KEY` |
| `.img-ia <prompt>` | Edita una imagen adjunta con IA | `GEMINI_API_KEY` |
| `.tiktok <url>` / `.tk <url>` | Descarga videos de TikTok | yt-dlp |
| `.voz <texto>` | Texto a voz (nota de audio) | ffmpeg |
| `.tagall` | Menciona a todos en grupos | Solo administradores |
| `.s` / `.st <nombre> <autor>` / `.sticker` | Convierte imagen, GIF o video en sticker | ffmpeg |
| `.sts` / `.sta` | Sticker con sonido desde video o foto | ffmpeg |
| `#bot on` / `#actibot` | Activa el bot en ese chat o en ese grupo | — |
| `#bot off` | Apaga el bot en ese chat o grupo | — |
| `#reg` | Registro con nombre y alias (en privado) | — |
| `#perfil` | Ficha con nombre, alias, número y fecha de registro | — |
| `.activar <número>` / `.desactivar <número>` | Activa o desactiva un número | Dueño |
| `.activar-grupo` / `.desactivar-grupo` | Alternativa por ID de grupo | Dueño |
| `.usuarios` / `.grupos` | Lista los últimos registros con su estado | Dueño |
| `.acceso` | Modo de acceso, archivo de base y conteos | Dueño |

## Ejemplos

```
.ia ¿qué es Node.js?
.img un gato astronauta en Marte
.img-ia conviértelo en pintura al óleo        (con foto adjunta)
.tk https://vm.tiktok.com/ABCDEF/
.voz Hola comunidad, esto es BHK WhatsApp Bot
.tagall
.s                                (con imagen, GIF o video adjunto)
.st Gatos Ben                     (responde a un mensaje multimedia)
.menu
```

## Comportamientos por comando

### `.ia`
- Reintenta automáticamente si Gemini devuelve **429** (límite de cuota), esperando según `retry in Ns`
- Con cuota agotada, indica al usuario cómo obtener una API key nueva

### `.img` / `.img-ia`
- `img-ia` requiere **imagen adjunta** (si no, funciona igual solo con el prompt)
- Genera imagen + texto de respuesta de Gemini en el caption

### `.tiktok` / `.tk`
- Acepta URLs normales y acortadas (`vm.tiktok.com`)
- Responde con el video + título, autor, duración y hashtags
- Si TikTok bloquea la descarga (HTTP 403), avisa al usuario

### `.voz`
- Usa **ElevenLabs** si `ELEVENLABS_API_KEY` está configurada; si no hay crédito (401/402) o no hay clave, usa **Google TTS** gratuito
- Envía la nota de voz con **calidad optimizada** (Opus 64k, optimizado para voz)

### `.tagall`
- Solo funciona en **grupos** y solo para **administradores** del grupo
- Excluye al propio bot de las menciones

### `#bot on` / `#actibot`
- El bot solo responde a números y grupos **activos** (`ACCESO=activado`, por defecto)
- En privado, cualquier número pendiente se activa escribiendo `#bot on` (o `#actibot`)
- En un grupo, `#bot on` solo lo puede usar un administrador (`OWNER_NUMBER` o `fromMe`)
- `#bot off` apaga ese chat o grupo; `#bot` sin argumentos muestra el estado
- En grupos no activados el bot permanece **en silencio**
- `.activar <código>` (`ACTIVATION_CODE`) y `.activar-grupo` siguen funcionando como alternativa

### `#reg` / `#perfil`
- `#reg` se usa en privado y abre dos pasos: **nombre** (2 a 40 caracteres) y **alias** (2 a 20, único)
- Al terminar guarda `nombre`, `alias` y la **fecha interna del registro** (`registrado_en`)
- Responde con la ficha de `#perfil`: nombre, alias, número, fecha y estado
- Cualquier comando escrito a mitad del flujo cancela el registro; también `cancelar`

### `.s` / `.st` / `.sticker`
- Convierte **imágenes, GIFs y videos** (máx. 10 s y 16 MB) en stickers WebP de 512×512
- Acepta el archivo **adjunto al comando** o el **mensaje citado** (responder con `.s`)
- Uso personalizado: `.st <nombre> <autor>` (ej. `.st Gatos Ben`) para el nombre del paquete
- Los videos se recortan a los primeros 5 segundos; usa el ffmpeg del sistema

## Mensajes de error estándar

- **Comando no reconocido** → `❌ Comando "X" no reconocido. Escribe .menu para ver los comandos disponibles.`
- **Fallo de servicio externo** → mensaje descriptivo + log `[ERROR X]` en consola
- **Falta de clave API** → aviso claro al arrancar y al usar el comando

## Agregar un comando nuevo

1. Crea `src/commands/tuComando.js` exportando la función principal
2. Registra el comando en `src/commands/index.js` (`case 'nombre': ...`)
3. Documenta en el README y en este archivo

Guía detallada: [ARCHITECTURE.md](../ARCHITECTURE.md#4-cómo-agregar-un-comando)
