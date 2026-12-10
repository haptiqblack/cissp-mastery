import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/client.js';
import { importContentPack } from '../src/db/importer.js';
import {
  enqueueMissedQuestion,
  getDueFlashcards,
  getPreviewIntervals,
  recordFsrsReview,
} from '../src/engine/fsrs.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_PATH = path.resolve(__dirname, '../../pipeline/output/content-pack.json');

describe('FSRS-5 spaced repetition engine', () => {
  it('schedules intervals across Again/Hard/Good/Easy and enqueues missed questions', () => {
    const db = openDatabase(':memory:');
    try {
      const pack = JSON.parse(fs.readFileSync(PACK_PATH, 'utf8'));
      importContentPack(db, pack);

      const dueBefore = getDueFlashcards(db, { domainId: 1, limit: 10, includeNew: true });
      expect(dueBefore.items.length).toBe(10);
      expect(dueBefore.dueTotal).toBe(0);
      expect(dueBefore.newTotal).toBeGreaterThan(40);

      const cardA = dueBefore.items[0].id;
      const cardB = dueBefore.items[1].id;
      const now = new Date('2026-12-09T12:00:00Z');

      const previews = getPreviewIntervals(db, 'flashcard', cardA, now);
      expect(previews['1']).toBeTruthy();
      expect(previews['3']).toBeTruthy();
      expect(previews['4']).toBeTruthy();

      const goodOut = recordFsrsReview(db, 'flashcard', cardA, 3, 4000, now);
      expect(goodOut.reps).toBe(1);

      const againOut = recordFsrsReview(db, 'flashcard', cardB, 1, 5000, now);
      expect(againOut.reps).toBe(1);
      // 'Again' due date must be sooner than 'Good' due date
      expect(Date.parse(againOut.nextDue)).toBeLessThan(Date.parse(goodOut.nextDue));

      // After both cards are scheduled in the future, advancing clock by 20 minutes makes 'Again' card due
      const twentyMinsLater = new Date(now.getTime() + 20 * 60_000);
      const dueAfter = getDueFlashcards(db, { domainId: 1, limit: 10, includeNew: false, now: twentyMinsLater });
      expect(dueAfter.items.some((i) => i.id === cardB)).toBe(true);

      // Missed question remediation queue
      const qRow = db.prepare('SELECT id FROM questions LIMIT 1').get() as { id: number };
      enqueueMissedQuestion(db, qRow.id, now);
      const remRow = db
        .prepare("SELECT entity_id, lapses FROM fsrs_states WHERE entity_type = 'question' AND entity_id = ?")
        .get(qRow.id) as { entity_id: number; lapses: number };
      expect(remRow.entity_id).toBe(qRow.id);
      expect(remRow.lapses).toBe(1);
    } finally {
      db.close();
    }
  });
});
