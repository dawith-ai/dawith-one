import { DatabaseSync } from 'node:sqlite'; import { SCHEMA } from './db.mjs';
export function openDb(path) {
  const db = new DatabaseSync(path); db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;' + SCHEMA);
  db.tx = fn => { if (db.isTransaction) return fn(); db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  db.step = fn => { if (!db.isTransaction) return db.tx(fn); db.exec('SAVEPOINT step'); try { const r = fn(); db.exec('RELEASE step'); return r; } catch (e) { db.exec('ROLLBACK TO step; RELEASE step'); throw e; } };
  // Preparing costs more than most of our reads, so statements are kept. Only iterate, which stays open, gets one of its own.
  const fresh = db.prepare.bind(db), kept = new Map(); db.prepare = q => { let s = kept.get(q); if (!s) { const p = fresh(q); s = { all: (...a) => p.all(...a), get: (...a) => p.get(...a), run: (...a) => p.run(...a), iterate: (...a) => fresh(q).iterate(...a) }; if (kept.size > 500) kept.clear(); kept.set(q, s); } return s; };
  return db;
}
