const {
    DisconnectReason,
    downloadMediaMessage,
    getContentType
} = require('@whiskeysockets/baileys');
const { BotMedia } = require('./media');
const { PAIRING_NUMBER } = require('../../config/constants');
const { parseCommand } = require('../../utils/commandParser');
const { tieneFlujoPendiente } = require('../../commands/registro');
const logger = require('../../utils/logger');

// Códigos que indican que la sesión local ya no sirve: 405 (WhatsApp rechaza
// la conexión, p. ej. con un Baileys viejo), badSession y multideviceMismatch.
const SESION_INVALIDA = new Set([
    405,
    DisconnectReason.badSession,
    DisconnectReason.multideviceMismatch
]);

const MEDIA_MESSAGE_TYPES = [
    'imageMessage',
    'videoMessage',
    'audioMessage',
    'documentMessage',
    'stickerMessage'
];

/** Número (solo dígitos) de un jid, sin sufijo de dispositivo ni dominio. */
function soloDigitos(jid) {
    return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

/** Jid del propio bot (número) según el usuario conectado. */
function jidPropio(sock) {
    const id = sock?.user?.id;
    if (!id) return null;
    return normalizeJid(String(id).replace(/:\d+@/, '@'));
}

/**
 * ¿El mensaje es del chat que tienes contigo mismo (notas personales)?
 *
 * Se comparan solo los dígitos y se acepta tanto el jid del número como el
 * `@lid`: WhatsApp puede entregar el chat propio con LID en vez del número y
 * entonces una comparación exacta de jid fallaba (el texto libre de `#reg` se
 * descartaba y el flujo no avanzaba).
 */
function esChatPropio(raw, sock) {
    const chat = normalizeJid(raw.key?.remoteJid);
    const digitosChat = soloDigitos(chat);
    if (!digitosChat) return false;

    const mios = [jidPropio(sock), normalizeJid(String(sock?.user?.lid || ''))]
        .map(soloDigitos)
        .filter(Boolean);

    return mios.includes(digitosChat);
}

/**
 * Un mensaje propio solo entra al pipeline si es un comando (`parseCommand`
 * reconoce `.` y también el `#` fijo), si trae media o si llega desde el
 * chat contigo mismo. El media es necesario para el flujo de `.sts` (foto y
 * luego nota de voz desde tu propio número); en el chat propio se admite
 * texto libre porque `#reg` pide nombre y alias sin prefijo. Lo que el bot
 * envía se descarta por su id (ver `esEcoDelBot`), así que no hay bucle.
 */
function admiteMensajePropio(raw, sock) {
    const texto = extractText(raw).trimStart();
    if (!texto) return hasMedia(raw);
    if (esChatPropio(raw, sock)) return true;

    // Con un #reg abierto el texto libre debe entrar aunque el jid del chat no
    // se reconozca como propio (LID): es el nombre o el alias del usuario.
    const chat = normalizeJid(raw.key?.remoteJid);
    const autor = jidPropio(sock) || chat;
    if (tieneFlujoPendiente(chat, autor)) return true;

    return !!parseCommand(texto) || hasMedia(raw);
}

/**
 * Logger usado por `downloadMediaMessage`. Todo el detalle interno
 * se enruta a DEBUG/TRACE; en INFO no produce spam.
 */
const BAILEYS_LOGGER = {
    log: (...args) => logger.trace('[BAILEYS][media]', ...args),
    info: (...args) => logger.debug('[BAILEYS][media]', ...args),
    warn: (...args) => logger.debug('[BAILEYS][media]', ...args),
    error: (...args) => logger.debug('[BAILEYS][media]', ...args)
};

function normalizeJid(jid) {
    if (!jid) return null;
    if (jid.endsWith('@s.whatsapp.net')) {
        return jid.replace('@s.whatsapp.net', '@c.us');
    }
    return jid;
}

function extractText(raw) {
    const msg = raw.message || {};
    const type = getContentType(msg);
    if (!type) return '';
    if (type === 'conversation') return msg.conversation || '';
    const content = msg[type] || {};
    return content.text || content.caption || '';
}

function hasMedia(raw) {
    return MEDIA_MESSAGE_TYPES.includes(getContentType(raw.message));
}

function toBotMessage(sock, raw, adapter) {
    const key = raw.key || {};
    const chatId = normalizeJid(key.remoteJid);
    const propio = !!key.fromMe;

    // En un mensaje propio `from` es el CHAT, no el emisor: sin esto el bot
    // cree que el grupo le habló a sí mismo. El autor es el número del bot
    // (sin el sufijo de dispositivo, p. ej. `519...:12@s.whatsapp.net`).
    const author = propio
        ? (jidPropio(sock) || chatId)
        : (normalizeJid(key.participant) || chatId);

    return {
        body: extractText(raw),
        from: chatId,
        author,
        fromMe: propio,
        hasMedia: hasMedia(raw),
        _raw: raw,
        reply: async (text) => {
            const enviado = await sock.sendMessage(key.remoteJid, { text }, { quoted: raw });
            adapter?.recordSent(enviado);
        },
        downloadMedia: async () => {
            const buffer = await downloadMediaMessage(raw, 'buffer', {}, { logger: BAILEYS_LOGGER });
            const type = getContentType(raw.message);
            const content = raw.message[type] || {};
            return BotMedia.fromBuffer(
                buffer,
                content.mimetype || 'application/octet-stream',
                content.fileName || 'media'
            );
        }
    };
}

function wireEvents(sock, callbacks, adapter) {
    sock.ev.on('connection.update', (update) => {
        const { qr, connection, lastDisconnect } = update;

        if (qr) callbacks.onQR?.(qr);

        if (connection === 'open') {
            adapter.markConnected();
            callbacks.onReady?.();
        }

        if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;

            if (statusCode === DisconnectReason.loggedOut) {
                callbacks.onAuthFailure?.('Sesión cerrada desde WhatsApp.');
                // BHK-07: sesión invalidada — limpiar credenciales y NO reconectar.
                adapter.onLoggedOut?.();
            } else if (SESION_INVALIDA.has(statusCode)) {
                // 405/500/411: sesión local inservible. Se borra y se reconecta
                // para que salga un QR nuevo sin reiniciar el bot.
                const nuevaVinculacion = PAIRING_NUMBER ? 'un código de vinculación nuevo' : 'un QR nuevo';
                callbacks.onAuthFailure?.(`WhatsApp rechazó la conexión (código ${statusCode}). Se borrará la sesión y se pedirá ${nuevaVinculacion}.`);
                adapter.onSessionInvalid?.();
            } else {
                // El código y el mensaje se muestran al usuario: sin ellos era
                // imposible saber por qué el bot no llegaba a mostrar el QR.
                callbacks.onDisconnect?.({
                    statusCode,
                    message: lastDisconnect?.error?.message
                });
                adapter.scheduleReconnect();
            }
        }
    });

    sock.ev.on('messages.upsert', ({ messages }) => {
        for (const raw of messages) {
            const id = raw?.key?.id;

            // BHK-12: Baileys re-emite el histórico reciente al reconectar;
            // sin dedupe el mismo comando se ejecuta dos veces.
            if (!id || !adapter.markSeen(id)) continue;

            adapter.cacheMessage(raw);

            // Un envío del propio bot nunca debe re-entrar como comando.
            if (raw.key?.fromMe && adapter.esEcoDelBot(id)) {
                logger.trace('[BOT] Eco propio ignorado:', id);
                continue;
            }

            if (raw.key?.fromMe && !admiteMensajePropio(raw, sock)) {
                logger.debug('[BOT] Mensaje propio ignorado (no es comando ni chat propio):', raw.key?.remoteJid);
                continue;
            }

            callbacks.onMessage?.(toBotMessage(sock, raw, adapter));
        }
    });
}

module.exports = { wireEvents, normalizeJid };
