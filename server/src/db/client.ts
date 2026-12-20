import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS domains (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  weight_pct REAL NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subdomains (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  domain_id INTEGER NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  domain_id INTEGER NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  subdomain_code TEXT NOT NULL,
  order_index INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  body_markdown TEXT NOT NULL,
  manager_mindset TEXT NOT NULL,
  exam_traps_json TEXT NOT NULL,
  key_takeaways_json TEXT NOT NULL,
  estimated_minutes INTEGER NOT NULL,
  source_chapters_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flashcards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  domain_id INTEGER NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  subdomain_code TEXT NOT NULL,
  lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  card_type TEXT NOT NULL,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  mnemonic_hint TEXT
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL,
  section TEXT NOT NULL,
  domain_id INTEGER NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  subdomain_code TEXT NOT NULL,
  lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  stem TEXT NOT NULL,
  options_json TEXT NOT NULL,
  correct_option TEXT NOT NULL,
  is_multi_select INTEGER NOT NULL DEFAULT 0,
  explanation TEXT NOT NULL,
  difficulty_irt REAL NOT NULL DEFAULT 0.0,
  mindset_tag TEXT NOT NULL DEFAULT 'technical'
);

CREATE INDEX IF NOT EXISTS idx_lessons_domain ON lessons(domain_id, order_index);
CREATE INDEX IF NOT EXISTS idx_flashcards_domain ON flashcards(domain_id, lesson_id);
CREATE INDEX IF NOT EXISTS idx_questions_domain_irt ON questions(domain_id, difficulty_irt);
CREATE INDEX IF NOT EXISTS idx_questions_subdomain ON questions(subdomain_code);

CREATE VIRTUAL TABLE IF NOT EXISTS content_fts USING fts5(
  entity_type,
  entity_id UNINDEXED,
  domain_id UNINDEXED,
  slug UNINDEXED,
  title,
  body
);

CREATE TABLE IF NOT EXISTS content_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  target_exam_date TEXT,
  daily_minutes_goal INTEGER NOT NULL DEFAULT 45,
  daily_cards_goal INTEGER NOT NULL DEFAULT 25,
  weekly_exam_day INTEGER NOT NULL DEFAULT 0,
  fsrs_retention REAL NOT NULL DEFAULT 0.90,
  password_hash TEXT,
  gemini_api_key_enc TEXT,
  tutor_model TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lesson_progress (
  lesson_id INTEGER PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'not_started',
  notes_markdown TEXT NOT NULL DEFAULT '',
  bookmarked INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  last_viewed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fsrs_states (
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  state INTEGER NOT NULL DEFAULT 0,
  due TEXT NOT NULL,
  stability REAL NOT NULL DEFAULT 0,
  difficulty REAL NOT NULL DEFAULT 0,
  elapsed_days INTEGER NOT NULL DEFAULT 0,
  scheduled_days INTEGER NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  learning_steps INTEGER NOT NULL DEFAULT 0,
  last_review TEXT,
  PRIMARY KEY (entity_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_fsrs_due ON fsrs_states(entity_type, due);

CREATE TABLE IF NOT EXISTS review_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  response_ms INTEGER NOT NULL DEFAULT 0,
  reviewed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_review_logs_date ON review_logs(reviewed_at);

CREATE TABLE IF NOT EXISTS exam_sessions (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  domain_filter INTEGER,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  time_limit_sec INTEGER NOT NULL,
  theta_estimate REAL NOT NULL DEFAULT 0.0,
  theta_se REAL NOT NULL DEFAULT 1.0,
  scaled_score INTEGER,
  passed INTEGER,
  question_count INTEGER NOT NULL DEFAULT 0,
  target_count INTEGER NOT NULL DEFAULT 0,
  question_ids_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS exam_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  order_num INTEGER NOT NULL,
  selected_option TEXT NOT NULL,
  is_correct INTEGER NOT NULL,
  flagged INTEGER NOT NULL DEFAULT 0,
  eliminated_json TEXT NOT NULL DEFAULT '[]',
  time_spent_sec INTEGER NOT NULL DEFAULT 0,
  theta_after REAL NOT NULL DEFAULT 0.0,
  answered_at TEXT NOT NULL,
  UNIQUE(session_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_exam_answers_session ON exam_answers(session_id, order_num);

CREATE TABLE IF NOT EXISTS daily_activity (
  date TEXT PRIMARY KEY,
  minutes_studied INTEGER NOT NULL DEFAULT 0,
  lessons_completed INTEGER NOT NULL DEFAULT 0,
  cards_reviewed INTEGER NOT NULL DEFAULT 0,
  questions_answered INTEGER NOT NULL DEFAULT 0,
  questions_correct INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS feedback_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  title TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  route TEXT NOT NULL DEFAULT '',
  entity_type TEXT,
  entity_slug TEXT,
  entity_label TEXT,
  diagnostics_json TEXT NOT NULL DEFAULT '{}',
  attachment_filename TEXT,
  attachment_mime TEXT,
  attachment_size INTEGER,
  github_issue_number INTEGER,
  github_issue_url TEXT,
  resolution_note TEXT,
  resolved_commit TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_feedback_status_created ON feedback_items(status, created_at DESC);

CREATE TABLE IF NOT EXISTS feedback_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  agent_token_hash TEXT,
  agent_token_hint TEXT,
  github_token_enc TEXT,
  github_repo TEXT,
  github_sync_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
`;

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA_SQL);

  // Idempotent column migrations for existing databases
  const profileCols = db.prepare('PRAGMA table_info(study_profile)').all() as Array<{ name: string }>;
  if (!profileCols.some((c) => c.name === 'daily_cards_goal')) {
    db.exec('ALTER TABLE study_profile ADD COLUMN daily_cards_goal INTEGER NOT NULL DEFAULT 25;');
  }
  if (!profileCols.some((c) => c.name === 'tutor_model')) {
    db.exec('ALTER TABLE study_profile ADD COLUMN tutor_model TEXT;');
  }

  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO study_profile (id, daily_minutes_goal, daily_cards_goal, weekly_exam_day, fsrs_retention, updated_at)
     VALUES (1, 45, 25, 0, 0.90, ?)`
  ).run(nowIso);

  db.prepare(
    `INSERT OR IGNORE INTO feedback_config (id, github_sync_enabled, updated_at)
     VALUES (1, 0, ?)`
  ).run(nowIso);

  return db;
}

export interface BackupResult {
  filename: string;
  path: string;
  sizeBytes: number;
}

export function createBackup(db: DatabaseSync, backupDir: string, retentionCount = 14): BackupResult {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `app-${stamp}.db`;
  const targetPath = path.join(backupDir, filename);
  const escaped = targetPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);

  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('app-') && f.endsWith('.db'))
    .sort()
    .reverse();

  for (const stale of files.slice(retentionCount)) {
    try {
      fs.unlinkSync(path.join(backupDir, stale));
    } catch {
      // Ignore cleanup errors on locked files
    }
  }

  const stat = fs.statSync(targetPath);
  return { filename, path: targetPath, sizeBytes: stat.size };
}

export function getLatestBackupPath(backupDir: string): string | null {
  if (!fs.existsSync(backupDir)) return null;
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('app-') && f.endsWith('.db'))
    .sort()
    .reverse();
  return files.length > 0 ? path.join(backupDir, files[0]) : null;
}

export function scheduleDailyBackup(db: DatabaseSync, backupDir: string): NodeJS.Timeout {
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  const timer = setInterval(() => {
    try {
      createBackup(db, backupDir);
    } catch (err) {
      console.error('[backup] Scheduled backup failed:', err);
    }
  }, TWENTY_FOUR_HOURS_MS);
  timer.unref();
  return timer;
}
