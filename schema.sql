-- ============================================
-- BHK WhatsApp Bot - Esquema de base de datos local
-- Motor: SQLite (archivo data/bhk.db)
--
-- No hace falta ejecutar nada: el bot crea el archivo y las tablas
-- automáticamente al arrancar (src/config/database.js).
-- Este archivo sirve como referencia / para inspecciones manuales:
--   sqlite3 data/bhk.db < schema.sql
-- ============================================

-- Números registrados. estado: 'pendiente' | 'activo'
CREATE TABLE IF NOT EXISTS usuarios (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  id_usuario   TEXT NOT NULL UNIQUE,               -- ej: 51987654321@c.us
  alias        TEXT UNIQUE,                        -- alias opcional
  estado       TEXT NOT NULL DEFAULT 'pendiente',
  activado_por TEXT,                               -- owner | admin | codigo
  activado_en  TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_usuarios_estado ON usuarios(estado);

-- Grupos registrados. estado: 'pendiente' | 'activo'
CREATE TABLE IF NOT EXISTS grupos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  id_grupo     TEXT NOT NULL UNIQUE,               -- ej: 120363000000000000@g.us
  nombre       TEXT,
  estado       TEXT NOT NULL DEFAULT 'pendiente',
  activado_por TEXT,
  activado_en  TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_grupos_estado ON grupos(estado);

-- Registro de uso de comandos
CREATE TABLE IF NOT EXISTS uso_bot (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  id_usuario TEXT NOT NULL,
  comando    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_uso_usuario ON uso_bot(id_usuario);
