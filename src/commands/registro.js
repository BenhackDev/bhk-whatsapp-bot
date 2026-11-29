/**
 * registro.js — #reg (nombre + alias) y #perfil
 *
 * #reg abre un flujo de dos pasos en el privado:
 *   1. nombre
 *   2. alias (único)
 *
 * Al terminar guarda nombre, alias y la fecha interna del registro en
 * data/bhk.db y responde con la ficha de #perfil.
 *
 * Mientras el flujo está abierto, los mensajes de texto se consumen aquí
 * (no llegan al router). Si el usuario escribe un comando, el flujo se
 * cancela y el comando sigue su curso normal.
 */

const { build, textToItem, info, success, warn, error } = require('../config/branding');
const db = require('../config/database');
const logger = require('../utils/logger');
const { normalizarJid, esGrupo, soloDigitos } = require('../services/accessService');
const { getUserById, registrarPerfil, aliasExists } = require('../services/userService');

const TTL_MS = 5 * 60 * 1000;
const MAX_PENDIENTES = 500;
const CANCELAR = new Set(['cancelar', 'cancela', 'salir']);

const SIN_BASE = '⚠️ La base local (*data/bhk.db*) no está disponible, así que no puedo guardar tu registro.';

const pendientes = new Map();

function claveDeChat(chatId, autorId) {
    const chat = normalizarJid(chatId);
    return `${chat}|${normalizarJid(autorId || chatId) || chat}`;
}

function clave(message) {
    return claveDeChat(message.from, message.author || message.from);
}

/**
 * ¿Hay un #reg abierto en este chat?
 *
 * Lo consulta la capa de eventos antes de descartar el texto libre de un
 * mensaje propio: en Android el jid del chat contigo mismo puede llegar como
 * `@lid` y no coincidir con el número del bot, así que tras `#reg` el nombre
 * y el alias deben entrar igualmente.
 */
function tieneFlujoPendiente(chatId, autorId) {
    const estado = pendientes.get(claveDeChat(chatId, autorId));
    if (!estado) return false;
    if (estado.expira <= Date.now()) {
        pendientes.delete(claveDeChat(chatId, autorId));
        return false;
    }
    return true;
}

function respond(client, message, texto) {
    return client.sendText(message.from, texto, { quoted: message._raw });
}

function guardar(k, estado) {
    pendientes.set(k, estado);
    if (pendientes.size > MAX_PENDIENTES) {
        const primera = pendientes.keys().next().value;
        pendientes.delete(primera);
    }
}

/** '2026-11-29 14:32:10' (UTC de SQLite) -> '29 nov 2026, 14:32' local. */
function formatearFecha(valor) {
    if (!valor) return null;
    const texto = String(valor);
    const fecha = new Date(texto.includes('T') ? texto : `${texto.replace(' ', 'T')}Z`);
    if (Number.isNaN(fecha.getTime())) return texto;

    try {
        return fecha.toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
    } catch (err) {
        return fecha.toISOString().slice(0, 16).replace('T', ' ');
    }
}

function cuerpoPerfil(usuario, id) {
    const activo = usuario.estado === 'activo';
    const lineas = [
        '*Perfil*',
        `• Nombre: *${usuario.nombre || '—'}*`,
        `• Alias: *${usuario.alias ? `@${usuario.alias}` : '—'}*`,
        `• Número: ${soloDigitos(id)}`,
        `• Registrado: ${formatearFecha(usuario.registrado_en || usuario.created_at) || '—'}`,
        `• Estado: ${activo ? '🟢 activo' : '🟡 pendiente'}`
    ];

    if (!activo) {
        lineas.push('', 'Activa el bot en este chat con *#bot on*.');
    }

    return lineas.join('\n');
}

function tarjetaPerfil(texto) {
    return build([textToItem(texto, '👤')], { type: 'profile' });
}

