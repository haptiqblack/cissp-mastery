import { collectDiagnostics, recordClientError } from './diagnostics';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    let data: unknown = undefined;
    try {
      data = await res.json();
      if (data && typeof data === 'object' && 'error' in data) {
        msg = String((data as { error: unknown }).error);
      }
    } catch {
      // ignore non-json errors
    }
    if (!(res.status === 401 && path === '/api/auth/status')) {
      recordClientError({
        kind: 'api_error',
        message: `${init?.method ?? 'GET'}: ${msg}`,
        path,
        status: res.status,
      });
    }
    throw new ApiError(res.status, msg, data);
  }
  return (await res.json()) as T;
}

export interface AuthStatus {
  authEnabled: boolean;
  needsSetup: boolean;
  authenticated: boolean;
}

export interface TutorStatus {
  enabled: boolean;
  source: 'env' | 'settings' | 'none';
  keyHint: string | null;
  model: string;
  modelSource: 'env' | 'settings' | 'default';
}

export interface DailyMissionResponse {
  today: string;
  targetExamDate: string | null;
  daysUntilExam: number | null;
  dailyMinutesGoal: number;
  dailyCardsGoal: number;
  weeklyExamDay: number;
  isWeeklyExamDueToday: boolean;
  streakDays: number;
  todayProgress: {
    minutesStudied: number;
    lessonsCompleted: number;
    cardsReviewed: number;
    questionsAnswered: number;
    questionsCorrect: number;
  };
  queueCounts: {
    dueFlashcards: number;
    newFlashcards: number;
    dueRemediationQuestions: number;
    lessonsReviewedTotal: number;
    lessonsCompletedTotal: number;
    lessonsTotal: number;
  };
  pacing: {
    recommendedDailyLessons: number;
    recommendedDailyCards: number;
    recommendedDailyQuestions: number;
    onTrackStatus: 'ahead' | 'on_track' | 'behind' | 'unscheduled';
  };
  nextLesson: {
    id: number;
    slug: string;
    domainId: number;
    domainName: string;
    title: string;
    summary: string;
    estimatedMinutes: number;
    status: string;
  } | null;
  activeExam: {
    id: string;
    mode: string;
    answeredCount: number;
    targetCount: number;
    startedAt: string;
  } | null;
  readinessScore: number;
}

export interface DomainInfo {
  id: number;
  code: string;
  name: string;
  weightPct: number;
  description: string;
  subdomains: Array<{ code: string; name: string }>;
  stats: DomainMastery | null;
}

export interface DomainMastery {
  domainId: number;
  code: string;
  name: string;
  shortName: string;
  weightPct: number;
  color: string;
  lessonsTotal: number;
  lessonsReviewed: number;
  lessonsMastered: number;
  flashcardsTotal: number;
  flashcardsReviewed: number;
  avgRetrievabilityPct: number;
  questionsAnswered: number;
  questionsCorrect: number;
  examAccuracyPct: number;
  masteryScore: number;
}

export type LessonStatus = 'not_started' | 'in_progress' | 'reviewed' | 'mastered';

export interface LessonFlashcardProgress {
  total: number;
  reviewed: number;
  learning: number;
  retained: number;
  pct: number;
}

export interface LessonNavRef {
  slug: string;
  title: string;
  domainId: number;
}

export interface LessonSummary {
  id: number;
  slug: string;
  domainId: number;
  subdomainCode: string;
  orderIndex: number;
  title: string;
  summary: string;
  estimatedMinutes: number;
  status: LessonStatus;
  bookmarked: boolean;
  completedAt: string | null;
  lastViewedAt: string | null;
  flashcardProgress: LessonFlashcardProgress;
}

export interface LessonDetail extends LessonSummary {
  domainCode: string;
  domainName: string;
  bodyMarkdown: string;
  managerMindset: string;
  examTraps: string[];
  keyTakeaways: string[];
  sourceChapters: number[];
  notesMarkdown: string;
  prevLesson: LessonNavRef | null;
  nextLesson: LessonNavRef | null;
  flashcards: Array<{
    id: number;
    slug: string;
    cardType: string;
    front: string;
    back: string;
    mnemonicHint: string | null;
  }>;
  checkQuestions: Array<{
    id: number;
    slug: string;
    stem: string;
    options: Record<string, string>;
    correctOption: string;
    isMultiSelect: boolean;
    explanation: string;
    difficultyIrt: number;
  }>;
}

export interface FlashcardItem {
  id: number;
  slug: string;
  domainId: number;
  subdomainCode: string;
  lessonSlug: string;
  lessonTitle: string;
  cardType: string;
  front: string;
  back: string;
  mnemonicHint: string | null;
  isNew: boolean;
  fsrsState: { state: number; reps: number; lapses: number; due: string | null } | null;
  previews: Record<'1' | '2' | '3' | '4', string>;
}

