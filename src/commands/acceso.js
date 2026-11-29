/**
 * acceso.js — Activación de usuarios y grupos.
 *
 * Comandos:
 *   #bot on / #actibot      activa el chat actual (privado) o el grupo (dueño)
 *   #bot off                apaga el bot en ese chat o grupo
 *   .activar <código>       (privado) activa tu número con el código del .env
 *   .activar <número>       (admin)  activa un número directamente
 *   .desactivar <número>    (admin)  devuelve el número a "pendiente"
 *   .activar-grupo          (admin)  activa el grupo actual
 *   .desactivar-grupo       (admin)  desactiva el grupo actual
 *   .usuarios               (admin)  lista los últimos números registrados
 *   .grupos                 (admin)  lista los últimos grupos registrados
 *   .acceso                 (admin)  muestra el modo y la base local
 */

const { error, success, info, warn } = require('../config/branding');
const db = require('../config/database');
const { getGrupoById } = require('../services/groupService');
const logger = require('../utils/logger');
const {
    ACCESO,
    CLAVE_ACTIVACION,
    esAdmin,
    esGrupo,
    normalizarJid,
    jidDeNumero
} = require('../services/accessService');
const {
    activarUsuario,
    desactivarUsuario,
    getUserById,
    listarUsuarios
} = require('../services/userService');
const {
    activarGrupo,
    desactivarGrupo,
    listarGrupos
} = require('../services/groupService');

const SIN_BASE = '⚠️ La base local (*data/bhk.db*) no está disponible. Revisa la terminal: el bot necesita Node 24+ para usar `node:sqlite`.';

function respond(client, message, texto) {
    return client.sendText(message.from, texto, { quoted: message._raw });
}

function exigirAdmin(message) {
    return esAdmin(message);
}

async function comandoActivar(parsed, message, client) {
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    const args = (parsed.args || '').trim();
    const admin = exigirAdmin(message);

    // Admin con número: activación directa.
    if (admin && args) {
        const id = jidDeNumero(args);
        if (id) {
            const usuario = await activarUsuario(id, { por: 'admin' });
            if (!usuario) return respond(client, message, error('No se pudo activar ese número.'));
            return respond(client, message, success(
                `Número *${id}* activado.\nYa puede usar el bot en privado.`
            ));
        }
    }

    if (esGrupo(message.from)) {
        return respond(client, message, warn(
            'La activación de usuarios se hace en el privado del bot.\n' +
            'Para habilitar este grupo usa: *.activar-grupo*'
        ));
    }

    if (!args) {
        return respond(client, message, info(
            'Escribe el código que te dieron así:\n' +
            '*.activar TU-CODIGO*'
        ));
    }

    if (!CLAVE_ACTIVACION) {
        return respond(client, message, error(
            'No hay código de activación configurado.\n' +
            'Pide a quien administra el bot que active tu número.'
        ));
    }

    if (args !== CLAVE_ACTIVACION) {
        return respond(client, message, error('Código incorrecto. Revísalo y vuelve a intentarlo.'));
    }

    const id = normalizarJid(message.author || message.from);
    const usuario = await activarUsuario(id, { por: 'codigo' });
    if (!usuario) return respond(client, message, error('No se pudo guardar la activación.'));

    return respond(client, message, success(
        '¡Listo! Tu número quedó activado.\n' +
        'Escribe *.menu* para empezar.'
    ));
}

async function comandoDesactivar(parsed, message, client) {
    if (!exigirAdmin(message)) {
        return respond(client, message, error('Solo el administrador del bot puede desactivar números.'));
    }
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    const id = jidDeNumero(parsed.args);
    if (!id) {
        return respond(client, message, warn('Uso: *.desactivar 51987654321*'));
    }

    const usuario = await getUserById(id);
    if (!usuario) {
        return respond(client, message, error(`El número *${id}* no está registrado.`));
    }

    await desactivarUsuario(id, { por: 'admin' });
    return respond(client, message, success(
        `Número *${id}* desactivado.\nDejará de recibir respuestas hasta que lo actives otra vez.`
    ));
}

