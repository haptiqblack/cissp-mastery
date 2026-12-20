import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_TUTOR_MODEL, isValidTutorModel, type TutorModelId } from '@cissp/shared';
import { GoogleGenAI } from '@google/genai';
import { decryptSecret, encryptSecret } from '../db/crypto.js';

const CISSP_TUTOR_SYSTEM_PROMPT = `You are an expert CISSP mentor helping a candidate master the ISC2 CISSP 2024 Exam Outline and pass the Computerized Adaptive Test (CAT).
Always coach with the "Think Like a Manager / Risk Advisor" lens:
1. Prioritize human life & safety, legal/regulatory compliance, governance/policy, and risk management over purely reactive technical tweaks.
2. Explain *why* the correct concept/answer wins AND *why* tempting distractors fail.
3. Keep answers structured, concise, accurate, and directly grounded in the provided study context.`;

export interface TutorStatus {
  enabled: boolean;
  source: 'env' | 'settings' | 'none';
  keyHint: string | null;
  model: string;
  modelSource: 'env' | 'settings' | 'default';
}

function maskKey(key: string): string {
  if (key.length <= 8) return '****';
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

export function resolveGeminiApiKey(
  db: DatabaseSync,
  appSecret: Buffer,
): { apiKey: string | null; source: 'env' | 'settings' | 'none' } {
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey) {
    return { apiKey: envKey, source: 'env' };
  }
  const row = db
    .prepare('SELECT gemini_api_key_enc FROM study_profile WHERE id = 1')
    .get() as { gemini_api_key_enc: string | null } | undefined;
  if (row?.gemini_api_key_enc) {
    const decrypted = decryptSecret(row.gemini_api_key_enc, appSecret);
    if (decrypted) {
      return { apiKey: decrypted, source: 'settings' };
    }
  }
  return { apiKey: null, source: 'none' };
}

export function resolveTutorModel(
  db: DatabaseSync,
): { model: string; modelSource: 'env' | 'settings' | 'default' } {
  const envModel = process.env.GEMINI_MODEL?.trim();
  if (envModel) {
    return { model: envModel, modelSource: 'env' };
  }
  const row = db
    .prepare('SELECT tutor_model FROM study_profile WHERE id = 1')
    .get() as { tutor_model: string | null } | undefined;
  if (row?.tutor_model && isValidTutorModel(row.tutor_model)) {
    return { model: row.tutor_model, modelSource: 'settings' };
  }
  return { model: DEFAULT_TUTOR_MODEL, modelSource: 'default' };
}

export function getTutorStatus(db: DatabaseSync, appSecret: Buffer): TutorStatus {
  const resolved = resolveGeminiApiKey(db, appSecret);
  const resolvedModel = resolveTutorModel(db);
  return {
    enabled: resolved.apiKey !== null,
    source: resolved.source,
    keyHint: resolved.apiKey ? maskKey(resolved.apiKey) : null,
    model: resolvedModel.model,
    modelSource: resolvedModel.modelSource,
  };
}

export function saveSettingsTutorModel(db: DatabaseSync, model: TutorModelId): void {
  db.prepare('UPDATE study_profile SET tutor_model = ?, updated_at = ? WHERE id = 1').run(
    model,
    new Date().toISOString(),
  );
}

export function saveSettingsTutorKey(db: DatabaseSync, appSecret: Buffer, apiKey: string): void {
  const encrypted = encryptSecret(apiKey.trim(), appSecret);
  db.prepare('UPDATE study_profile SET gemini_api_key_enc = ?, updated_at = ? WHERE id = 1').run(
    encrypted,
    new Date().toISOString(),
  );
}

export function clearSettingsTutorKey(db: DatabaseSync): void {
  db.prepare('UPDATE study_profile SET gemini_api_key_enc = NULL, updated_at = ? WHERE id = 1').run(
    new Date().toISOString(),
  );
}

