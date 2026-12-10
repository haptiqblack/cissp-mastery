export interface DomainMeta {
  id: number;
  code: `D${number}`;
  name: string;
  shortName: string;
  weightPct: number;
  color: string;
}

export const CISSP_DOMAINS: readonly DomainMeta[] = [
  {
    id: 1,
    code: 'D1',
    name: 'Security and Risk Management',
    shortName: 'Risk & Governance',
    weightPct: 16,
    color: '#6366f1',
  },
  {
    id: 2,
    code: 'D2',
    name: 'Asset Security',
    shortName: 'Asset Security',
    weightPct: 10,
    color: '#06b6d4',
  },
  {
    id: 3,
    code: 'D3',
    name: 'Security Architecture and Engineering',
    shortName: 'Architecture & Crypto',
    weightPct: 13,
    color: '#8b5cf6',
  },
  {
    id: 4,
    code: 'D4',
    name: 'Communication and Network Security',
    shortName: 'Network Security',
    weightPct: 13,
    color: '#10b981',
  },
  {
    id: 5,
    code: 'D5',
    name: 'Identity and Access Management (IAM)',
    shortName: 'IAM',
    weightPct: 13,
    color: '#f59e0b',
  },
  {
    id: 6,
    code: 'D6',
    name: 'Security Assessment and Testing',
    shortName: 'Assessment & Testing',
    weightPct: 12,
    color: '#ec4899',
  },
  {
    id: 7,
    code: 'D7',
    name: 'Security Operations',
    shortName: 'Security Ops & DR',
    weightPct: 13,
    color: '#ef4444',
  },
  {
    id: 8,
    code: 'D8',
    name: 'Software Development Security',
    shortName: 'Software DevSec',
    weightPct: 10,
    color: '#14b8a6',
  },
] as const;

export const CAT_MIN_QUESTIONS = 100;
export const CAT_MAX_QUESTIONS = 150;
export const CAT_TIME_LIMIT_SEC = 180 * 60;
export const CAT_PASS_THETA = 0.45;
export const CAT_PASS_SCALED_SCORE = 700;
