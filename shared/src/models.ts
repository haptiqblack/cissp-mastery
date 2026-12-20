export const DEFAULT_TUTOR_MODEL = 'gemini-helium' as const;

export const TUTOR_MODEL_IDS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
] as const;

export type TutorModelId = (typeof TUTOR_MODEL_IDS)[number];

export interface TutorModelInfo {
  id: TutorModelId;
  label: string;
  tier: string;
  inputPer1M: number;
  outputPer1M: number;
  pricingNote?: string;
  freeTier: boolean;
  estPer100TurnsUsd: number;
  summary: string;
}

export const TUTOR_MODELS: readonly TutorModelInfo[] = [
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    tier: 'Ultra-Budget',
    inputPer1M: 0.25,
    outputPer1M: 1.5,
    freeTier: true,
    estPer100TurnsUsd: 0.12,
    summary: 'Fastest & lowest cost for quick definitions and simple checks.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    tier: 'Best Budget',
    inputPer1M: 0.3,
    outputPer1M: 2.5,
    freeTier: true,
    estPer100TurnsUsd: 0.18,
    summary: 'Very fast with stronger reasoning than 3.1 Flash-Lite at minimal cost.',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    tier: 'High-Value Flash',
    inputPer1M: 0.75,
    outputPer1M: 3.75,
    pricingNote: 'Intro rate through Dec 31, 2026 ($1.50 / $7.50 starting Jan 1, 2027)',
    freeTier: true,
    estPer100TurnsUsd: 0.3,
    summary: 'Most intelligent Flash model; great speed-to-cost value.',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tier: 'Balanced',
    inputPer1M: 1.5,
    outputPer1M: 7.5,
    freeTier: true,
    estPer100TurnsUsd: 0.6,
    summary: 'Fast Gemini 4 model balanced for CISSP Manager Mindset coaching.',
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    tier: 'Recommended',
    inputPer1M: 1.5,
    outputPer1M: 7.5,
    freeTier: true,
    estPer100TurnsUsd: 0.55,
    summary: 'Default. Successor to Hydrogen with higher accuracy and better token efficiency at the same price.',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    tier: 'Frontier Fast',
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    freeTier: false,
    estPer100TurnsUsd: 1.2,
    summary: 'Paid tier only. Frontier reasoning with fast completion for complex scenarios.',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    tier: 'Max Reasoning',
    inputPer1M: 4.0,
    outputPer1M: 20.0,
    freeTier: false,
    estPer100TurnsUsd: 1.6,
    summary: 'Paid tier only. Strongest deep-reasoning model for nuanced CISSP trade-offs.',
  },
] as const;

export function isValidTutorModel(id: string): id is TutorModelId {
  return (TUTOR_MODEL_IDS as readonly string[]).includes(id);
}