async function comandoReg(parsed, message, client) {
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    if (esGrupo(message.from)) {
        return respond(client, message, warn(
            'El registro es personal.\n' +
            'Escribe en mi privado y usa *#reg*.'
        ));
    }

    const id = normalizarJid(message.author || message.from);
    const usuario = await getUserById(id);

    if (usuario?.nombre && usuario?.alias) {
        return respond(client, message, info(
            `Ya estás registrado como *${usuario.nombre}* (@${usuario.alias}).\n` +
            'Mira tu ficha con *#perfil*.'
        ));
    }

    guardar(clave(message), { id, paso: 'nombre', expira: Date.now() + TTL_MS });

    return respond(client, message, info([
        '📝 *Registro*',
        '',
        '1️⃣ Escribe tu *nombre* (de 2 a 40 caracteres).',
        '',
        'Escribe *cancelar* para salir.'
    ].join('\n')));
}

/**
 * Atiende el texto libre del flujo de registro.
 * Devuelve true si el mensaje ya fue consumido por el flujo.
 */
async function continuarRegistro(client, message, parsed) {
    const k = clave(message);
    const estado = pendientes.get(k);
    if (!estado) return false;

    if (estado.expira <= Date.now()) {
        pendientes.delete(k);
        return false;
    }

    // Cualquier comando cancela el flujo y se procesa normalmente.
    if (parsed) {
        pendientes.delete(k);
        return false;
    }

    const texto = String(message.body || '').trim();
    if (!texto) return true;

    if (CANCELAR.has(texto.toLowerCase())) {
        pendientes.delete(k);
        await respond(client, message, info('Registro cancelado. Lo retomas cuando quieras con *#reg*.'));
        return true;
    }

    try {
        if (estado.paso === 'nombre') {
            if (texto.length < 2 || texto.length > 40) {
                await respond(client, message, warn('El nombre debe tener entre 2 y 40 caracteres.'));
                return true;
            }

            estado.nombre = texto;
            estado.paso = 'alias';
            estado.expira = Date.now() + TTL_MS;

            await respond(client, message, info(
                `Genial, *${estado.nombre}*.\n\n` +
                '2️⃣ Elige tu *alias* (de 2 a 20 caracteres, sin espacios).\n' +
                'Solo letras, números, punto, guion y guion bajo.'
            ));
            return true;
        }

        const alias = texto.replace(/^@/, '');
        if (!/^[a-zA-Z0-9._-]{2,20}$/.test(alias)) {
            await respond(client, message, warn(
                'Alias no válido.\n' +
                'Usa de 2 a 20 caracteres: letras, números, punto, guion o guion bajo (sin espacios).'
            ));
            return true;
        }

        if (await aliasExists(alias)) {
            await respond(client, message, warn('Ese alias ya está en uso. Elige otro.'));
            return true;
        }

        const id = estado.id || normalizarJid(message.author || message.from);
        const perfil = await registrarPerfil(id, { nombre: estado.nombre, alias });

        if (!perfil) {
            pendientes.delete(k);
            await respond(client, message, error('No se pudo guardar tu registro. Vuelve a empezar con *#reg*.'));
            return true;
        }

        pendientes.delete(k);
        await respond(client, message, success(`¡Registro completo, *${perfil.nombre}*!`));
        await respond(client, message, tarjetaPerfil(cuerpoPerfil(perfil, id)));
        return true;
    } catch (err) {
        logger.debug('[Registro] Error en el flujo:', err.message);
        pendientes.delete(k);
        await respond(client, message, error('Algo falló durante el registro. Empieza de nuevo con *#reg*.'));
        return true;
    }
}

async function comandoPerfil(message, client) {
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    if (esGrupo(message.from)) {
        return respond(client, message, warn('Tu perfil es personal.\nPídemelo en privado con *#perfil*.'));
    }

    const id = normalizarJid(message.author || message.from);
    const usuario = await getUserById(id);

    if (!usuario?.nombre && !usuario?.alias) {
        return respond(client, message, info('Todavía no tienes perfil.\nRegístrate con *#reg*.'));
    }

    return respond(client, message, tarjetaPerfil(cuerpoPerfil(usuario, id)));
}

module.exports = { comandoReg, continuarRegistro, comandoPerfil, tieneFlujoPendiente };
