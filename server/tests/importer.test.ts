import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/client.js';
import { autoSeedIfAvailable, importContentPack } from '../src/db/importer.js';
import { recordFsrsReview } from '../src/engine/fsrs.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_PATH = path.resolve(__dirname, '../../pipeline/output/content-pack.json');

describe('ContentPack importer & idempotency', () => {
  it('imports real content-pack.json, builds FTS5 index, and preserves user progress on re-import', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cissp-import-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const seedDir = path.join(tmpDir, 'seed');
    fs.mkdirSync(seedDir, { recursive: true });
    fs.copyFileSync(PACK_PATH, path.join(seedDir, 'content-pack.json'));

    const db = openDatabase(dbPath);
    try {
      const rawPack = JSON.parse(fs.readFileSync(PACK_PATH, 'utf8'));
      const seedRes = autoSeedIfAvailable(db, seedDir);
      expect(seedRes).not.toBeNull();
      expect(seedRes!.skipped).toBe(false);
      expect(seedRes!.lessons).toBe(56);
      expect(seedRes!.flashcards).toBe(532);
      expect(seedRes!.questions).toBeGreaterThan(2600);
      expect(seedRes!.questions).toBe(rawPack.questions.length);

      // Second autoSeed should skip via matching SHA-256
      const cachedRes = autoSeedIfAvailable(db, seedDir);
      expect(cachedRes?.skipped).toBe(true);

      // Verify FTS5 full-text search across key CISSP concepts
      for (const term of ['Bell-LaPadula', 'IPsec', 'RTO']) {
        const hits = db
          .prepare('SELECT entity_type, title FROM content_fts WHERE content_fts MATCH ? LIMIT 5')
          .all(`"${term}"*`);
        expect(hits.length).toBeGreaterThan(0);
      }

      // Record lesson progress and FSRS flashcard state
      const lesson = db.prepare('SELECT id FROM lessons LIMIT 1').get() as { id: number };
      const card = db.prepare('SELECT id FROM flashcards LIMIT 1').get() as { id: number };

      db.prepare(
        `INSERT INTO lesson_progress (lesson_id, status, notes_markdown, bookmarked, completed_at, last_viewed_at)
         VALUES (?, 'mastered', 'My custom CISSP note', 1, ?, ?)`,
      ).run(lesson.id, new Date().toISOString(), new Date().toISOString());

      const reviewOutcome = recordFsrsReview(db, 'flashcard', card.id, 3, 2500);
      expect(reviewOutcome.reps).toBe(1);

      // Insert a synthetic retired flashcard + FSRS state to verify re-import pruning
      const retiredInsert = db
        .prepare(
          `INSERT INTO flashcards (slug, domain_id, subdomain_code, lesson_id, card_type, front, back, mnemonic_hint)
           VALUES ('fc-retired-stub', 1, '1.1', ?, 'concept', 'Retired stub?', 'Retired explanation body.', NULL)`,
        )
        .run(lesson.id);
      const retiredCardId = Number(retiredInsert.lastInsertRowid);
      const retiredReview = recordFsrsReview(db, 'flashcard', retiredCardId, 3, 1000);
      expect(retiredReview.reps).toBe(1);

      // Insert a synthetic retired question + FSRS state to verify re-import pruning
      const retiredQInsert = db
        .prepare(
          `INSERT INTO questions (slug, source, section, domain_id, subdomain_code, lesson_id, stem, options_json, correct_option, is_multi_select, explanation, difficulty_irt, mindset_tag)
           VALUES ('q-retired-stub', 'OPT_4ED', 'Chapter 1', 1, '1.1', ?, 'Retired Q?', '{"A":"1","B":"2","C":"3","D":"4"}', 'A', 0, 'Retired explanation.', 0.0, 'governance')`,
        )
        .run(lesson.id);
      const retiredQuestionId = Number(retiredQInsert.lastInsertRowid);
      const retiredQReview = recordFsrsReview(db, 'question', retiredQuestionId, 1, 1000);
      expect(retiredQReview.reps).toBe(1);

      // Force full re-import of modified content-pack (simulating content update)
      rawPack.version = '1.2.0-test';
      const reimportRes = importContentPack(db, rawPack);
      expect(reimportRes.version).toBe('1.2.0-test');

      // Retired stub card & retired unreferenced question (+ FSRS states) must be pruned
      expect(db.prepare('SELECT id FROM flashcards WHERE id = ?').get(retiredCardId)).toBeUndefined();
      expect(
        db
          .prepare("SELECT * FROM fsrs_states WHERE entity_type = 'flashcard' AND entity_id = ?")
          .get(retiredCardId),
      ).toBeUndefined();
      expect(db.prepare('SELECT id FROM questions WHERE id = ?').get(retiredQuestionId)).toBeUndefined();
      expect(
        db
          .prepare("SELECT * FROM fsrs_states WHERE entity_type = 'question' AND entity_id = ?")
          .get(retiredQuestionId),
      ).toBeUndefined();

      // Assert user progress & FSRS state survived intact with identical primary keys
      const lp = db
        .prepare('SELECT status, notes_markdown, bookmarked FROM lesson_progress WHERE lesson_id = ?')
        .get(lesson.id) as { status: string; notes_markdown: string; bookmarked: number };
      expect(lp.status).toBe('mastered');
      expect(lp.notes_markdown).toBe('My custom CISSP note');
      expect(lp.bookmarked).toBe(1);

      const fsrsRow = db
        .prepare("SELECT reps, state FROM fsrs_states WHERE entity_type = 'flashcard' AND entity_id = ?")
        .get(card.id) as { reps: number; state: number };
      expect(fsrsRow.reps).toBe(1);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
