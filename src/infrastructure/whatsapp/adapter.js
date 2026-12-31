const { default: makeWASocket } = require('@whiskeysockets/baileys');
const { loadSession, clearSession } = require('./session');
const { wireEvents, normalizeJid } = require('./events');
const { PAIRING_NUMBER } = require('../../config/constants');
const logger = require('../../utils/logger');

const BASE_RECONNECT_DELAY = 1000;
const MAX_RECONNECT_DELAY = 30000;
const MESSAGE_CACHE_LIMIT = 500;
const SENT_CACHE_MS = 30 * 1000;
const SEEN_CACHE_MS = 30 * 60 * 1000;
const SEEN_CACHE_LIMIT = 2000;

/**
 * Logger compatible con Baileys. En modo INFO no produce ruido.
 * Todo el detalle interno de Baileys se enruta a DEBUG/TRACE.
 */
const SILENT_LOGGER = {
    level: 'silent',
    child: () => SILENT_LOGGER,
    trace: (...args) => logger.trace('[BAILEYS]', ...args),
    debug: (...args) => logger.debug('[BAILEYS]', ...args),
    info: () => {},
    warn: (...args) => logger.debug('[BAILEYS]', ...args),
    error: (...args) => logger.debug('[BAILEYS]', ...args),
    fatal: (...args) => logger.debug('[BAILEYS]', ...args)
};

function toBaileysJid(chatId) {
    if (chatId.endsWith('@c.us')) {
        return chatId.replace('@c.us', '@s.whatsapp.net');
    }
    return chatId;
}

function resolveMediaType(mimetype) {
    if (mimetype.startsWith('image/')) return 'image';
    if (mimetype.startsWith('video/')) return 'video';
    if (mimetype.startsWith('audio/')) return 'audio';
    return 'document';
}

class BaileysAdapter {
    constructor(callbacks) {
        this.callbacks = callbacks;
        this.sock = null;
        this.messageCache = new Map();
        // BHK-12: ids de lo que envió el bot (para no procesar su propio eco)
        // y de lo ya procesado (Baileys repite histórico al reconectar).
        this.sentIds = new Map();
        this.seenIds = new Map();
        this.reconnectAttempts = 0;
        this.reconnectTimer = null;
        this.stopped = false;
    }

    async connect() {
        const { state, saveCreds } = await loadSession();
        const usaCodigo = PAIRING_NUMBER.length > 0 && !state.creds?.registered;

        this.sock = makeWASocket({
            auth: state,
            logger: SILENT_LOGGER,
            printQRInTerminal: false,
            syncFullHistory: false,
            markOnlineOnConnect: true,
            getMessage: async (key) => this.messageCache.get(key.id) || null
        });

        this.sock.ev.on('creds.update', saveCreds);
        if (usaCodigo) {
            // Con PAIRING_NUMBER no se muestra el QR: se pide el código de
            // vinculación y se imprime en su lugar.
            this.solicitarCodigoVinculacion();
            wireEvents(this.sock, { ...this.callbacks, onQR: undefined }, this);
        } else {
            wireEvents(this.sock, this.callbacks, this);
        }
    }

    /**
     * Vincula con código (WhatsApp > Dispositivos vinculados > Vincular con
     * número de teléfono). Se pide al recibir el primer QR de Baileys porque
     * en ese momento el socket ya está abierto y puede enviar el nodo.
     */
    solicitarCodigoVinculacion() {
        const sock = this.sock;
        let pedido = false;

        const pedir = async () => {
            if (pedido || this.sock !== sock) return;
            pedido = true;
            try {
                const codigo = await sock.requestPairingCode(PAIRING_NUMBER);
                logger.info('🔑 Esperando vinculación con código...');
                logger.raw('');
                logger.raw(`🔑 CÓDIGO DE VINCULACIÓN: ${codigo}`);
                logger.raw('');
                logger.raw(`📞 Número: +${PAIRING_NUMBER}`);
                logger.raw('⚠️  Abre WhatsApp > Dispositivos vinculados > Vincular con número de teléfono');
                logger.raw('   Escribe el código de 8 caracteres y espera la vinculación.');
                logger.raw('');
            } catch (e) {
                pedido = false;
                logger.warn('[BOT] No se pudo pedir el código de vinculación:', e.message);
            }
        };

        sock.ev.on('connection.update', (update) => {
            if (update.qr) pedir();
        });
    }

