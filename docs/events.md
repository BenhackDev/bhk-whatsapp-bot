# ⚡ Eventos

Los eventos conectan el bot con el **puerto de WhatsApp** (`src/infrastructure/whatsapp/client.js`). Se registran en `src/events/index.js`.

## Eventos actuales

| Método del puerto | Archivo | Comportamiento |
|---|---|---|
| `onQR` | `qr.js` | Imprime cada QR nuevo en consola (WhatsApp lo regenera cada ~20 s). Con `PAIRING_NUMBER` no se usa: el adaptador pide y muestra el código de vinculación |
| `onReady` | `auth.js` + `ready.js` | Logs de autenticación correcta y "bot listo" |
| `onAuthFailure` | `auth.js` | Log de fallo de autenticación (sesión cerrada) |
| `onMessage` | `message.js` | Pipeline principal: parsea y enruta mensajes |
| `onDisconnect` | `disconnected.js` | Log de desconexión |

## Vinculación por código (pairing code)

Si la sesión aún no está vinculada, `src/infrastructure/whatsapp/pairing.js`
decide cómo vincular (una sola vez por proceso):

1. Si `PAIRING_NUMBER` está en `.env` y es válido, se usa ese número.
2. Si no, se pregunta en la terminal: número con código de país o Enter para QR.
3. Sin terminal interactiva (nohup, pm2, docker), se usa el QR.

Con número, el adaptador (`adapter.js`) llama a `sock.requestPairingCode(numero)`
cuando el socket ya está abierto y muestra el código de 8 caracteres en vez del
QR: el evento `onQR` no se dispara. Con QR, el flujo es el de siempre.

## Contrato del mensaje

Cada mensaje que llega a `onMessage` es un objeto propio del proyecto:

```js
{
    body: 'texto del mensaje',
    from: '51987654321@c.us',        // chat: @c.us (privado) o @g.us (grupo)
    author: '51987654321@c.us',      // remitente (en grupos: el participante)
    fromMe: false,
    hasMedia: false,
    reply(texto),                     // responde citando el mensaje
    downloadMedia()                   // → BotMedia { mimetype, data, filename }
}
```

## Agregar un evento

1. Crea `src/events/miEvento.js`:

```js
function handleMiEvento(message) {
    console.log('[MI-EVENTO]', message.body);
}

module.exports = { handleMiEvento };
```

2. Regístralo en `src/events/index.js`:

```js
const { handleMiEvento } = require('./miEvento');
// dentro de registerEvents:
client.onMessage((msg) => handleMiEvento(msg, client));
```

## Reconexión

El adaptador (`src/infrastructure/whatsapp/adapter.js`) **reconecta automáticamente** con backoff (1s → 30s). Si la sesión se cierra desde el teléfono, se borra y se genera un QR nuevo.
