/**
 * stickerSonido.js — .sts / .sta / .stickersonido
 *
 * Convierte un video, GIF, foto o sticker en un sticker de WhatsApp CON
 * SONIDO, enviado como UN SOLO mensaje con el formato nativo
 * `audioStickerMessage` (Message campo 134 → message campo 1 →
 * stickerMessage campo 26 → audioMessage campo 26).
 *
 * Baileys 6.7 no conoce esos campos, así que el payload se arma en bytes
 * y se envía con `relayMessage` (igual que WhatsApp Web). Si algo del
 * entorno no lo permite, se degrada a sticker + audio separados.
 *
 * Uso:
 *   .sts                      → responde a un video/foto/GIF/sticker
 *   .sts <nombre> <autor>     → personaliza el paquete del sticker
 *   video/foto con pie ".sts" → usa el archivo adjunto
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, execFileSync } = require('child_process');
const { promisify } = require('util');
const {
    downloadMediaMessage,
    getContentType,
    proto,
    prepareWAMessageMedia,
    generateMessageID,
    generateMessageIDV2
} = require('@whiskeysockets/baileys');
const { BotMedia } = require('../infrastructure/whatsapp/client');
const { parseCommand } = require('../utils/commandParser');
const { getUserById } = require('../services/userService');
const logger = require('../utils/logger');
const { BOT_NAME, error, warn, status } = require('../config/branding');

const execFilePromise = promisify(execFile);

const MAX_SEG = 10;
const MAX_BYTES_STICKER = 1024 * 1024;
const MIN_AUDIO_BYTES = 1024;
const MIME_OPUS = 'audio/ogg; codecs=opus';
const MAX_INPUT_BYTES = 16 * 1024 * 1024;
const FFMPEG_TIMEOUT_MS = 60000;
const PROBE_TIMEOUT_MS = 15000;
const DOWNLOAD_TIMEOUT_MS = 60000;
const PENDIENTE_MS = 2 * 60 * 1000;
const DEFAULT_PACK = 'Sticker';

const VARIANTES = [
    { lossless: 1, calidad: 50, fps: 8 },
    { lossless: 0, calidad: 60, fps: 8 },
    { lossless: 0, calidad: 40, fps: 6 }
];

const PAD_FILTER = 'scale=512:512:flags=lanczos,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000';

// ===== ffmpeg / ffprobe =====
// La detección se repite al usar el comando: si ffmpeg se instala con el bot
// ya arrancado (pkg install ffmpeg), no hay que reiniciar para que funcione.

const PREFIJO_TERMUX = '/data/data/com.termux/files/usr/bin';

function candidatosBinario(nombre, variable) {
    return [...new Set([
        process.env[variable],
        nombre,
        process.env.PREFIX ? path.join(process.env.PREFIX, 'bin', nombre) : null,
        `${PREFIJO_TERMUX}/${nombre}`,
        `/usr/bin/${nombre}`,
        `/usr/local/bin/${nombre}`
    ].filter(Boolean))];
}

const FFMPEG_CANDIDATES = candidatosBinario('ffmpeg', 'FFMPEG_PATH');
const FFPROBE_CANDIDATES = candidatosBinario('ffprobe', 'FFPROBE_PATH');

// Un error por binario: si ffmpeg y ffprobe comparten la variable, el log de
// "ffmpeg no encontrado" acaba mostrando el fallo de ffprobe y despista.
const ultimoFallo = { ffmpeg: '', ffprobe: '' };

function detectBinary(candidates, etiqueta) {
    for (const candidate of candidates) {
        try {
            execFileSync(candidate, ['-version'], { timeout: 5000, stdio: 'pipe' });
            return candidate;
        } catch (e) {
            ultimoFallo[etiqueta] = `${candidate}: ${e.code || e.message}`; // probar el siguiente
        }
    }
    return null;
}

let FFMPEG = detectBinary(FFMPEG_CANDIDATES, 'ffmpeg');
let FFPROBE = detectBinary(FFPROBE_CANDIDATES, 'ffprobe');

/**
 * Vuelve a buscar los binarios y devuelve su ruta (o null).
 * Solo ffmpeg es obligatorio: sin ffprobe se usan duraciones por defecto.
 */
