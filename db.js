import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Open a database, enable FK enforcement and apply the schema. */
export function openDb(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec(readFileSync(path.join(here, 'schema.sql'), 'utf8'));
  return db;
}

/**
 * Run fn inside one atomic transaction. BEGIN IMMEDIATE takes the write lock up
 * front, so concurrent writers are serialised instead of interleaving
 * read-modify-write cycles (the classic cause of lost cart updates).
 * On MySQL the equivalent is START TRANSACTION + SELECT ... FOR UPDATE.
 */
export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
