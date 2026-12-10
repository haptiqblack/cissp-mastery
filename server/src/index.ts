import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { bootstrapPasswordFromEnv } from './auth/session.js';
import { openDatabase, scheduleDailyBackup } from './db/client.js';
import { autoSeedIfAvailable } from './db/importer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(__dirname, '../../data');
const SEED_DIR = process.env.SEED_DIR ?? path.join(DATA_DIR, 'seed');
const DB_PATH = process.env.DB_PATH ?? path.join(DATA_DIR, 'app.db');
const PORT = Number(process.env.PORT ?? 3000);
const AUTH_ENABLED = (process.env.AUTH_ENABLED ?? 'true').toLowerCase() !== 'false';
const TRUST_PROXY = (process.env.TRUST_PROXY ?? 'false').toLowerCase() === 'true';

const defaultWebDist = path.resolve(__dirname, '../../web/dist');
const STATIC_DIR = process.env.STATIC_DIR ?? (fs.existsSync(defaultWebDist) ? defaultWebDist : undefined);

const db = openDatabase(DB_PATH);
bootstrapPasswordFromEnv(db);

// Check /data/seed first, then local pipeline/output in dev if present
const devSeedDir = path.resolve(__dirname, '../../pipeline/output');
const seedResult =
  autoSeedIfAvailable(db, SEED_DIR) ??
  (fs.existsSync(path.join(devSeedDir, 'content-pack.json')) ? autoSeedIfAvailable(db, devSeedDir) : null);

if (seedResult) {
  console.log(
    seedResult.skipped
      ? `[seed] Content pack up to date (${seedResult.lessons} lessons)`
      : `[seed] Imported v${seedResult.version}: ${seedResult.lessons} lessons, ${seedResult.flashcards} flashcards, ${seedResult.questions} questions`,
  );
} else {
  console.log('[seed] No content-pack.json found in seed directory yet; upload via Settings > Content Pack.');
}

const backupDir = path.join(DATA_DIR, 'backups');
scheduleDailyBackup(db, backupDir);

const app = createApp({
  db,
  dataDir: DATA_DIR,
  authEnabled: AUTH_ENABLED,
  trustProxy: TRUST_PROXY,
  staticDir: STATIC_DIR,
});

const server = serve(
  {
    fetch: app.fetch,
    port: PORT,
    hostname: '0.0.0.0',
  },
  (info) => {
    console.log(`[server] CISSP Mastery listening on http://0.0.0.0:${info.port} (auth=${AUTH_ENABLED})`);
  },
);

function shutdown() {
  console.log('[server] Shutting down cleanly...');
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
