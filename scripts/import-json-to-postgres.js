'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');

const dataDirectory = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const storeNames = [
  'admins',
  'activity',
  'visitors',
  'stats',
  'announcements',
  'pending',
  'requests',
  'exams',
  'messages'
];

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL est obligatoire pour importer les données.');
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined
  });

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_state (
        store_key TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    let imported = 0;
    for (const storeName of storeNames) {
      const filePath = path.join(dataDirectory, storeName + '.json');
      let raw;
      try {
        raw = await fs.readFile(filePath, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') {
          console.log('Ignoré (fichier absent) : ' + filePath);
          continue;
        }
        throw error;
      }

      const payload = JSON.parse(raw);
      await pool.query(
        `INSERT INTO app_state (store_key, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (store_key) DO NOTHING`,
        [storeName, JSON.stringify(payload)]
      );
      imported += 1;
      console.log('Import vérifié : ' + storeName);
    }

    console.log(imported + ' fichier(s) JSON traité(s). Les lignes déjà présentes dans PostgreSQL ont été conservées.');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Échec de l’import PostgreSQL :', error.message);
  process.exitCode = 1;
});
