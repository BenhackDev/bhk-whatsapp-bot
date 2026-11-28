/**
 * acceso.js — Activación de usuarios y grupos.
 *
 * Comandos:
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
    return client.sendText(message.from, texto);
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

function lineaUsuario(usuario) {
    const icono = usuario.estado === 'activo' ? '🟢' : '🟡';
    const alias = usuario.alias ? ` (${usuario.alias})` : '';
    return `${icono} ${usuario.id_usuario}${alias} — ${usuario.estado}`;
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