    async disconnect() {
        this.stopped = true;
        clearTimeout(this.reconnectTimer);
        if (this.sock) {
            this.sock.end(undefined);
            this.sock = null;
        }
    }

    async reconnect() {
        this.stopped = false;
        this.reconnectAttempts = 0;
        clearTimeout(this.reconnectTimer);
        if (this.sock) {
            this.sock.end(undefined);
            this.sock = null;
        }
        await this.connect();
    }

    markConnected() {
        this.reconnectAttempts = 0;
    }

    /**
     * BHK-07: la sesión fue invalidada desde WhatsApp (loggedOut). Se limpian
     * las credenciales locales y se detiene el ciclo de reconexión: sin esto,
     * el bot reintentaba cada 30 s para siempre sin pedir un QR nuevo.
     */
    onLoggedOut() {
        this.stopped = true;
        clearTimeout(this.reconnectTimer);
        try {
            clearSession();
            logger.warn('[BOT] 🗑️ Credenciales de sesión inválidas eliminadas.');
        } catch (e) {
            logger.warn('[BOT] No se pudo limpiar la sesión:', e.message);
        }
        logger.warn(PAIRING_NUMBER
            ? '[BOT] Reinicia el bot (node bhk-bot.js) para pedir un nuevo código de vinculación.'
            : '[BOT] Reinicia el bot (node bhk-bot.js) y escanea un nuevo código QR.');
    }

    /**
     * Sesión local inválida o incompatible (405/500/411): se borra y se
     * reconecta para que Baileys emita un QR nuevo sin reiniciar el proceso.
     */
    onSessionInvalid() {
        try {
            clearSession();
            logger.warn(PAIRING_NUMBER
                ? '[BOT] 🗑️ Sesión local inválida eliminada; se pedirá un código de vinculación nuevo.'
                : '[BOT] 🗑️ Sesión local inválida eliminada; se pedirá un QR nuevo.');
        } catch (e) {
            logger.warn('[BOT] No se pudo limpiar la sesión:', e.message);
        }
        this.stopped = false;
        this.reconnectAttempts = 0;
        clearTimeout(this.reconnectTimer);
        if (this.sock) {
            this.sock.end(undefined);
            this.sock = null;
        }
        this.reconnectTimer = setTimeout(() => {
            this.connect().catch((error) => {
                logger.debug('[BOT] Error al reconectar con sesión nueva:', error.message);
                this.scheduleReconnect();
            });
        }, 1500);
    }

    scheduleReconnect() {
        if (this.stopped) return;
        clearTimeout(this.reconnectTimer);

        const delay = Math.min(
            BASE_RECONNECT_DELAY * (2 ** Math.min(this.reconnectAttempts, 5)),
            MAX_RECONNECT_DELAY
        );
        this.reconnectAttempts++;

        this.reconnectTimer = setTimeout(() => {
            this.connect().catch((error) => {
                logger.once('reconnect.failed', () => logger.warn('🔄 Reconectando WhatsApp...'));
                logger.debug('[BOT] Error al reconectar:', error.message);
                this.scheduleReconnect();
            });
        }, delay);
    }

    /** Guarda el id de un mensaje enviado por el bot para reconocer su eco. */
    recordSent(result) {
        const id = result?.key?.id;
        if (!id) return;
        const now = Date.now();
        this.sentIds.set(id, now);
        for (const [key, ts] of this.sentIds) {
            if (now - ts > SENT_CACHE_MS) this.sentIds.delete(key);
        }
    }

    /** ¿Ese id corresponde a un mensaje que envió el propio bot? */
    esEcoDelBot(id) {
        return !!id && this.sentIds.has(id);
    }

