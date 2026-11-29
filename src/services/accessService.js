/**
 * accessService.js — Compuerta de acceso.
 *
 * Decide si un mensaje puede llegar al router de comandos:
 *   - fromMe            -> siempre pasa (administración desde el propio número)
 *   - ACCESO=abierto    -> pasa todo el mundo
 *   - Grupo             -> solo si ese @g.us está activo en la base local
 *   - Privado           -> solo si el número está activo en la base local
 *   - Sin base local    -> se permite todo (degradación elegante, con aviso)
 *
 * Los comandos que permiten activarse o registrarse (#bot on, #actibot, #reg
 * y el antiguo .activar) se dejan pasar aunque el número esté pendiente, para
 * que el usuario pueda abrirse paso sin intervención del dueño.
 */

const { ACCESO, OWNER_NUMBERS, CLAVE_ACTIVACION, PREFIXES } = require('../config/constants');
const db = require('../config/database');
const logger = require('../utils/logger');
const { getUserById, registrarUsuario, activarUsuario } = require('./userService');
const { getGrupoById, registrarGrupo } = require('./groupService');

const AVISO_TTL_MS = 10 * 60 * 1000;
const AVISO_LIMITE = 500;
const avisosEnviados = new Map();

const ownersListos = new Set();

/** Comandos que un número pendiente puede usar para activarse o registrarse. */
const COMANDOS_ACTIVACION = new Set(['bot', 'actibot', 'reg', 'activar']);

/** `51987654321:12@s.whatsapp.net` -> `51987654321@c.us` */
function normalizarJid(id) {
    if (!id) return null;
    return String(id)
        .replace(/:\d+(?=@)/, '')
        .replace(/@s\.whatsapp\.net$/, '@c.us');
}

function soloDigitos(id) {
    return String(id || '').split('@')[0].replace(/\D/g, '');
}

function esGrupo(id) {
    return String(id || '').endsWith('@g.us');
}

/** `51987654321` -> `51987654321@c.us` */
function jidDeNumero(valor) {
    const digitos = String(valor || '').replace(/\D/g, '');
    // Un número de WhatsApp ronda los 8-15 dígitos; menos es un código.
    return digitos.length >= 8 ? `${digitos}@c.us` : null;
}

/**
 * Administradores del bot: el propio número (fromMe) o los de OWNER_NUMBER.
 */
function esAdmin(message) {
    if (!message) return false;
    if (message.fromMe) return true;
    return OWNER_NUMBERS.includes(soloDigitos(message.author || message.from));
}

/** Un dueño siempre queda activo (una sola escritura por proceso). */
async function asegurarOwner(id) {
    if (ownersListos.has(id)) return;
    const usuario = await getUserById(id);
    if (usuario?.estado === 'activo') {
        ownersListos.add(id);
        return;
    }
    const activado = await activarUsuario(id, { por: 'owner' });
    if (activado) ownersListos.add(id);
}

function debeAvisar(id) {
    const ahora = Date.now();
    const ultimo = avisosEnviados.get(id) || 0;
    if (ahora - ultimo < AVISO_TTL_MS) return false;

    avisosEnviados.set(id, ahora);
    if (avisosEnviados.size > AVISO_LIMITE) {
        const clave = avisosEnviados.keys().next().value;
        avisosEnviados.delete(clave);
    }
    return true;
}

/**
 * ¿Puede este mensaje ejecutar comandos?
 *
 * Devuelve:
 *   { ok: true, motivo }
 *   { ok: false, silencioso }        -> grupo no activado (sin respuesta)
 *   { ok: false, avisar: true, ... } -> privado pendiente (una sola vez)
 */
async function verificarAcceso(message, parsed = null) {
    if (!message) return { ok: false, silencioso: true };
    if (message.fromMe) return { ok: true, motivo: 'propio' };
    if (ACCESO === 'abierto') return { ok: true, motivo: 'abierto' };
    if (!db.isDisponible()) return { ok: true, motivo: 'sin_base' };

    const chatId = normalizarJid(message.from);
    const autorId = normalizarJid(message.author || message.from);
    const admin = esAdmin(message);

    if (esGrupo(chatId)) {
        await registrarGrupo(chatId);
        const grupo = await getGrupoById(chatId);

        if (grupo?.estado === 'activo') return { ok: true, motivo: 'grupo' };
        if (admin) return { ok: true, motivo: 'admin' };

        // Silencio total en grupos no autorizados: el bot no debe dar señales.
        logger.debug(`[Acceso] Grupo ignorado (no activado): ${chatId}`);
        return { ok: false, silencioso: true };
    }

    await registrarUsuario(autorId);

    if (admin) {
        await asegurarOwner(autorId);
        return { ok: true, motivo: 'owner' };
    }

    const usuario = await getUserById(autorId);
    if (usuario?.estado === 'activo') return { ok: true, motivo: 'activo' };

    // Dejar pasar los comandos con los que uno se activa o se registra.
    if (parsed && COMANDOS_ACTIVACION.has(parsed.command)) {
        return { ok: true, motivo: 'intento_activacion', pendiente: true };
    }

    return {
        ok: false,
        silencioso: false,
        avisar: debeAvisar(autorId),
        chatId
    };
}

/** Mensaje único para un número que todavía no está activado. */
async function enviarAvisoSinAcceso(client, message) {
    const prefijo = PREFIXES[0] || '.';
    const texto = [
        '🔐 *Acceso pendiente*',
        '',
        'Este número todavía no está activado en el bot.',
        '',
        `Actívalo escribiendo: *#bot on*`,
        `Registra tu perfil con: *#reg*`,
        '',
        `También puedes pedirle a quien administra el bot que escriba *${prefijo}activar TU-NUMERO*.`
    ].join('\n');

    try {
        await client.sendText(message.from, texto, { quoted: message._raw });
    } catch (error) {
        logger.debug('[Acceso] No se pudo enviar el aviso:', error.message);
    }
}

module.exports = {
    ACCESO,
    COMANDOS_ACTIVACION,
    CLAVE_ACTIVACION,
    OWNER_NUMBERS,
    normalizarJid,
    jidDeNumero,
    soloDigitos,
    esGrupo,
    esAdmin,
    verificarAcceso,
    enviarAvisoSinAcceso
};
