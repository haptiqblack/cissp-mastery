import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/client.js';
import { importContentPack } from '../src/db/importer.js';
import { getDailyMission } from '../src/engine/planner.js';
import { getLocalDateStr, getLocalWeekday, shiftDateStr } from '../src/lib/date.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_PATH = path.resolve(__dirname, '../../pipeline/output/content-pack.json');

describe('Timezone-aware local date helpers and daily rollover', () => {
  it('computes local date, weekday, and calendar shifts in America/Denver', () => {
    // 2026-12-12T02:15:00Z = Dec 11 at 7:15 PM MST (Friday)
    const dec11NightMst = new Date('2026-12-12T02:15:00Z');
    expect(getLocalDateStr(dec11NightMst, 'America/Denver')).toBe('2026-12-11');
    expect(getLocalWeekday(dec11NightMst, 'America/Denver')).toBe(5);

    // 2026-12-12T17:38:00Z = Dec 12 at 10:38 AM MST (Saturday)
    const dec12MorningMst = new Date('2026-12-12T17:38:00Z');
    expect(getLocalDateStr(dec12MorningMst, 'America/Denver')).toBe('2026-12-12');
    expect(getLocalWeekday(dec12MorningMst, 'America/Denver')).toBe(6);

    expect(shiftDateStr('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDateStr('2026-12-12', -1)).toBe('2026-12-11');
  });

  it('resets getDailyMission progress cleanly at midnight local TZ', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cissp-tz-'));
    const db = openDatabase(path.join(tmpDir, 'app.db'));
    const prevTz = process.env.TZ;
    process.env.TZ = 'America/Denver';

    try {
      const pack = JSON.parse(fs.readFileSync(PACK_PATH, 'utf8'));
      importContentPack(db, pack);

      db.prepare(
        `INSERT INTO daily_activity (date, minutes_studied, lessons_completed, cards_reviewed, questions_answered, questions_correct)
         VALUES ('2026-12-11', 35, 1, 25, 15, 12)`,
      ).run();

      // Dec 11 at 7:15 PM MST -> still 2026-12-11
      const beforeMidnight = getDailyMission(db, new Date('2026-12-12T02:15:00Z'));
      expect(beforeMidnight.today).toBe('2026-12-11');
      expect(beforeMidnight.todayProgress.cardsReviewed).toBe(25);
      expect(beforeMidnight.todayProgress.lessonsCompleted).toBe(1);
      expect(beforeMidnight.todayProgress.questionsAnswered).toBe(15);
      expect(beforeMidnight.streakDays).toBe(1);

      // Dec 12 at 10:38 AM MST -> rolled over cleanly to 2026-12-12 while keeping yesterday's streak alive
      const afterMidnight = getDailyMission(db, new Date('2026-12-12T17:38:00Z'));
      expect(afterMidnight.today).toBe('2026-12-12');
      expect(afterMidnight.todayProgress.cardsReviewed).toBe(0);
      expect(afterMidnight.todayProgress.lessonsCompleted).toBe(0);
      expect(afterMidnight.todayProgress.questionsAnswered).toBe(0);
      expect(afterMidnight.streakDays).toBe(1);
    } finally {
      if (prevTz === undefined) delete process.env.TZ;
      else process.env.TZ = prevTz;
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