async function comandoActivarGrupo(parsed, message, client) {
    if (!exigirAdmin(message)) {
        return respond(client, message, error('Solo el administrador del bot puede activar grupos.'));
    }
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    const id = parsed.args?.trim()
        ? normalizarJid(parsed.args.trim())
        : normalizarJid(message.from);

    if (!esGrupo(id)) {
        return respond(client, message, warn(
            'Usa este comando dentro del grupo o indica su ID:\n' +
            '*.activar-grupo 120363000000000000@g.us*'
        ));
    }

    const grupo = await activarGrupo(id, { por: 'admin' });
    if (!grupo) return respond(client, message, error('No se pudo activar el grupo.'));

    return respond(client, message, success(
        `Grupo *${id}* activado.\nEl bot responderá aquí a los comandos.`
    ));
}

async function comandoDesactivarGrupo(parsed, message, client) {
    if (!exigirAdmin(message)) {
        return respond(client, message, error('Solo el administrador del bot puede desactivar grupos.'));
    }
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    const id = parsed.args?.trim()
        ? normalizarJid(parsed.args.trim())
        : normalizarJid(message.from);

    if (!esGrupo(id)) {
        return respond(client, message, warn('Usa este comando dentro del grupo o indica su ID.'));
    }

    const grupo = await desactivarGrupo(id, { por: 'admin' });
    if (!grupo) return respond(client, message, error('Ese grupo no está registrado.'));

    return respond(client, message, success(`Grupo *${id}* desactivado.`));
}

const ACCIONES_ON = new Set(['on', 'activar', 'si', 'sí', '1', 'encender', 'abrir']);
const ACCIONES_OFF = new Set(['off', 'desactivar', 'no', '0', 'apagar', 'cerrar']);

/**
 * #bot on | #bot off | #bot (estado)
 * #actibot es un atajo de #bot on.
 *
 * En privado cualquiera puede activar su propio chat; en un grupo solo los
 * administradores, y un grupo no activado sigue en silencio absoluto.
 */
async function comandoBot(parsed, message, client) {
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    const chatId = normalizarJid(message.from);
    const enGrupo = esGrupo(chatId);
    const admin = exigirAdmin(message);
    const valor = (parsed.args || '').trim().toLowerCase().split(/\s+/)[0];

    if (enGrupo && !admin) {
        return respond(client, message, error('Solo un administrador puede activar o apagar el bot en este grupo.'));
    }

    const accion = parsed.command === 'actibot'
        ? 'on'
        : ACCIONES_ON.has(valor)
            ? 'on'
            : ACCIONES_OFF.has(valor)
                ? 'off'
                : null;

    if (!accion) {
        const actual = enGrupo
            ? (await getGrupoById(chatId))?.estado
            : (await getUserById(chatId))?.estado;
        const encendido = actual === 'activo';

        return respond(client, message, info([
            `El bot en este ${enGrupo ? 'grupo' : 'chat'} está: *${encendido ? 'ON 🟢' : 'OFF 🟡'}*`,
            '',
            'Actívalo con *#bot on*',
            'Apágalo con *#bot off*'
        ].join('\n')));
    }

    if (accion === 'on') {
        if (enGrupo) {
            const grupo = await activarGrupo(chatId, { por: admin ? 'admin' : 'bot-on' });
            if (!grupo) return respond(client, message, error('No se pudo activar el grupo.'));
            return respond(client, message, success(
                '🔔 Bot *activado* en este grupo.\nLos comandos ya funcionan aquí.'
            ));
        }

        const usuario = await activarUsuario(chatId, { por: 'bot-on' });
        if (!usuario) return respond(client, message, error('No se pudo activar tu número.'));

        const faltaPerfil = !usuario.nombre || !usuario.alias;
        return respond(client, message, success([
            '🔔 Bot *activado* en este chat.',
            'Escribe *.menu* para ver los comandos.',
            faltaPerfil ? 'Completa tu ficha con *#reg*.' : 'Mira tu ficha con *#perfil*.'
        ].join('\n')));
    }

    if (enGrupo) {
        const grupo = await desactivarGrupo(chatId, { por: 'admin' });
        if (!grupo) return respond(client, message, error('Ese grupo no está registrado.'));
        return respond(client, message, success('🔕 Bot *apagado* en este grupo.\nVolverá a responder con *#bot on*.'));
    }

    const usuario = await desactivarUsuario(chatId, { por: 'bot-off' });
    if (!usuario) return respond(client, message, error('No se pudo apagar el bot en este chat.'));
    return respond(client, message, success('🔕 Bot *apagado* en este chat.\nPuedes volver con *#bot on*.'));
}

