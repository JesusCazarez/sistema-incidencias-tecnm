import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let db = null;
const cache = new Map();
let profundidad = 0;

export function initDb(archivo) {
  if (archivo !== ':memory:') fs.mkdirSync(path.dirname(archivo), { recursive: true });
  db = new DatabaseSync(archivo);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  cache.clear();
  migrar();
  return db;
}

export function cerrarDb() {
  if (db) db.close();
  db = null;
  cache.clear();
}

function migrar() {
  db.exec('CREATE TABLE IF NOT EXISTS _migraciones (nombre TEXT PRIMARY KEY, aplicada TEXT NOT NULL)');
  const dir = path.join(here, 'migrations');
  const hechas = new Set(db.prepare('SELECT nombre FROM _migraciones').all().map((r) => r.nombre));
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (hechas.has(f)) continue;
    db.exec('BEGIN');
    try {
      db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
      db.prepare('INSERT INTO _migraciones VALUES (?, ?)').run(f, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`Falló la migración ${f}: ${e.message}`);
    }
  }
}

const norm = (params) =>
  params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}

export const all = (sql, ...p) => stmt(sql).all(...norm(p));
export const get = (sql, ...p) => stmt(sql).get(...norm(p)) ?? null;
export const run = (sql, ...p) => stmt(sql).run(...norm(p));

// Transacción con soporte de anidamiento (la más externa hace el COMMIT).
export function tx(fn) {
  if (profundidad > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  profundidad++;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    profundidad--;
  }
}

// Contadores atómicos (folios, códigos de inventario).
export function siguiente(clave) {
  return tx(() => {
    run('INSERT INTO contadores (clave, valor) VALUES (?, 0) ON CONFLICT(clave) DO NOTHING', clave);
    run('UPDATE contadores SET valor = valor + 1 WHERE clave = ?', clave);
    return get('SELECT valor FROM contadores WHERE clave = ?', clave).valor;
  });
}

export function getConfig(clave, defecto = null) {
  const r = get('SELECT valor FROM config WHERE clave = ?', clave);
  return r ? r.valor : defecto;
}
export function setConfig(clave, valor) {
  run('INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', clave, String(valor));
}
