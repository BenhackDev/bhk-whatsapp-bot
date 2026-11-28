const db = require('../config/database');
const logger = require('../utils/logger');

/**
 * Usuarios (números de WhatsApp) guardados en data/bhk.db.
 *
 * Estados:
 *   - pendiente -> registrado, pero el bot no le responde
 *   - activo    -> puede usar el bot en privado
 *
 * Todos los errores se capturan: si la base falla, el bot no se cae.
 */

const ESTADOS = ['pendiente', 'activo'];

async function getUserById(id_usuario) {
    try {
        return await db.get('SELECT * FROM usuarios WHERE id_usuario = ?', [id_usuario]);
    } catch (error) {
        logger.debug('[UserService] getUserById:', error.message);
        return null;
    }
}

/**
 * Guarda el perfil del usuario (#reg): nombre, alias y la fecha interna
 * del registro. El número se crea como 'pendiente' si aún no existía.
 */
async function registrarPerfil(id_usuario, { nombre, alias }) {
    try {
        await db.run(
            'INSERT OR IGNORE INTO usuarios (id_usuario, estado) VALUES (?, ?)',
            [id_usuario, 'pendiente']
        );
        await db.run(
            `UPDATE usuarios
                SET nombre = ?,
                    alias = ?,
                    registrado_en = datetime('now'),
                    updated_at = datetime('now')
              WHERE id_usuario = ?`,
            [nombre, alias, id_usuario]
        );
        return await getUserById(id_usuario);
    } catch (error) {
        logger.debug('[UserService] registrarPerfil:', error.message);
        return null;
    }
}

/** Registra el número si es la primera vez (sin activarlo). */
async function registrarUsuario(id_usuario) {
    try {
        await db.run(
            'INSERT OR IGNORE INTO usuarios (id_usuario, estado) VALUES (?, ?)',
            [id_usuario, 'pendiente']
        );
        return await getUserById(id_usuario);
    } catch (error) {
        logger.debug('[UserService] registrarUsuario:', error.message);
        return null;
    }
}

async function activarUsuario(id_usuario, { por = null } = {}) {
    try {
        await db.run(
            'INSERT OR IGNORE INTO usuarios (id_usuario, estado) VALUES (?, ?)',
            [id_usuario, 'pendiente']
        );
        await db.run(
            `UPDATE usuarios
                SET estado = 'activo',
                    activado_por = ?,
                    activado_en = datetime('now'),
                    updated_at = datetime('now')
              WHERE id_usuario = ?`,
            [por, id_usuario]
        );
        return await getUserById(id_usuario);
    } catch (error) {
        logger.debug('[UserService] activarUsuario:', error.message);
        return null;
    }
}

async function desactivarUsuario(id_usuario, { por = null } = {}) {
    try {
        await db.run(
            `UPDATE usuarios
                SET estado = 'pendiente',
                    activado_por = ?,
                    activado_en = NULL,
                    updated_at = datetime('now')
              WHERE id_usuario = ?`,
            [por, id_usuario]
        );
        return await getUserById(id_usuario);
    } catch (error) {
        logger.debug('[UserService] desactivarUsuario:', error.message);
        return null;
    }
}

async function listarUsuarios({ estado = null, limite = 20 } = {}) {
    try {
        if (estado) {
            return await db.all(
                'SELECT * FROM usuarios WHERE estado = ? ORDER BY updated_at DESC, id DESC LIMIT ?',
                [estado, limite]
            );
        }
        return await db.all(
            'SELECT * FROM usuarios ORDER BY updated_at DESC, id DESC LIMIT ?',
            [limite]
        );
    } catch (error) {
        logger.debug('[UserService] listarUsuarios:', error.message);
        return [];
    }
}

async function aliasExists(alias) {
    try {
        const row = await db.get('SELECT id FROM usuarios WHERE alias = ?', [alias]);
        return !!row;
    } catch (error) {
        logger.debug('[UserService] aliasExists:', error.message);
        return false;
    }
}

async function updateAlias(id_usuario, alias) {
    try {
        await db.run(
            `UPDATE usuarios SET alias = ?, updated_at = datetime('now') WHERE id_usuario = ?`,
            [alias, id_usuario]
        );
        return true;
    } catch (error) {
        logger.debug('[UserService] updateAlias:', error.message);
        return false;
    }
}

module.exports = {
    ESTADOS,
    getUserById,
    registrarUsuario,
    registrarPerfil,
    // Nombre anterior, mantenido por compatibilidad con la documentación.
    registerUser: registrarUsuario,
    activarUsuario,
    desactivarUsuario,
    listarUsuarios,
    aliasExists,
    updateAlias
};
