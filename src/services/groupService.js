const db = require('../config/database');
const logger = require('../utils/logger');

/**
 * Grupos de WhatsApp registrados en data/bhk.db.
 * Con ACCESO=activado, el bot solo responde en grupos con estado 'activo'.
 */

async function getGrupoById(id_grupo) {
    try {
        return await db.get('SELECT * FROM grupos WHERE id_grupo = ?', [id_grupo]);
    } catch (error) {
        logger.debug('[GroupService] getGrupoById:', error.message);
        return null;
    }
}

async function registrarGrupo(id_grupo, { nombre = null } = {}) {
    try {
        await db.run(
            'INSERT OR IGNORE INTO grupos (id_grupo, nombre, estado) VALUES (?, ?, ?)',
            [id_grupo, nombre, 'pendiente']
        );
        if (nombre) {
            await db.run('UPDATE grupos SET nombre = ? WHERE id_grupo = ? AND nombre IS NULL', [nombre, id_grupo]);
        }
        return await getGrupoById(id_grupo);
    } catch (error) {
        logger.debug('[GroupService] registrarGrupo:', error.message);
        return null;
    }
}

async function activarGrupo(id_grupo, { por = null, nombre = null } = {}) {
    try {
        await db.run(
            'INSERT OR IGNORE INTO grupos (id_grupo, nombre, estado) VALUES (?, ?, ?)',
            [id_grupo, nombre, 'pendiente']
        );
        await db.run(
            `UPDATE grupos
                SET estado = 'activo',
                    activado_por = ?,
                    activado_en = datetime('now'),
                    nombre = COALESCE(?, nombre)
              WHERE id_grupo = ?`,
            [por, nombre, id_grupo]
        );
        return await getGrupoById(id_grupo);
    } catch (error) {
        logger.debug('[GroupService] activarGrupo:', error.message);
        return null;
    }
}

async function desactivarGrupo(id_grupo, { por = null } = {}) {
    try {
        await db.run(
            `UPDATE grupos
                SET estado = 'pendiente',
                    activado_por = ?,
                    activado_en = NULL
              WHERE id_grupo = ?`,
            [por, id_grupo]
        );
        return await getGrupoById(id_grupo);
    } catch (error) {
        logger.debug('[GroupService] desactivarGrupo:', error.message);
        return null;
    }
}

async function listarGrupos({ estado = null, limite = 20 } = {}) {
    try {
        if (estado) {
            return await db.all(
                'SELECT * FROM grupos WHERE estado = ? ORDER BY activado_en DESC, id DESC LIMIT ?',
                [estado, limite]
            );
        }
        return await db.all(
            'SELECT * FROM grupos ORDER BY created_at DESC, id DESC LIMIT ?',
            [limite]
        );
    } catch (error) {
        logger.debug('[GroupService] listarGrupos:', error.message);
        return [];
    }
}

module.exports = {
    getGrupoById,
    registrarGrupo,
    activarGrupo,
    desactivarGrupo,
    listarGrupos
};