function lineaUsuario(usuario) {
    const icono = usuario.estado === 'activo' ? '🟢' : '🟡';
    const etiqueta = usuario.alias ? ` (@${usuario.alias})` : '';
    const nombre = usuario.nombre ? ` · ${usuario.nombre}` : '';
    return `${icono} ${usuario.id_usuario}${nombre}${etiqueta} — ${usuario.estado}`;
}

function lineaGrupo(grupo) {
    const icono = grupo.estado === 'activo' ? '🟢' : '🟡';
    return `${icono} ${grupo.id_grupo} — ${grupo.estado}`;
}

async function comandoUsuarios(message, client) {
    if (!exigirAdmin(message)) {
        return respond(client, message, error('Solo el administrador del bot puede ver los usuarios.'));
    }
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    const usuarios = await listarUsuarios({ limite: 25 });
    if (usuarios.length === 0) {
        return respond(client, message, info('Todavía no hay números registrados.'));
    }

    return respond(client, message, info(
        `*Últimos ${usuarios.length} números*\n\n` +
        usuarios.map(lineaUsuario).join('\n')
    ));
}

async function comandoGrupos(message, client) {
    if (!exigirAdmin(message)) {
        return respond(client, message, error('Solo el administrador del bot puede ver los grupos.'));
    }
    if (!db.isDisponible()) return respond(client, message, error(SIN_BASE));

    const grupos = await listarGrupos({ limite: 25 });
    if (grupos.length === 0) {
        return respond(client, message, info('Todavía no hay grupos registrados.'));
    }

    return respond(client, message, info(
        `*Últimos ${grupos.length} grupos*\n\n` +
        grupos.map(lineaGrupo).join('\n')
    ));
}

async function comandoAcceso(message, client) {
    if (!exigirAdmin(message)) {
        return respond(client, message, error('Solo el administrador del bot puede ver esta configuración.'));
    }

    const datos = db.getDatabaseInfo();
    const estadoBase = db.isDisponible() ? '🟢 disponible' : '🔴 no disponible';
    const activos = (await listarUsuarios({ estado: 'activo', limite: 1000 })).length;
    const pendientes = (await listarUsuarios({ estado: 'pendiente', limite: 1000 })).length;

    return respond(client, message, [
        '🔐 *Control de acceso*',
        '',
        `• Modo: *${ACCESO}*`,
        `• Código de activación: ${CLAVE_ACTIVACION ? 'configurado' : 'sin configurar'}`,
        `• Base local: ${estadoBase}`,
        `• Archivo: ${datos.file}`,
        `• Usuarios activos: ${activos}`,
        `• Usuarios pendientes: ${pendientes}`,
        '',
        'Cambia el modo con ACCESO=abierto|activado en el .env'
    ].join('\n'));
}

async function gestionarAcceso(parsed, message, client) {
    try {
        switch (parsed.command) {
            case 'bot':
            case 'actibot':
                return await comandoBot(parsed, message, client);
            case 'activar':
                return await comandoActivar(parsed, message, client);
            case 'desactivar':
                return await comandoDesactivar(parsed, message, client);
            case 'activar-grupo':
                return await comandoActivarGrupo(parsed, message, client);
            case 'desactivar-grupo':
                return await comandoDesactivarGrupo(parsed, message, client);
            case 'usuarios':
                return await comandoUsuarios(message, client);
            case 'grupos':
                return await comandoGrupos(message, client);
            case 'acceso':
                return await comandoAcceso(message, client);
            default:
                return undefined;
        }
    } catch (err) {
        logger.debug('[Acceso] Error gestionando el comando:', err.message);
        return respond(client, message, error('No se pudo completar la operación de acceso.'));
    }
}

module.exports = { gestionarAcceso };
