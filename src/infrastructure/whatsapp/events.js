const {
    DisconnectReason,
    downloadMediaMessage,
    getContentType
} = require('@whiskeysockets/baileys');
const { BotMedia } = require('./media');
const { parseCommand } = require('../../utils/commandParser');
const logger = require('../../utils/logger');

const MEDIA_MESSAGE_TYPES = [
    'imageMessage',
    'videoMessage',
    'audioMessage',
    'documentMessage',
    'stickerMessage'
];

/** ¿El mensaje es del chat que tienes contigo mismo (notas personales)? */
function esChatPropio(raw, sock) {
    const chatId = normalizeJid(raw.key?.remoteJid);
    const propio = normalizeJid(String(sock?.user?.id || '').replace(/:\d+@/, '@'));
    return !!chatId && !!propio && chatId === propio;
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
        ? (normalizeJid(String(sock.user?.id || '').replace(/:\d+@/, '@')) || chatId)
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
            } else {
                callbacks.onDisconnect?.(statusCode);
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

            if (raw.key?.fromMe && !admiteMensajePropio(raw, sock)) continue;

            callbacks.onMessage?.(toBotMessage(sock, raw, adapter));
        }
    });
}

module.exports = { wireEvents, normalizeJid };