    /** Dedupe: devuelve false si el id ya se procesó hace menos de 30 min. */
    markSeen(id) {
        if (!id) return false;
        const now = Date.now();
        if (this.seenIds.has(id)) return false;
        this.seenIds.set(id, now);
        if (this.seenIds.size > SEEN_CACHE_LIMIT) {
            for (const [key, ts] of this.seenIds) {
                if (now - ts > SEEN_CACHE_MS) this.seenIds.delete(key);
            }
            if (this.seenIds.size > SEEN_CACHE_LIMIT) {
                const sobrantes = this.seenIds.size - SEEN_CACHE_LIMIT;
                let i = 0;
                for (const key of this.seenIds.keys()) {
                    if (i++ >= sobrantes) break;
                    this.seenIds.delete(key);
                }
            }
        }
        return true;
    }

    cacheMessage(raw) {
        const id = raw.key?.id;
        if (!id) return;
        this.messageCache.set(id, raw);
        if (this.messageCache.size > MESSAGE_CACHE_LIMIT) {
            const firstKey = this.messageCache.keys().next().value;
            this.messageCache.delete(firstKey);
        }
    }

    async sendText(chatId, text, options = {}) {
        const mentions = (options.mentions || []).map((m) =>
            m.endsWith('@c.us') ? m.replace('@c.us', '@s.whatsapp.net') : m
        );
        const msgOptions = {};
        if (mentions.length > 0) msgOptions.mentions = mentions;
        // Con `quoted` la respuesta sale citando el mensaje del usuario.
        if (options.quoted) msgOptions.quoted = options.quoted;
        const enviado = await this.sock.sendMessage(
            toBaileysJid(chatId),
            { text, mentions },
            msgOptions
        );
        this.recordSent(enviado);
    }

    async sendMedia(chatId, media, options = {}) {
        const buffer = media.toBuffer();
        const type = options.type || resolveMediaType(media.mimetype);
        const mentions = (options.mentions || []).map((m) =>
            m.endsWith('@c.us') ? m.replace('@c.us', '@s.whatsapp.net') : m
        );
        let content;

        switch (type) {
            case 'image':
                content = { image: buffer, caption: options.caption };
                break;
            case 'video':
                content = { video: buffer, caption: options.caption };
                break;
            case 'audio':
                content = {
                    audio: buffer,
                    mimetype: media.mimetype,
                    ptt: !!options.asVoice
                };
                break;
            case 'sticker':
                content = { sticker: buffer };
                break;
            default:
                content = {
                    document: buffer,
                    mimetype: media.mimetype,
                    fileName: media.filename || 'archivo',
                    caption: options.caption
                };
        }

        const msgOptions = {};
        if (mentions.length > 0) {
            msgOptions.mentions = mentions;
        }

        const enviado = await this.sock.sendMessage(toBaileysJid(chatId), content, msgOptions);
        this.recordSent(enviado);
    }

    async getGroupMetadata(chatId) {
        const metadata = await this.sock.groupMetadata(toBaileysJid(chatId));
        return {
            participants: (metadata.participants || []).map((p) => ({
                id: { _serialized: normalizeJid(p.id) },
                isAdmin: p.admin === 'admin',
                isSuperAdmin: p.admin === 'superadmin',
                type: p.admin || null
            }))
        };
    }

    async sendReaction(chatId, emoji, key) {
        if (!this.sock || !key) return;
        const enviado = await this.sock.sendMessage(toBaileysJid(chatId), {
            react: { text: emoji, key }
        });
        this.recordSent(enviado);
    }

    /** Socket crudo de Baileys (para funciones nativas como .sts). */
    getSocket() {
        return this.sock;
    }

    getMyId() {
        if (!this.sock || !this.sock.user || !this.sock.user.id) return null;
        const userJid = this.sock.user.id.includes(':')
            ? this.sock.user.id.split(':')[0]
            : this.sock.user.id;
        return normalizeJid(userJid);
    }
}

module.exports = { BaileysAdapter };
