/**
 * database.js — Persistencia local en un archivo SQLite.
 *
 * Ya NO se necesita MySQL ni ningún servidor: los datos viven en
 * `data/bhk.db` (configurable con DB_FILE) dentro del propio equipo.
 *
 * Motor: `node:sqlite`, incluido en Node.js.
 *   - Node 24+      -> funciona sin flags.
 *   - Node 22.5-23.3 -> requiere `node --experimental-sqlite bhk-bot.js`.
 *
 * Si el motor no está disponible o el archivo no se puede abrir, el bot
 * sigue funcionando (degradación elegante): se desactivan el registro y el
 * control de acceso, y se avisa una sola vez en la terminal.
 */

const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');
const registry = require('../cli/serviceRegistry');

const DEFAULT_FILE = path.join(__dirname, '..', '..', 'data', 'bhk.db');
const DB_FILE = path.resolve(process.cwd(), process.env.DB_FILE || DEFAULT_FILE);

const SCHEMA = `
    CREATE TABLE IF NOT EXISTS usuarios (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        id_usuario TEXT NOT NULL UNIQUE,
        nombre TEXT,
        alias TEXT UNIQUE,
        registrado_en TEXT,
        estado TEXT NOT NULL DEFAULT 'pendiente',
        activado_por TEXT,
        activado_en TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_usuarios_estado ON usuarios(estado);

    CREATE TABLE IF NOT EXISTS grupos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        id_grupo TEXT NOT NULL UNIQUE,
        nombre TEXT,
        estado TEXT NOT NULL DEFAULT 'pendiente',
        activado_por TEXT,
        activado_en TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_grupos_estado ON grupos(estado);

    CREATE TABLE IF NOT EXISTS uso_bot (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        id_usuario TEXT NOT NULL,
        comando TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_uso_usuario ON uso_bot(id_usuario);
`;

let handle = null;
let dbStatus = 'connecting'; // 'connected' | 'unconfigured' | 'connecting'
let lastError = null;

const statements = new Map();

function getDatabaseStatus() {
    return dbStatus;
}

function getDatabaseInfo() {
    return { engine: 'sqlite', file: DB_FILE, status: dbStatus, error: lastError };
}

/** ¿La base local está abierta y lista para consultas? */
function isDisponible() {
    return dbStatus === 'connected' && !!handle;
}

function open() {
    if (handle) return handle;

    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

    const db = new DatabaseSync(DB_FILE);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    handle = db;
    return db;
}

function prepare(sql) {
    const cached = statements.get(sql);
    if (cached) return cached;

    const statement = open().prepare(sql);
    statements.set(sql, statement);
    return statement;
}

function normalizarParams(params) {
    if (!Array.isArray(params)) return [];
    // node:sqlite solo acepta null/number/string/bigint/Buffer.
    return params.map((p) => (p === undefined ? null : p));
}

function requireDb() {
    if (!isDisponible()) {
        throw new Error('Base de datos local no disponible.');
    }
}

/** SELECT: devuelve un array de filas. */
async function all(sql, params = []) {
    requireDb();
    return prepare(sql).all(...normalizarParams(params));
}

/** SELECT: devuelve la primera fila o null. */
async function get(sql, params = []) {
    requireDb();
    const row = prepare(sql).get(...normalizarParams(params));
    return row === undefined ? null : row;
}

/** INSERT/UPDATE/DELETE: devuelve { changes, lastInsertRowid }. */
async function run(sql, params = []) {
    requireDb();
    const result = prepare(sql).run(...normalizarParams(params));
    return {
        changes: Number(result.changes || 0),
        lastInsertRowid: Number(result.lastInsertRowid || 0)
    };
}

/** Añade una columna si un archivo antiguo no la tiene (migración suave). */
function ensureColumn(db, table, column, definition) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((c) => c.name === column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
}

function migrate(db) {
    ensureColumn(db, 'usuarios', 'nombre', 'TEXT');
    ensureColumn(db, 'usuarios', 'registrado_en', 'TEXT');
    ensureColumn(db, 'usuarios', 'estado', "TEXT NOT NULL DEFAULT 'pendiente'");
    ensureColumn(db, 'usuarios', 'activado_por', 'TEXT');
    ensureColumn(db, 'usuarios', 'activado_en', 'TEXT');
    ensureColumn(db, 'usuarios', 'created_at', 'TEXT');
    ensureColumn(db, 'usuarios', 'updated_at', 'TEXT');
}

async function initializeDatabase() {
    try {
        const db = open();
        db.exec(SCHEMA);
        migrate(db);

        dbStatus = 'connected';
        lastError = null;
        registry.setService('database', 'ok', `SQLite · ${path.basename(DB_FILE)}`);
        logger.debug(`[DB] SQLite listo en ${DB_FILE}`);
    } catch (error) {
        dbStatus = 'unconfigured';
        lastError = error.message;

        logger.debug('[DB] No se pudo abrir la base local:', error.message);
        registry.setService('database', 'optional', 'sin persistencia', true);

        logger.once('db.unavailable', () => {
            if (/node:sqlite/i.test(error.message)) {
                logger.warn(
                    `🟡 Node ${process.versions.node} no incluye "node:sqlite". ` +
                    'Usa Node 24+ (o Node 22.5+ con --experimental-sqlite). ' +
                    'El bot seguirá funcionando sin registro ni control de acceso.'
                );
            } else {
                logger.warn(
                    '🟡 No se pudo abrir la base local (data/bhk.db). ' +
                    'El bot seguirá funcionando sin registro ni control de acceso.'
                );
            }
        });
    }
}

module.exports = {
    all,
    get,
    run,
    isDisponible,
    initializeDatabase,
    getDatabaseStatus,
    getDatabaseInfo,
    DB_FILE
};
