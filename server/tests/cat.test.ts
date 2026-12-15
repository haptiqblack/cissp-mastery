import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CISSP_DOMAINS } from '@cissp/shared';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/client.js';
import { importContentPack } from '../src/db/importer.js';
import { startExamSession, submitExamAnswer } from '../src/engine/cat.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACK_PATH = path.resolve(__dirname, '../../pipeline/output/content-pack.json');

describe('CISSP CAT IRT engine', () => {
  it('passes strong candidates early between Q100-130, fails weak candidates, enforces domain weights & blocks backward navigation', () => {
    const db = openDatabase(':memory:');
    try {
      const pack = JSON.parse(fs.readFileSync(PACK_PATH, 'utf8'));
      importContentPack(db, pack);

      const qLookup = db.prepare('SELECT correct_option, domain_id FROM questions WHERE id = ?');

      // 1. Strong candidate simulation (answers every adaptive item correctly)
      const strong = startExamSession(db, { mode: 'cat' });
      let current = strong.currentQuestion!;
      let answered = 0;
      let firstQuestionId = current.id;
      let firstCorrectOpt = (qLookup.get(firstQuestionId) as { correct_option: string }).correct_option;
      let finalResult: ReturnType<typeof submitExamAnswer> | null = null;
      const domainCounts = new Map<number, number>();

      while (current && answered < 150) {
        const meta = qLookup.get(current.id) as { correct_option: string; domain_id: number };
        domainCounts.set(meta.domain_id, (domainCounts.get(meta.domain_id) ?? 0) + 1);
        const res = submitExamAnswer(db, strong.sessionId, {
          questionId: current.id,
          selectedOption: meta.correct_option,
          timeSpentSec: 45,
        });
        expect('ok' in res && res.ok).toBe(true);
        if (!('ok' in res)) break;
        answered = res.answeredCount;
        finalResult = res;

        // While exam is active, verify forward-only enforcement on question #1
        if (answered === 5) {
          const revisit = submitExamAnswer(db, strong.sessionId, {
            questionId: firstQuestionId,
            selectedOption: firstCorrectOpt,
          });
          expect('error' in revisit && revisit.status === 409).toBe(true);
        }

        if (res.sessionStatus === 'completed') break;
        current = res.nextQuestion!;
      }

      expect(finalResult && 'ok' in finalResult).toBe(true);
      if (finalResult && 'ok' in finalResult) {
        expect(finalResult.sessionStatus).toBe('completed');
        expect(finalResult.answeredCount).toBeGreaterThanOrEqual(100);
        expect(finalResult.answeredCount).toBeLessThanOrEqual(130);
        expect(finalResult.passed).toBe(true);
        expect(finalResult.scaledScore!).toBeGreaterThanOrEqual(700);
      }

      // Check ISC2 2024 domain weight adherence within ±4%
      for (const d of CISSP_DOMAINS) {
        const actualPct = ((domainCounts.get(d.id) ?? 0) / answered) * 100;
        expect(Math.abs(actualPct - d.weightPct)).toBeLessThanOrEqual(4.0);
      }

      // 2. Weak candidate simulation (answers every adaptive item wrong)
      const weak = startExamSession(db, { mode: 'cat' });
      let weakQ = weak.currentQuestion!;
      let weakAnswered = 0;
      let weakFinal: ReturnType<typeof submitExamAnswer> | null = null;

      while (weakQ && weakAnswered < 150) {
        const meta = qLookup.get(weakQ.id) as { correct_option: string };
        const wrongChoice = ['A', 'B', 'C', 'D'].find((l) => !meta.correct_option.includes(l)) ?? 'A';
        const res = submitExamAnswer(db, weak.sessionId, {
          questionId: weakQ.id,
          selectedOption: wrongChoice,
          timeSpentSec: 30,
        });
        if (!('ok' in res)) break;
        weakAnswered = res.answeredCount;
        weakFinal = res;
        if (res.sessionStatus === 'completed') break;
        weakQ = res.nextQuestion!;
      }

      expect(weakFinal && 'ok' in weakFinal).toBe(true);
      if (weakFinal && 'ok' in weakFinal) {
        expect(weakFinal.sessionStatus).toBe('completed');
        expect(weakFinal.answeredCount).toBeGreaterThanOrEqual(100);
        expect(weakFinal.passed).toBe(false);
        expect(weakFinal.scaledScore!).toBeLessThan(700);
      }

      // 3. Verify extended A-J multi-select question (osg-ch12-q008) grades cleanly in any selection order
      const q008 = db
        .prepare("SELECT id, options_json, correct_option FROM questions WHERE slug = 'osg-ch12-q008'")
        .get() as { id: number; options_json: string; correct_option: string } | undefined;
      expect(q008).toBeDefined();
      expect(q008!.correct_option).toBe('A,C,D,F,G,H,J');
      const practice = startExamSession(db, { mode: 'quick', questionCount: 5 });
      const gradeRes = submitExamAnswer(db, practice.sessionId, {
        questionId: q008!.id,
        selectedOption: 'J,H,G,F,D,C,A',
        timeSpentSec: 20,
      });
      expect('ok' in gradeRes && gradeRes.ok && gradeRes.isCorrect).toBe(true);
    } finally {
      db.close();
    }
  });
});
