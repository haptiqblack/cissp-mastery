import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/client.js';
import { importContentPack } from '../src/db/importer.js';
import {
  enqueueMissedQuestion,
  getDueFlashcards,
  getLessonFlashcardProgress,
  getPreviewIntervals,
  recordFsrsReview,
} from '../src/engine/fsrs.js';
import { getMasteryAnalytics } from '../src/engine/mastery.js';
import { getDailyMission } from '../src/engine/planner.js';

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

  it('tracks Reviewed lessons, filters lesson flashcards, and auto-promotes to Mastered at 80% retention', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cissp-mastery-'));
    const db = openDatabase(path.join(tmpDir, 'app.db'));
    try {
      const pack = JSON.parse(fs.readFileSync(PACK_PATH, 'utf8'));
      importContentPack(db, pack);
      const app = createApp({ db, dataDir: tmpDir, authEnabled: false });

      // Pick first Domain 1 lesson
      const firstLesson = db
        .prepare('SELECT id, slug, title, estimated_minutes FROM lessons ORDER BY domain_id ASC, order_index ASC LIMIT 1')
        .get() as { id: number; slug: string; title: string; estimated_minutes: number };

      // 1. Mark lesson as reviewed via API
      const patchRes = await app.request(`/api/lessons/${firstLesson.slug}/progress`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'reviewed' }),
      });
      expect(patchRes.status).toBe(200);
      const patchBody = (await patchRes.json()) as { status: string; autoPromoted: boolean };
      expect(patchBody.status).toBe('reviewed');
      expect(patchBody.autoPromoted).toBe(false);

      // 2. Dashboard advances nextLesson & counts reviewed lesson; masteryScore gets 50% lesson credit
      const mission = getDailyMission(db);
      expect(mission.nextLesson?.slug).not.toBe(firstLesson.slug);
      expect(mission.queueCounts.lessonsReviewedTotal).toBe(1);
      expect(mission.queueCounts.lessonsCompletedTotal).toBe(0);
      expect(mission.todayProgress.lessonsCompleted).toBe(1);

      const analyticsBefore = getMasteryAnalytics(db);
      expect(analyticsBefore.domains[0].lessonsReviewed).toBe(1);
      expect(analyticsBefore.domains[0].lessonsMastered).toBe(0);

      // 3. Filter due flashcards to that lesson only
      const lessonDeck = getDueFlashcards(db, { lessonSlug: firstLesson.slug, limit: 50, includeNew: true });
      expect(lessonDeck.items.length).toBeGreaterThan(0);
      expect(lessonDeck.items.every((c) => c.lessonSlug === firstLesson.slug)).toBe(true);

      // 4. Retain >= 80% of that lesson's flashcards (Easy -> Review state immediately) -> auto-promotes to mastered
      const needed = Math.ceil(lessonDeck.items.length * 0.8);
      const now = new Date();
      let promotedResult: { slug: string; title: string } | null = null;
      for (let i = 0; i < needed; i++) {
        const res = recordFsrsReview(db, 'flashcard', lessonDeck.items[i].id, 4, 2500, now);
        if (res.lessonPromoted) promotedResult = res.lessonPromoted;
      }
      expect(promotedResult?.slug).toBe(firstLesson.slug);

      const progressAfter = getLessonFlashcardProgress(db, firstLesson.id, now);
      expect(progressAfter.retained).toBe(needed);
      expect(progressAfter.pct).toBeGreaterThanOrEqual(80);

      const lpRow = db
        .prepare('SELECT status FROM lesson_progress WHERE lesson_id = ?')
        .get(firstLesson.id) as { status: string };
      expect(lpRow.status).toBe('mastered');

      // Re-verifying no double counting of lessons_completed
      const missionAfter = getDailyMission(db);
      expect(missionAfter.todayProgress.lessonsCompleted).toBe(1);
      expect(missionAfter.queueCounts.lessonsCompletedTotal).toBe(1);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