function resolverBinarios() {
    if (!FFMPEG) FFMPEG = detectBinary(FFMPEG_CANDIDATES, 'ffmpeg');
    if (!FFPROBE) FFPROBE = detectBinary(FFPROBE_CANDIDATES, 'ffprobe');
    if (!FFMPEG) {
        logger.warn(
            `[STS] ffmpeg no encontrado | PATH=${process.env.PATH || '(vacío)'} `+
            `| PREFIX=${process.env.PREFIX || '(sin PREFIX)'} `+
            `| último error: ${ultimoFallo.ffmpeg || 'ninguno'}`
        );
    } else if (!FFPROBE) {
        logger.warn('[STS] ffprobe no encontrado; se usará ffmpeg sin medir la duración.');
    }
    return { ffmpeg: FFMPEG, ffprobe: FFPROBE };
}

function tempDir() {
    return path.join(__dirname, '..', '..', 'temp');
}

function tempFile(ext) {
    const dir = tempDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, `sts_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`);
}

function borrarArchivo(file) {
    if (!file) return;
    try { fs.unlinkSync(file); } catch (e) { /* ya no existe */ }
}

function timeoutPromise(promise, ms, label) {
    const settled = Promise.resolve(promise);
    settled.catch(() => {});
    let timer;
    const guard = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} superó el tiempo máximo (${ms}ms)`)), ms);
    });
    return Promise.race([settled, guard]).finally(() => clearTimeout(timer));
}

function runFfmpeg(args) {
    return execFilePromise(
        FFMPEG,
        ['-hide_banner', '-loglevel', 'error', '-y', ...args],
        { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }
    );
}

// Algunos builds de ffmpeg (p. ej. los estáticos de johnvansickle para ARM)
// ya no reconocen `-vsync` (deprecado en favor de `-fps_mode`). Otros
// (ffmpeg antiguo de apt/Termux) no conocen `-fps_mode`. Se detecta una
// sola vez por binario para usar la opción disponible (o ninguna).
let _vsyncCache = { bin: null, args: null };
function opcionesVsync() {
    const bin = FFMPEG;
    if (!bin) return [];
    if (_vsyncCache.bin === bin && _vsyncCache.args !== null) return _vsyncCache.args;
    let resultado = [];
    for (const candidato of [['-vsync', '0'], ['-fps_mode', 'vfr']]) {
        try {
            execFileSync(
                bin,
                ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=32x32:d=0.1', ...candidato, '-f', 'null', '-'],
                { timeout: 5000, stdio: 'pipe' }
            );
            resultado = candidato;
            break;
        } catch (e) {
            // probar el siguiente
        }
    }
    _vsyncCache = { bin, args: resultado };
    return resultado;
}

async function probeDuration(filePath) {
    if (!FFPROBE) return 0;
    const { stdout } = await execFilePromise(
        FFPROBE,
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
        { timeout: PROBE_TIMEOUT_MS }
    );
    const duration = parseFloat(stdout);
    return Number.isFinite(duration) ? duration : 0;
}

async function tieneAudio(filePath) {
    if (!FFPROBE) return true; // sin ffprobe se intenta extraer el audio igual
    const { stdout } = await execFilePromise(
        FFPROBE,
        ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', filePath],
        { timeout: PROBE_TIMEOUT_MS }
    );
    return String(stdout).trim().length > 0;
}

// ===== Conversión =====

/** Audio → Opus mono 48 kHz, máx. 10 s. Devuelve la duración en segundos (0 = vacío). */
async function audioAOpus(inputPath, outputPath) {
    await runFfmpeg([
        '-i', inputPath,
        '-vn',
        '-t', String(MAX_SEG),
        '-c:a', 'libopus',
        '-b:a', '48k',
        '-ac', '1',
        '-ar', '48000',
        '-application', 'voip',
        '-f', 'ogg',
        outputPath
    ]);

    if (!fs.existsSync(outputPath)) return 0;
    if (fs.statSync(outputPath).size < MIN_AUDIO_BYTES) return 0;

    let segundos = 0;
    try {
        segundos = await probeDuration(outputPath);
    } catch (err) {
        logger.warn('[STS] No se pudo medir el audio:', err.message);
    }
    if (!Number.isFinite(segundos) || segundos <= 0) segundos = MAX_SEG;

    return Math.max(1, Math.min(MAX_SEG, Math.round(segundos)));
}

/** Video/GIF → WebP animado, reintentando variantes hasta caber en 1 MB. */
async function webpAnimado(inputPath, outputPath, segundos) {
    for (const variante of VARIANTES) {
        try {
            await runFfmpeg([
                '-i', inputPath,
                '-t', String(segundos),
                '-vf', `fps=${variante.fps},${PAD_FILTER}`,
                '-c:v', 'libwebp',
                '-lossless', String(variante.lossless),
                '-loop', '0',
                '-preset', 'default',
                '-an',
                ...opcionesVsync(),
                '-q:v', String(variante.calidad),
                '-f', 'webp',
                outputPath
            ]);
            if (fs.existsSync(outputPath) && fs.statSync(outputPath).size <= MAX_BYTES_STICKER) {
                return 'animado';
            }
        } catch (err) {
            logger.warn('[STS] Variante WebP falló:', err.message);
        }
    }
    return false;
}

/** Imagen fija/sticker → WebP "animado quieto" (WhatsApp reproduce el audio al tocarlo). */
async function webpQuieto(inputPath, outputPath, segundos) {
    try {
        await runFfmpeg([
            '-loop', '1',
            '-i', inputPath,
            '-t', String(segundos),
            '-vf', `fps=2,${PAD_FILTER}`,
            '-c:v', 'libwebp',
            '-lossless', '0',
            '-q:v', '70',
            '-loop', '0',
            '-preset', 'default',
            '-an',
            ...opcionesVsync(),
            '-f', 'webp',
            outputPath
        ]);
        if (fs.existsSync(outputPath) && fs.statSync(outputPath).size <= MAX_BYTES_STICKER) {
            return 'animado';
        }
    } catch (err) {
        logger.warn('[STS] WebP quieto con bucle falló, probando un solo cuadro:', err.message);
    }

    // Respaldo: un único cuadro (el audio puede no reproducirse en algunos clientes).
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-vf', PAD_FILTER,
            '-c:v', 'libwebp',
            '-lossless', '0',
            '-q:v', '75',
            '-preset', 'default',
            '-an',
            '-f', 'webp',
            outputPath
        ]);
        const ok = fs.existsSync(outputPath) && fs.statSync(outputPath).size <= MAX_BYTES_STICKER;
        return ok ? 'single' : false;
    } catch (err) {
        logger.warn('[STS] No se pudo generar el WebP estático:', err.message);
        return false;
    }
}

// ===== EXIF (sound-sha256) =====

let WebPMux = null;
try {
    WebPMux = require('node-webpmux');
} catch (err) {
    logger.warn('[STS] node-webpmux no está instalado; el sticker saldrá sin metadatos de sonido.');
}

async function inyectarExif(webpBuffer, packname, author, soundSha256) {
    if (!WebPMux) return webpBuffer;
    try {
        const img = new WebPMux.Image();
        await img.load(webpBuffer);

        const json = {
            'sticker-pack-id': `com.paquete.stickerpack.${Date.now()}`,
            'sticker-pack-name': String(packname || DEFAULT_PACK).slice(0, 50),
            'sticker-pack-publisher': String(author || DEFAULT_PACK).slice(0, 50),
            'emojis': ['']
        };
        if (soundSha256) json['sound-sha256'] = soundSha256;

        const cabecera = Buffer.from([
            0x49, 0x49, 0x2A, 0x00, // II little-endian + magic 42
            0x08, 0x00, 0x00, 0x00, // offset del IFD = 8
            0x01, 0x00,             // 1 entrada IFD
            0x41, 0x57,             // tag 0x5741 ("WA")
            0x07, 0x00,             // tipo 7 (UNDEFINED)
            0x00, 0x00, 0x00, 0x00, // longitud (se rellena abajo)
            0x16, 0x00, 0x00, 0x00  // offset del valor = 22
        ]);
        const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
        const exif = Buffer.concat([cabecera, jsonBuffer]);
        exif.writeUIntLE(jsonBuffer.length, 14, 4);

        img.exif = exif;
        return await img.save(null);
    } catch (err) {
        logger.warn('[STS] No se pudo inyectar el EXIF (se envía el WebP original):', err.message);
        return webpBuffer;
    }
}

// ===== Protobuf mínimo =====

function varint(valor) {
    const salida = [];
    let n = Number(valor);
    while (n > 127) {
        salida.push((n & 0x7f) | 0x80);
        n = Math.floor(n / 128);
    }
    salida.push(n);
    return Buffer.from(salida);
}

function campo(numero, bytes) {
    const buffer = Buffer.from(bytes);
    return Buffer.concat([varint(numero * 8 + 2), varint(buffer.length), buffer]);
}

function armarBytes(stickerMessage, audioMessage) {
    const stickerBytes = proto.Message.StickerMessage.encode(stickerMessage).finish();
    const audioBytes = proto.Message.AudioMessage.encode(audioMessage).finish();
    const stickerConSonido = Buffer.concat([Buffer.from(stickerBytes), campo(26, audioBytes)]);
    const mensajeInterno = campo(26, stickerConSonido);
    const futureProof = campo(1, mensajeInterno);
    return campo(134, futureProof);
}

// El proto de Baileys no conoce el campo 134 ni el 26 de StickerMessage:
// se parchea una sola vez por proceso para que Message.encode no los pierda
// (también dentro de deviceSentMessage, campo 31, para los otros dispositivos).
let parcheado = false;

function parchearProto() {
    if (parcheado || !proto?.Message?.encode) return;
    parcheado = true;

    const original = proto.Message.encode.bind(proto.Message);
    const comoWriter = (bytes) => ({ finish: () => new Uint8Array(bytes) });

    proto.Message.encode = function (mensaje, writer) {
        // Envío directo: los bytes ya están armados.
        if (mensaje && mensaje.__crudo && !writer) return comoWriter(mensaje.__crudo);

        // Envoltura multi-dispositivo: conservamos deviceSentMessage y
        // sustituimos solo su `message` interior por los bytes crudos.
        const dsm = mensaje && mensaje.deviceSentMessage;
        if (!writer && dsm && dsm.message && dsm.message.__crudo) {
            const resto = { ...mensaje };
            delete resto.deviceSentMessage;
            const base = Buffer.from(original(resto).finish());
            const partes = [];
            if (dsm.destinationJid) partes.push(campo(1, Buffer.from(String(dsm.destinationJid))));
            partes.push(campo(2, dsm.message.__crudo));
            if (dsm.phash) partes.push(campo(3, Buffer.from(String(dsm.phash))));
            return comoWriter(Buffer.concat([base, campo(31, Buffer.concat(partes))]));
        }
        return original(mensaje, writer);
    };
}

// ===== Envío nativo =====

async function enviarNativo(client, jid, webpBuffer, oggBuffer, segundos, animado) {
    const sock = typeof client?.getSocket === 'function' ? client.getSocket() : null;
    if (!sock || typeof sock.relayMessage !== 'function' || typeof sock.waUploadToServer !== 'function') {
        return { ok: false, motivo: 'socket-sin-relay' };
    }
    if (!proto || typeof prepareWAMessageMedia !== 'function') {
        return { ok: false, motivo: 'baileys-sin-prepareWAMessageMedia' };
    }

    parchearProto();

    try {
        const opcionesMedia = { upload: sock.waUploadToServer };
        const stickerSubido = await prepareWAMessageMedia({ sticker: webpBuffer }, opcionesMedia);
        const audioSubido = await prepareWAMessageMedia({
            audio: oggBuffer,
            mimetype: MIME_OPUS,
            ptt: false,
            seconds: segundos
        }, opcionesMedia);

        const stickerMessage = stickerSubido?.stickerMessage;
        const audioMessage = audioSubido?.audioMessage;
        if (!stickerMessage || !audioMessage) return { ok: false, motivo: 'subida-incompleta' };

        stickerMessage.isAnimated = !!animado;
        stickerMessage.width = stickerMessage.width || 512;
        stickerMessage.height = stickerMessage.height || 512;
        audioMessage.seconds = segundos;
        audioMessage.ptt = false;

        const bytes = armarBytes(stickerMessage, audioMessage);

        const generador = generateMessageIDV2 || generateMessageID;
        const messageId = generador.length
            ? generador(sock.user && sock.user.id)
            : generador();

        const destino = jid.endsWith('@c.us') ? jid.replace(/@c\.us$/, '@s.whatsapp.net') : jid;

        // audioStickerMessage:{} va SOLO para que relayMessage encuentre un
        // tipo de contenido; los bytes reales salen del parche (__crudo).
        await sock.relayMessage(
            destino,
            { __crudo: bytes, audioStickerMessage: {} },
            { messageId }
        );

        return { ok: true, size: bytes.length };
    } catch (err) {
        logger.warn('[STS] Falló el envío nativo:', err.message);
        return { ok: false, motivo: err.message || 'error-desconocido' };
    }
}

/** Devuelve true si el sticker con sonido se envió como un solo mensaje. */
async function enviarStickerSonido(client, jid, webpBuffer, oggBuffer, segundos, animado) {
    const resultado = await enviarNativo(client, jid, webpBuffer, oggBuffer, segundos, animado);
    if (resultado.ok) {
        logger.info(`[STS] Sticker con sonido enviado (${(resultado.size / 1024).toFixed(1)} KB, ${segundos}s).`);
        return true;
    }
    logger.warn(`[STS] Envío nativo no disponible (${resultado.motivo}). Se usará el respaldo.`);
    return false;
}

// ===== Audio pendiente (fuente sin sonido) =====

const PENDIENTES = new Map();
const AVISO_SIN_UNIR =
    '🔇 *SIN UNIR*\n\n' +
    'Tu WhatsApp no aceptó el sticker con sonido unido, así que van el sticker y el audio por separado.';

function personaDe(message) {
    return String(message.author || message.from || '').split('@')[0].split(':')[0];
}

function clavePendiente(message) {
    return `${message.from}|${personaDe(message)}`;
}

function limpiarPendiente(key, borrar = true) {
    const pendiente = PENDIENTES.get(key);
    if (!pendiente) return;
    clearTimeout(pendiente.timer);
    if (borrar) borrarArchivo(pendiente.filePath);
    PENDIENTES.delete(key);
}

function guardarPendiente(message, data) {
    const key = clavePendiente(message);
    limpiarPendiente(key);

    const timer = setTimeout(() => {
        limpiarPendiente(key);
        logger.debug('[STS] Audio pendiente expirado y limpiado.');
    }, PENDIENTE_MS);
    if (typeof timer.unref === 'function') timer.unref();

    PENDIENTES.set(key, { ...data, ts: Date.now(), timer });
}

function tomarPendiente(message) {
    const key = clavePendiente(message);
    const pendiente = PENDIENTES.get(key);
    if (!pendiente) return null;
    clearTimeout(pendiente.timer);
    PENDIENTES.delete(key);
    return pendiente;
}

async function reaccionar(client, message, emoji) {
    try {
        if (typeof client?.sendReaction === 'function' && message?._raw?.key) {
            await client.sendReaction(message.from, emoji, message._raw.key);
        }
    } catch (err) {
        logger.debug('[STS] No se pudo reaccionar:', err.message);
    }
}

function contenidoAudio(message) {
    const msg = message?._raw?.message;
    if (!msg) return null;
    const type = getContentType(msg);
    const content = msg[type] || {};
    if (type === 'audioMessage') return content;
    if (type === 'documentMessage' && String(content.mimetype || '').toLowerCase().startsWith('audio/')) {
        return content;
    }
    return null;
}

/**
 * Consume la nota de voz de un audio pendiente. Debe llamarse con CADA
 * mensaje, antes del routing de comandos (si no, el audio se pierde como
 * mensaje sin comando). Devuelve true si consumió el mensaje.
 */
async function consumirAudioPendiente(client, message) {
    const key = clavePendiente(message);
    if (!PENDIENTES.has(key)) return false;
    if (!contenidoAudio(message)) return false;

    const pendiente = tomarPendiente(message);
    const files = [pendiente.filePath];
    let avisoEnviado = false;

    try {
        await reaccionar(client, message, '⏳');

        const media = await timeoutPromise(message.downloadMedia(), DOWNLOAD_TIMEOUT_MS, 'Descarga de audio');
        if (!media?.data) {
            await message.reply(error('No pude descargar ese audio. Envía una nota de voz e intenta de nuevo.'));
            avisoEnviado = true;
            return true;
        }

        const audioPath = tempFile(extensionAudio(media.mimetype));
        const oggPath = tempFile('ogg');
        files.push(audioPath, oggPath);
        fs.writeFileSync(audioPath, media.toBuffer());

        const segundos = await audioAOpus(audioPath, oggPath);
        if (!segundos) {
            await message.reply(error('El audio llegó vacío. Envía una nota de voz de al menos 1 segundo.'));
            avisoEnviado = true;
            return true;
        }

        const oggBuffer = fs.readFileSync(oggPath);
        await construirYEnviar(client, message, {
            kind: pendiente.kind,
            inputPath: pendiente.filePath,
            segundos,
            oggBuffer,
            packname: pendiente.packname,
            author: pendiente.author,
            files
        });
        avisoEnviado = true;
        return true;
    } catch (err) {
        logger.error('[STS] Error al procesar el audio pendiente:', err.message);
        logger.debug('[STS] Stack:', err.stack);
        if (!avisoEnviado) {
            try {
                await message.reply(error('Ocurrió un error al crear el sticker con sonido. Intenta de nuevo.'));
            } catch (e) { /* chat cerrado */ }
        }
        return true;
    } finally {
        for (const file of files) borrarArchivo(file);
    }
}

function extensionAudio(mimetype) {
    const mt = String(mimetype || '').toLowerCase();
    if (mt.includes('ogg') || mt.includes('opus')) return 'ogg';
    if (mt.includes('mp4') || mt.includes('m4a') || mt.includes('aac')) return 'm4a';
    if (mt.includes('mpeg') || mt.includes('mp3')) return 'mp3';
    if (mt.includes('wav')) return 'wav';
    return 'ogg';
}

// ===== Media de origen =====

function getQuotedContext(raw) {
    const msg = raw?.message;
    if (!msg) return null;
    const type = getContentType(msg);
    const contextInfo = msg[type]?.contextInfo;
    return contextInfo?.quotedMessage ? contextInfo : null;
}

function clasificarMedia(mimetype, contentType) {
    if (contentType === 'stickerMessage') return 'sticker';
    const mt = String(mimetype || '').toLowerCase();
    if (mt === 'image/gif') return 'gif';
    if (mt.startsWith('video/') || contentType === 'videoMessage') return 'video';
    if (mt.startsWith('image/') || contentType === 'imageMessage') return 'image';
    return null;
}

async function resolveSourceMedia(message) {
    // 1) Media adjunto al comando (video/foto con pie ".sts")
    if (message.hasMedia) {
        try {
            const media = await timeoutPromise(message.downloadMedia(), DOWNLOAD_TIMEOUT_MS, 'Descarga de media');
            if (media?.data) {
                const type = getContentType(message._raw?.message);
                const content = message._raw?.message?.[type] || {};
                const mimetype = content.mimetype || media.mimetype || '';
                return {
                    buffer: media.toBuffer(),
                    mimetype,
                    kind: clasificarMedia(mimetype, type)
                };
            }
        } catch (err) {
            logger.warn('[STS] No se pudo descargar el media del comando:', err.message);
        }
    }

    // 2) Media del mensaje citado (responder con ".sts")
    const context = getQuotedContext(message._raw);
    if (context) {
        const quotedType = getContentType(context.quotedMessage);
        const quotedContent = context.quotedMessage[quotedType] || {};
        const quotedRaw = {
            key: {
                id: context.stanzaId,
                remoteJid: message._raw.key.remoteJid,
                fromMe: false,
                participant: context.participant
            },
            message: context.quotedMessage
        };

        try {
            const buffer = await timeoutPromise(
                downloadMediaMessage(quotedRaw, 'buffer', {}, { logger: { log() {}, info() {}, warn() {}, error() {} } }),
                DOWNLOAD_TIMEOUT_MS,
                'Descarga de media citada'
            );
            if (buffer?.length) {
                const mimetype = quotedContent.mimetype || '';
                return {
                    buffer,
                    mimetype,
                    kind: clasificarMedia(mimetype, quotedType)
                };
            }
        } catch (err) {
            logger.warn('[STS] No se pudo descargar el media citado:', err.message);
        }
    }

    return null;
}

function extensionFuente(kind, mimetype) {
    const mt = String(mimetype || '').toLowerCase();
    if (kind === 'gif' || mt.includes('gif')) return 'gif';
    if (kind === 'video' || mt.startsWith('video/')) return 'mp4';
    if (mt.includes('webp')) return 'webp';
    if (mt.includes('png')) return 'png';
    return 'jpg';
}

// ===== Generación y entrega =====

async function generarWebp(kind, inputPath, segundos) {
    const outputPath = tempFile('webp');
    try {
        const esVideo = kind === 'video' || kind === 'gif';
        const estado = esVideo
            ? await webpAnimado(inputPath, outputPath, segundos)
            : await webpQuieto(inputPath, outputPath, segundos);
        if (!estado) return null;
        return { buffer: fs.readFileSync(outputPath), animado: estado === 'animado' };
    } finally {
        borrarArchivo(outputPath);
    }
}

async function construirYEnviar(client, message, opciones) {
    const { kind, inputPath, segundos, oggBuffer, packname, author } = opciones;

    const generado = await generarWebp(kind, inputPath, segundos);
    if (!generado) {
        await message.reply(error(
            'El sticker resultante es demasiado pesado (máximo *1 MB*).\n' +
            'Envía un video más corto o con menos movimiento.'
        ));
        return;
    }

    const soundSha256 = crypto.createHash('sha256').update(oggBuffer).digest('base64');
    const webpFinal = await inyectarExif(generado.buffer, packname, author, soundSha256);

    const enviado = await enviarStickerSonido(client, message.from, webpFinal, oggBuffer, segundos, generado.animado);

    if (!enviado) {
        await client.sendMedia(
            message.from,
            BotMedia.fromBuffer(webpFinal, 'image/webp', 'sticker.webp'),
            { type: 'sticker' }
        );
        await client.sendMedia(
            message.from,
            BotMedia.fromBuffer(oggBuffer, MIME_OPUS, 'audio.ogg'),
            { asVoice: false }
        );
        await client.sendText(message.from, warn(AVISO_SIN_UNIR), { quoted: message._raw });
    }

    await reaccionar(client, message, '🔊');
    logger.info(`[STS] Procesado ${kind} de ${segundos}s (pack: ${packname || DEFAULT_PACK} / ${author}).`);
}

// ===== Textos =====

const HELP_TEXT =
    '🔊 *STICKER CON SONIDO*\n\n' +
    'Convierte un *video*, *GIF*, *foto* o *sticker* en un sticker CON SONIDO.\n\n' +
    '*Formas de uso:*\n' +
    '• Responde (cita) un video/foto/GIF/sticker con *.sts*\n' +
    '• Envía el archivo con el pie *.sts*\n\n' +
    '*Alias:* .sta, .stickersonido\n' +
    '*Personaliza:* .sts <nombre> <autor>\n\n' +
    'Si el archivo no trae audio, te pediré una nota de voz (máx. 10 s).';

function textoPedirAudio() {
    return '🔊 *AHORA EL AUDIO*\n\n' +
        `Envía un *audio o nota de voz* de máximo *${MAX_SEG} segundos* en los próximos *2 minutos*.\n\n` +
        'El sticker se generará con ese sonido.';
}

async function resolverNombres(message, args) {
    let alias = null;
    try {
        const usuario = await getUserById(message.author || message.from);
        alias = usuario?.alias || null;
    } catch (err) {
        logger.debug('[STS] No se pudo leer el alias del usuario.');
    }

    const pushname = message._raw?.pushName || '';
    const candidatos = [args[0], alias, pushname]
        .filter(Boolean)
        .map((c) => String(c).trim())
        .filter(Boolean);

    const packname = candidatos.sort((a, b) => a.length - b.length)[0] || DEFAULT_PACK;
    const author = args.slice(1).join(' ') || BOT_NAME;

    return { packname, author };
}

// ===== Comando =====

async function processStickerSonidoCommand(client, message) {
    const files = [];

    try {
        const binarios = resolverBinarios();
        if (!binarios.ffmpeg) {
            await message.reply(error(
                'ffmpeg no está instalado en el servidor.\n' +
                'Instálalo para usar stickers con sonido: *pkg install ffmpeg* (Termux) ' +
                'o *sudo apt install ffmpeg* (Linux).\n' +
                'Si ya lo instalaste, ejecuta *node scripts/check-ffmpeg.js* ' +
                'en la carpeta del bot y envía el resultado.\n' +
                'No hace falta reiniciar el bot: vuelve a enviar el comando.'
            ));
            return;
        }

        const parsed = parseCommand(message.body);
        const args = (parsed?.args || '').trim().split(/\s+/).filter(Boolean);
        const { packname, author } = await resolverNombres(message, args);

        const source = await resolveSourceMedia(message);
        if (!source || !source.kind) {
            await message.reply(HELP_TEXT);
            return;
        }

        if (source.buffer.length > MAX_INPUT_BYTES) {
            await message.reply(warn('El archivo es demasiado grande (máximo *16 MB*).'));
            return;
        }

        await reaccionar(client, message, '✅');

        const inputPath = tempFile(extensionFuente(source.kind, source.mimetype));
        files.push(inputPath);
        fs.writeFileSync(inputPath, source.buffer);

        // Video con pista de audio: se usa ese audio (recortado a 10 s).
        if (source.kind === 'video') {
            let conAudio = false;
            try {
                conAudio = await tieneAudio(inputPath);
            } catch (err) {
                logger.warn('[STS] No se pudo comprobar el audio del video:', err.message);
            }

            if (conAudio) {
                await message.reply(status('⏳ *Procesando sticker con sonido...*'));
                await reaccionar(client, message, '⏳');

                const audioPath = tempFile('ogg');
                files.push(audioPath);
                let segundos = 0;
                try {
                    segundos = await audioAOpus(inputPath, audioPath);
                } catch (err) {
                    logger.warn('[STS] No se pudo extraer el audio del video:', err.message);
                }

                if (segundos > 0) {
                    const oggBuffer = fs.readFileSync(audioPath);
                    await construirYEnviar(client, message, {
                        kind: 'video',
                        inputPath,
                        segundos,
                        oggBuffer,
                        packname,
                        author,
                        files
                    });
                    return;
                }
            }
        }

        // Sin audio (foto, GIF, sticker o video mudo): se pide una nota de voz.
        guardarPendiente(message, { filePath: inputPath, kind: source.kind, packname, author });
        files.length = 0; // la limpieza del pendiente pasa a ser suya
        await message.reply(textoPedirAudio());
    } catch (err) {
        logger.error('[STS] Error al generar el sticker con sonido:', err.message);
        logger.debug('[STS] Stack:', err.stack);

        let texto = 'Ocurrió un error al crear el sticker con sonido.\nIntenta de nuevo con otro archivo.';
        if (err.message && err.message.includes('tiempo máximo')) {
            texto = 'La conversión tardó demasiado y fue cancelada.\nPrueba con un archivo más pequeño o corto.';
        }
        try { await message.reply(error(texto)); } catch (e) { /* chat cerrado */ }
    } finally {
        for (const file of files) borrarArchivo(file);
    }
}

module.exports = {
    processStickerSonidoCommand,
    consumirAudioPendiente
};