function loadContextText(
  db: DatabaseSync,
  contextType: 'lesson' | 'flashcard' | 'question' | 'general',
  contextId?: number | string,
): string {
  if (contextType === 'lesson' && contextId !== undefined) {
    const row =
      typeof contextId === 'number'
        ? (db
            .prepare(
              'SELECT title, domain_id, subdomain_code, summary, manager_mindset, body_markdown FROM lessons WHERE id = ?',
            )
            .get(contextId) as Record<string, unknown> | undefined)
        : (db
            .prepare(
              'SELECT title, domain_id, subdomain_code, summary, manager_mindset, body_markdown FROM lessons WHERE slug = ?',
            )
            .get(String(contextId)) as Record<string, unknown> | undefined);
    if (row) {
      return `Lesson (Domain ${row.domain_id}, ${row.subdomain_code}): ${row.title}\nSummary: ${row.summary}\nManager Mindset: ${row.manager_mindset}\nContent:\n${String(row.body_markdown).slice(0, 3000)}`;
    }
  }

  if (contextType === 'flashcard' && contextId !== undefined) {
    const row = db
      .prepare('SELECT domain_id, subdomain_code, front, back, mnemonic_hint FROM flashcards WHERE id = ?')
      .get(Number(contextId)) as Record<string, unknown> | undefined;
    if (row) {
      return `Flashcard (Domain ${row.domain_id}, ${row.subdomain_code}):\nFront: ${row.front}\nBack: ${row.back}\nMnemonic: ${row.mnemonic_hint ?? 'None'}`;
    }
  }

  if (contextType === 'question' && contextId !== undefined) {
    const row = db
      .prepare(
        'SELECT domain_id, subdomain_code, stem, options_json, correct_option, explanation FROM questions WHERE id = ?',
      )
      .get(Number(contextId)) as Record<string, unknown> | undefined;
    if (row) {
      return `Practice Question (Domain ${row.domain_id}, ${row.subdomain_code}):\nStem: ${row.stem}\nOptions: ${row.options_json}\nCorrect Option: ${row.correct_option}\nOfficial Explanation: ${row.explanation}`;
    }
  }

  return 'General CISSP 2024 Exam Study Context (Domains 1–8).';
}

export async function askGeminiTutor(
  db: DatabaseSync,
  appSecret: Buffer,
  params: {
    contextType: 'lesson' | 'flashcard' | 'question' | 'general';
    contextId?: number | string;
    question: string;
    previousInteractionId?: string;
  },
): Promise<{ interactionId: string; reply: string; model: string }> {
  const { apiKey } = resolveGeminiApiKey(db, appSecret);
  if (!apiKey) {
    throw new Error('TUTOR_DISABLED');
  }
  const { model } = resolveTutorModel(db);

  const contextBlock = loadContextText(db, params.contextType, params.contextId);
  const input = params.previousInteractionId
    ? params.question
    : `[Study Context]\n${contextBlock}\n\n[Student Question]\n${params.question}`;

  const client = new GoogleGenAI({ apiKey, httpOptions: { timeout: 45_000 } });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  let interaction;
  try {
    interaction = await Promise.race([
      client.interactions.create(
        {
          model,
          system_instruction: CISSP_TUTOR_SYSTEM_PROMPT,
          input,
          generation_config: {
            thinking_level: 'low',
            max_output_tokens: 1024,
          },
          ...(params.previousInteractionId
            ? { previous_interaction_id: params.previousInteractionId }
            : {}),
        },
        { timeout: 45_000, signal: controller.signal },
      ),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          'abort',
          () => reject(new Error('TUTOR_TIMEOUT')),
          { once: true },
        );
      }),
    ]);
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === 'TUTOR_TIMEOUT' ||
        err.name === 'AbortError' ||
        err.name === 'TimeoutError' ||
        /timed?\s*out/i.test(err.message))
    ) {
      throw new Error('TUTOR_TIMEOUT');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const reply = interaction.output_text ?? 'No response text was returned by Gemini.';
  return {
    interactionId: interaction.id,
    reply,
    model,
  };
}
