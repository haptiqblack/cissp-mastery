import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { ContentPackSchema, type ContentPack } from '@cissp/shared';
import { sha256Hex } from './crypto.js';

export interface ImportSummary {
  version: string;
  domains: number;
  subdomains: number;
  lessons: number;
  flashcards: number;
  questions: number;
  skipped: boolean;
}

export function importContentPack(
  db: DatabaseSync,
  rawPack: unknown,
  packHash?: string,
): ImportSummary {
  const pack: ContentPack = ContentPackSchema.parse(rawPack);
  const computedHash = packHash ?? sha256Hex(JSON.stringify(pack));

  const upsertDomain = db.prepare(`
    INSERT INTO domains (id, code, name, weight_pct, description)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      code = excluded.code,
      name = excluded.name,
      weight_pct = excluded.weight_pct,
      description = excluded.description
  `);

  const upsertSubdomain = db.prepare(`
    INSERT INTO subdomains (domain_id, code, name)
    VALUES (?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET
      domain_id = excluded.domain_id,
      name = excluded.name
  `);

  const upsertLesson = db.prepare(`
    INSERT INTO lessons (
      slug, domain_id, subdomain_code, order_index, title, summary,
      body_markdown, manager_mindset, exam_traps_json, key_takeaways_json,
      estimated_minutes, source_chapters_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      domain_id = excluded.domain_id,
      subdomain_code = excluded.subdomain_code,
      order_index = excluded.order_index,
      title = excluded.title,
      summary = excluded.summary,
      body_markdown = excluded.body_markdown,
      manager_mindset = excluded.manager_mindset,
      exam_traps_json = excluded.exam_traps_json,
      key_takeaways_json = excluded.key_takeaways_json,
      estimated_minutes = excluded.estimated_minutes,
      source_chapters_json = excluded.source_chapters_json
  `);

  const getLessonIdBySlug = db.prepare('SELECT id FROM lessons WHERE slug = ?');

  const upsertFlashcard = db.prepare(`
    INSERT INTO flashcards (slug, domain_id, subdomain_code, lesson_id, card_type, front, back, mnemonic_hint)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      domain_id = excluded.domain_id,
      subdomain_code = excluded.subdomain_code,
      lesson_id = excluded.lesson_id,
      card_type = excluded.card_type,
      front = excluded.front,
      back = excluded.back,
      mnemonic_hint = excluded.mnemonic_hint
  `);

  const upsertQuestion = db.prepare(`
    INSERT INTO questions (
      slug, source, section, domain_id, subdomain_code, lesson_id,
      stem, options_json, correct_option, is_multi_select, explanation,
      difficulty_irt, mindset_tag
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      source = excluded.source,
      section = excluded.section,
      domain_id = excluded.domain_id,
      subdomain_code = excluded.subdomain_code,
      lesson_id = excluded.lesson_id,
      stem = excluded.stem,
      options_json = excluded.options_json,
      correct_option = excluded.correct_option,
      is_multi_select = excluded.is_multi_select,
      explanation = excluded.explanation,
      difficulty_irt = excluded.difficulty_irt,
      mindset_tag = excluded.mindset_tag
  `);

  const insertFts = db.prepare(`
    INSERT INTO content_fts (entity_type, entity_id, domain_id, slug, title, body)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const setMeta = db.prepare(`
    INSERT INTO content_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);

  let subdomainCount = 0;

  db.exec('BEGIN');
  try {
    for (const d of pack.domains) {
      upsertDomain.run(d.id, d.code, d.name, d.weight_pct, d.description);
      for (const sd of d.subdomains) {
        upsertSubdomain.run(d.id, sd.code, sd.name);
        subdomainCount += 1;
      }
    }

    const lessonIdMap = new Map<string, number>();
    for (const les of pack.lessons) {
      upsertLesson.run(
        les.slug,
        les.domain_id,
        les.subdomain_code,
        les.order_index,
        les.title,
        les.summary,
        les.body_markdown,
        les.manager_mindset,
        JSON.stringify(les.exam_traps),
        JSON.stringify(les.key_takeaways),
        les.estimated_minutes,
        JSON.stringify(les.source_chapters),
      );
      const row = getLessonIdBySlug.get(les.slug) as { id: number } | undefined;
      if (!row) throw new Error(`Failed to resolve lesson id for ${les.slug}`);
      lessonIdMap.set(les.slug, row.id);
    }

    for (const fc of pack.flashcards) {
      const lessonId = lessonIdMap.get(fc.lesson_slug);
      if (!lessonId) {
        throw new Error(`Flashcard ${fc.slug} references unknown lesson ${fc.lesson_slug}`);
      }
      upsertFlashcard.run(
        fc.slug,
        fc.domain_id,
        fc.subdomain_code,
        lessonId,
        fc.card_type,
        fc.front,
        fc.back,
        fc.mnemonic_hint,
      );
    }

    // Prune retired/removed flashcards (and their FSRS states) while preserving FSRS states for surviving cards
    const incomingCardSlugs = new Set(pack.flashcards.map((fc) => fc.slug));
    const existingCards = db.prepare('SELECT id, slug FROM flashcards').all() as Array<{
      id: number;
      slug: string;
    }>;
    const deleteCardFsrs = db.prepare(
      "DELETE FROM fsrs_states WHERE entity_type = 'flashcard' AND entity_id = ?",
    );
    const deleteCard = db.prepare('DELETE FROM flashcards WHERE id = ?');
    for (const row of existingCards) {
      if (!incomingCardSlugs.has(row.slug)) {
        deleteCardFsrs.run(row.id);
        deleteCard.run(row.id);
      }
    }

    for (const q of pack.questions) {
      const lessonId = lessonIdMap.get(q.lesson_slug);
      if (!lessonId) {
        throw new Error(`Question ${q.slug} references unknown lesson ${q.lesson_slug}`);
      }
      upsertQuestion.run(
        q.slug,
        q.source,
        q.section,
        q.domain_id,
        q.subdomain_code,
        lessonId,
        q.stem,
        JSON.stringify(q.options),
        q.correct_option,
        q.is_multi_select ? 1 : 0,
        q.explanation,
        q.difficulty_irt,
        q.mindset_tag,
      );
    }

    // Prune retired/removed questions (only when not referenced by historical exam_answers)
    const incomingQuestionSlugs = new Set(pack.questions.map((q) => q.slug));
    const existingQuestions = db.prepare('SELECT id, slug FROM questions').all() as Array<{
      id: number;
      slug: string;
    }>;
    const isQuestionReferenced = db.prepare(
      'SELECT 1 FROM exam_answers WHERE question_id = ? LIMIT 1',
    );
    const deleteQuestionFsrs = db.prepare(
      "DELETE FROM fsrs_states WHERE entity_type = 'question' AND entity_id = ?",
    );
    const deleteQuestion = db.prepare('DELETE FROM questions WHERE id = ?');
    for (const row of existingQuestions) {
      if (!incomingQuestionSlugs.has(row.slug) && !isQuestionReferenced.get(row.id)) {
        deleteQuestionFsrs.run(row.id);
        deleteQuestion.run(row.id);
      }
    }

    // Rebuild FTS5 index cleanly from authoritative tables
    db.exec('DELETE FROM content_fts');

    const allLessons = db
      .prepare('SELECT id, domain_id, slug, title, summary, body_markdown, manager_mindset FROM lessons')
      .all() as Array<{
      id: number;
      domain_id: number;
      slug: string;
      title: string;
      summary: string;
      body_markdown: string;
      manager_mindset: string;
    }>;
    for (const l of allLessons) {
      insertFts.run(
        'lesson',
        l.id,
        l.domain_id,
        l.slug,
        l.title,
        `${l.summary}\n${l.body_markdown}\n${l.manager_mindset}`,
      );
    }

    const allCards = db
      .prepare('SELECT id, domain_id, slug, front, back, mnemonic_hint FROM flashcards')
      .all() as Array<{
      id: number;
      domain_id: number;
      slug: string;
      front: string;
      back: string;
      mnemonic_hint: string | null;
    }>;
    for (const c of allCards) {
      insertFts.run('flashcard', c.id, c.domain_id, c.slug, c.front, `${c.back}\n${c.mnemonic_hint ?? ''}`);
    }

    const allQuestions = db
      .prepare('SELECT id, domain_id, slug, stem, explanation FROM questions')
      .all() as Array<{
      id: number;
      domain_id: number;
      slug: string;
      stem: string;
      explanation: string;
    }>;
    for (const q of allQuestions) {
      insertFts.run('question', q.id, q.domain_id, q.slug, q.stem.slice(0, 140), `${q.stem}\n${q.explanation}`);
    }

    setMeta.run('pack_version', pack.version);
    setMeta.run('pack_sha256', computedHash);
    setMeta.run('imported_at', new Date().toISOString());

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    version: pack.version,
    domains: pack.domains.length,
    subdomains: subdomainCount,
    lessons: pack.lessons.length,
    flashcards: pack.flashcards.length,
    questions: pack.questions.length,
    skipped: false,
  };
}

export function autoSeedIfAvailable(db: DatabaseSync, seedDir: string): ImportSummary | null {
  const seedFile = path.join(seedDir, 'content-pack.json');
  if (!fs.existsSync(seedFile)) return null;

  const rawBytes = fs.readFileSync(seedFile);
  const fileHash = sha256Hex(rawBytes);

  const metaRow = db.prepare("SELECT value FROM content_meta WHERE key = 'pack_sha256'").get() as
    | { value: string }
    | undefined;
  const lessonCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM lessons').get() as { cnt: number };

  if (metaRow?.value === fileHash && lessonCountRow.cnt > 0) {
    return {
      version: 'cached',
      domains: 8,
      subdomains: 0,
      lessons: lessonCountRow.cnt,
      flashcards: 0,
      questions: 0,
      skipped: true,
    };
  }

  const parsed = JSON.parse(rawBytes.toString('utf8')) as unknown;
  return importContentPack(db, parsed, fileHash);
}