export interface ExamQuestion {
  id: number;
  slug: string;
  source: string;
  section: string;
  domainId: number;
  subdomainCode: string;
  lessonSlug: string;
  stem: string;
  options: Record<string, string>;
  isMultiSelect: boolean;
  difficultyIrt: number;
  mindsetTag: string;
}

export interface ExamReviewItem extends ExamQuestion {
  correctOption: string;
  explanation: string;
  selectedOption?: string;
  isCorrect?: boolean;
  flagged?: boolean;
  eliminatedOptions?: string[];
  timeSpentSec?: number;
}

export interface ExamSessionDetail {
  id: string;
  mode: 'quick' | 'domain' | 'weekly' | 'cat' | 'weak_spots';
  domainFilter: number | null;
  status: 'in_progress' | 'completed';
  startedAt: string;
  completedAt: string | null;
  timeLimitSec: number;
  thetaEstimate: number;
  thetaSe: number;
  scaledScore: number | null;
  passed: boolean | null;
  questionCount: number;
  targetCount: number;
  currentQuestion: ExamQuestion | null;
  answers: ExamReviewItem[];
}

export interface AnalyticsOverview {
  overallReadinessScore: number;
  domains: DomainMastery[];
  weakestSubdomains: Array<{
    domainId: number;
    subdomainCode: string;
    subdomainName: string;
    answered: number;
    correct: number;
    accuracyPct: number;
  }>;
  activityHeatmap: Array<{
    date: string;
    minutesStudied: number;
    cardsReviewed: number;
    questionsAnswered: number;
    questionsCorrect: number;
    lessonsCompleted: number;
  }>;
  examHistory: Array<{
    id: string;
    mode: string;
    domainFilter: number | null;
    completedAt: string | null;
    questionCount: number;
    scaledScore: number | null;
    passed: boolean | null;
    thetaEstimate: number;
  }>;
}

export interface WeeklyDigest {
  periodStart: string;
  periodEnd: string;
  currentWeek: {
    minutesStudied: number;
    lessonsCompleted: number;
    cardsReviewed: number;
    questionsAnswered: number;
    questionsCorrect: number;
    accuracyPct: number;
  };
  previousWeek: {
    minutesStudied: number;
    cardsReviewed: number;
    questionsAnswered: number;
    accuracyPct: number;
  };
  topWeakSubdomains: Array<{
    domainId: number;
    subdomainCode: string;
    subdomainName: string;
    answered: number;
    correct: number;
    accuracyPct: number;
  }>;
  recommendedAction: string;
}

export interface AgentTokenStatus {
  configured: boolean;
  source: 'env' | 'settings' | 'none';
  hint: string | null;
}

export interface GithubSyncStatus {
  enabled: boolean;
  configured: boolean;
  source: 'env' | 'settings' | 'none';
  repo: string | null;
  tokenHint: string | null;
}

export type FeedbackCategory = 'bug' | 'content' | 'ux' | 'idea';
export type FeedbackStatus = 'open' | 'in_progress' | 'resolved' | 'wont_fix';
export type FeedbackEntityType = 'lesson' | 'flashcard' | 'question' | 'exam';

export interface FeedbackItem {
  id: number;
  category: FeedbackCategory;
  status: FeedbackStatus;
  title: string;
  message: string;
  route: string;
  entityType: FeedbackEntityType | null;
  entitySlug: string | null;
  entityLabel: string | null;
  diagnostics: Record<string, unknown>;
  hasAttachment: boolean;
  attachmentMime: string | null;
  attachmentSize: number | null;
  githubIssueNumber: number | null;
  githubIssueUrl: string | null;
  resolutionNote: string | null;
  resolvedCommit: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface FeedbackCounts {
  open: number;
  in_progress: number;
  resolved: number;
  wont_fix: number;
  total: number;
}

export interface FeedbackListResponse {
  items: FeedbackItem[];
  counts: FeedbackCounts;
}

export interface SettingsResponse {
  targetExamDate: string | null;
  dailyMinutesGoal: number;
  dailyCardsGoal: number;
  weeklyExamDay: number;
  fsrsRetention: number;
  updatedAt: string;
  tutor: TutorStatus;
  feedback: {
    agentToken: AgentTokenStatus;
    github: GithubSyncStatus;
  };
  contentMeta: Record<string, string>;
}

export const api = {
  health: () =>
    request<{
      status: string;
      dbReady: boolean;
      contentLoaded: boolean;
      packVersion: string | null;
      counts: { lessons: number; flashcards: number; questions: number };
    }>('/api/health'),

  authStatus: () => request<AuthStatus>('/api/auth/status'),
  authSetup: (password: string) =>
    request<{ ok: boolean; authenticated: boolean }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  authLogin: (password: string) =>
    request<{ ok: boolean; authenticated: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  authLogout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  authChangePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  dashboard: () => request<DailyMissionResponse>('/api/dashboard'),
  domains: () => request<DomainInfo[]>('/api/domains'),
  lessons: (domainId?: number) =>
    request<LessonSummary[]>(domainId ? `/api/lessons?domain=${domainId}` : '/api/lessons'),
  lessonDetail: (slug: string) => request<LessonDetail>(`/api/lessons/${slug}`),
  updateLessonProgress: (
    slug: string,
    payload: { status?: LessonStatus; notesMarkdown?: string; bookmarked?: boolean },
  ) =>
    request<{
      ok: boolean;
      status: LessonStatus;
      autoPromoted?: boolean;
      notesMarkdown: string;
      bookmarked: boolean;
      completedAt: string | null;
      flashcardProgress?: LessonFlashcardProgress;
    }>(`/api/lessons/${slug}/progress`, { method: 'PATCH', body: JSON.stringify(payload) }),

  dueFlashcards: (domainId?: number, limit = 25, includeNew = true, lessonSlug?: string) => {
    const qs = new URLSearchParams({ limit: String(limit), includeNew: String(includeNew) });
    if (domainId) qs.set('domain', String(domainId));
    if (lessonSlug) qs.set('lesson', lessonSlug);
    return request<{
      items: FlashcardItem[];
      dueTotal: number;
      newTotal: number;
      todayReviewed: number;
      dailyCardsGoal: number;
    }>(`/api/flashcards/due?${qs.toString()}`);
  },
  cramFlashcards: (domainId?: number, limit = 30, lessonSlug?: string) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (domainId) qs.set('domain', String(domainId));
    if (lessonSlug) qs.set('lesson', lessonSlug);
    return request<{ items: FlashcardItem[] }>(`/api/flashcards/cram?${qs.toString()}`);
  },
  reviewFlashcard: (id: number, rating: 1 | 2 | 3 | 4, responseMs = 0) =>
    request<{
      ok: boolean;
      nextDue: string;
      intervalLabel: string;
      state: number;
      reps: number;
      lapses: number;
      dueInMs: number;
      previews: Record<'1' | '2' | '3' | '4', string>;
      todayReviewed: number;
      dailyCardsGoal: number;
      lessonPromoted?: { slug: string; title: string } | null;
    }>(
      `/api/flashcards/${id}/review`,
      { method: 'POST', body: JSON.stringify({ rating, responseMs, entityType: 'flashcard' }) },
    ),

  examsList: () =>
    request<
      Array<{
        id: string;
        mode: string;
        domainFilter: number | null;
        status: string;
        startedAt: string;
        completedAt: string | null;
        questionCount: number;
        targetCount: number;
        scaledScore: number | null;
        passed: boolean | null;
      }>
    >('/api/exams'),
  startExam: (payload: {
    mode: 'quick' | 'domain' | 'weekly' | 'cat' | 'weak_spots';
    domainId?: number;
    questionCount?: number;
    onlyUnseen?: boolean;
  }) =>
    request<{
      sessionId: string;
      mode: string;
      status: string;
      timeLimitSec: number;
      targetCount: number;
      currentQuestion: ExamQuestion | null;
    }>('/api/exams/start', { method: 'POST', body: JSON.stringify(payload) }),
  examDetail: (id: string) => request<ExamSessionDetail>(`/api/exams/${id}`),
  submitExamAnswer: (
    sessionId: string,
    payload: {
      questionId: number;
      selectedOption: string;
      flagged?: boolean;
      eliminatedOptions?: string[];
      timeSpentSec?: number;
    },
  ) =>
    request<{
      ok: boolean;
      sessionStatus: 'in_progress' | 'completed';
      answeredCount: number;
      thetaEstimate: number;
      thetaSe: number;
      scaledScore: number | null;
      passed: boolean | null;
      isCorrect: boolean | null;
      correctOption: string | null;
      explanation: string | null;
      nextQuestion: ExamQuestion | null;
    }>(`/api/exams/${sessionId}/answer`, { method: 'POST', body: JSON.stringify(payload) }),
  finishExam: (sessionId: string) =>
    request<{ status: string; scaledScore: number; passed: boolean }>(`/api/exams/${sessionId}/finish`, {
      method: 'POST',
    }),
  remediateExam: (sessionId: string) =>
    request<{ ok: boolean; enqueuedCount: number }>(`/api/exams/${sessionId}/remediate`, {
      method: 'POST',
    }),

  analyticsOverview: () => request<AnalyticsOverview>('/api/analytics/overview'),
  analyticsWeekly: () => request<WeeklyDigest>('/api/analytics/weekly'),

  search: (q: string, domain?: number) => {
    const qs = new URLSearchParams({ q });
    if (domain) qs.set('domain', String(domain));
    return request<{
      results: Array<{
        entityType: 'lesson' | 'flashcard' | 'question';
        entityId: number;
        domainId: number;
        slug: string;
        title: string;
        excerpt: string;
      }>;
    }>(`/api/search?${qs.toString()}`);
  },

  tutorStatus: () => request<TutorStatus>('/api/tutor/status'),
  askTutor: (payload: {
    contextType: 'lesson' | 'flashcard' | 'question' | 'general';
    contextId?: number | string;
    question: string;
    previousInteractionId?: string;
  }) =>
    request<{ interactionId: string; reply: string; model?: string }>('/api/tutor/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  settings: () => request<SettingsResponse>('/api/settings'),
  updateSettings: (payload: {
    targetExamDate?: string | null;
    dailyMinutesGoal?: number;
    dailyCardsGoal?: number;
    weeklyExamDay?: number;
    fsrsRetention?: number;
  }) => request<{ ok: boolean }>('/api/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  saveTutorKey: (apiKey: string) =>
    request<{ ok: boolean; tutor: TutorStatus }>('/api/settings/tutor-key', {
      method: 'PUT',
      body: JSON.stringify({ apiKey }),
    }),
  deleteTutorKey: () =>
    request<{ ok: boolean; tutor: TutorStatus }>('/api/settings/tutor-key', { method: 'DELETE' }),
  saveTutorModel: (model: string) =>
    request<{ ok: boolean; tutor: TutorStatus }>('/api/settings/tutor-model', {
      method: 'PUT',
      body: JSON.stringify({ model }),
    }),

  importContentPack: (packJson: unknown) =>
    request<{ ok: boolean; summary: Record<string, unknown> }>('/api/admin/import', {
      method: 'POST',
      body: JSON.stringify(packJson),
    }),
  createBackup: () =>
    request<{ ok: boolean; filename: string; sizeBytes: number }>('/api/admin/backup', {
      method: 'POST',
    }),

  listFeedback: (status?: FeedbackStatus | 'all', category?: FeedbackCategory | 'all') => {
    const qs = new URLSearchParams();
    if (status && status !== 'all') qs.set('status', status);
    if (category && category !== 'all') qs.set('category', category);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<FeedbackListResponse>(`/api/feedback${suffix}`);
  },
  createFeedback: (payload: {
    category: FeedbackCategory;
    title?: string;
    message: string;
    route?: string;
    entityType?: FeedbackEntityType | null;
    entitySlug?: string | null;
    entityLabel?: string | null;
    attachment?: {
      mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
      filename?: string;
      dataBase64: string;
    } | null;
  }) =>
    request<{
      ok: boolean;
      item: FeedbackItem;
      githubSync: { synced: boolean; issueNumber?: number; issueUrl?: string; error?: string };
    }>('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        diagnostics: collectDiagnostics(),
      }),
    }),
  updateFeedback: (
    id: number,
    payload: {
      status?: FeedbackStatus;
      resolutionNote?: string | null;
      resolvedCommit?: string | null;
    },
  ) =>
    request<{ ok: boolean; item: FeedbackItem }>(`/api/feedback/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteFeedback: (id: number) =>
    request<{ ok: boolean }>(`/api/feedback/${id}`, { method: 'DELETE' }),
  syncFeedbackGithub: (id: number) =>
    request<{ ok: boolean; item: FeedbackItem }>(`/api/feedback/${id}/sync-github`, {
      method: 'POST',
    }),
  generateAgentToken: () =>
    request<{ ok: boolean; token: string; agentToken: AgentTokenStatus }>(
      '/api/settings/feedback/agent-token',
      { method: 'POST' },
    ),
  revokeAgentToken: () =>
    request<{ ok: boolean; agentToken: AgentTokenStatus }>(
      '/api/settings/feedback/agent-token',
      { method: 'DELETE' },
    ),
  saveFeedbackGithubConfig: (payload: { enabled: boolean; repo?: string; token?: string }) =>
    request<{ ok: boolean; github: GithubSyncStatus }>('/api/settings/feedback/github', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  clearFeedbackGithubConfig: () =>
    request<{ ok: boolean; github: GithubSyncStatus }>('/api/settings/feedback/github', {
      method: 'DELETE',
    }),
};
