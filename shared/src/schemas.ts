import { z } from 'zod';
import { TUTOR_MODEL_IDS } from './models.js';

export const SubdomainSchema = z.object({
  code: z.string().regex(/^[1-8]\.[0-9]+$/),
  name: z.string().min(3),
});

export const DomainPackSchema = z.object({
  id: z.number().int().min(1).max(8),
  code: z.string().regex(/^D[1-8]$/),
  name: z.string().min(3),
  weight_pct: z.number().min(1).max(100),
  description: z.string().min(10),
  subdomains: z.array(SubdomainSchema).min(3),
});

export const LessonPackSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  domain_id: z.number().int().min(1).max(8),
  subdomain_code: z.string().regex(/^[1-8]\.[0-9]+$/),
  order_index: z.number().int().min(1),
  title: z.string().min(5),
  summary: z.string().min(20),
  body_markdown: z.string().min(600),
  manager_mindset: z.string().min(80),
  exam_traps: z.array(z.string().min(10)).min(3).max(6),
  key_takeaways: z.array(z.string().min(10)).min(3).max(8),
  estimated_minutes: z.number().int().min(5).max(20),
  source_chapters: z.array(z.number().int().min(1).max(21)).min(1),
});

export const CardTypeSchema = z.enum([
  'concept',
  'acronym',
  'formula',
  'comparison',
  'framework',
  'law',
  'strategy',
]);

export const FlashcardPackSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  domain_id: z.number().int().min(1).max(8),
  subdomain_code: z.string().regex(/^[1-8]\.[0-9]+$/),
  lesson_slug: z.string().regex(/^[a-z0-9-]+$/),
  card_type: CardTypeSchema,
  front: z.string().min(10),
  back: z.string().min(15),
  mnemonic_hint: z.string().nullable(),
});

export const QuestionSourceSchema = z.enum(['OSG_10ED', 'OPT_4ED', 'COMPANION_2024']);
export const MindsetTagSchema = z.enum([
  'risk',
  'governance',
  'technical',
  'process',
  'legal',
  'human_safety',
]);

export const QuestionPackSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  source: QuestionSourceSchema,
  section: z.string().min(2),
  domain_id: z.number().int().min(1).max(8),
  subdomain_code: z.string().regex(/^[1-8]\.[0-9]+$/),
  lesson_slug: z.string().regex(/^[a-z0-9-]+$/),
  stem: z.string().min(15),
  options: z.record(z.string(), z.string().min(1)),
  correct_option: z.string().regex(/^[A-L](,[A-L])*$/),
  is_multi_select: z.boolean(),
  explanation: z.string().min(20),
  difficulty_irt: z.number().min(-2.0).max(2.0),
  mindset_tag: MindsetTagSchema,
});

export const ContentPackSchema = z.object({
  version: z.string().min(1),
  generated_at: z.string().min(10),
  metadata: z.object({
    sources: z.array(z.string()),
    classifier_cv_accuracy: z.number().min(0).max(1),
    dedup_removed: z.number().int().min(0),
    figure_excluded: z.number().int().min(0),
    counts: z.object({
      domains: z.number().int(),
      lessons: z.number().int(),
      flashcards: z.number().int(),
      questions: z.number().int(),
    }),
  }),
  domains: z.array(DomainPackSchema).length(8),
  lessons: z.array(LessonPackSchema).min(48),
  flashcards: z.array(FlashcardPackSchema).min(320),
  questions: z.array(QuestionPackSchema).min(1600),
});

export type ContentPack = z.infer<typeof ContentPackSchema>;
export type LessonPack = z.infer<typeof LessonPackSchema>;
export type FlashcardPack = z.infer<typeof FlashcardPackSchema>;
export type QuestionPack = z.infer<typeof QuestionPackSchema>;

export const AuthSetupSchema = z.object({
  password: z.string().min(8).max(128),
});

export const AuthLoginSchema = z.object({
  password: z.string().min(1).max(128),
});

export const AuthChangePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

export const StudyProfileUpdateSchema = z.object({
  targetExamDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dailyMinutesGoal: z.number().int().min(10).max(360).optional(),
  dailyCardsGoal: z.number().int().min(5).max(200).optional(),
  weeklyExamDay: z.number().int().min(0).max(6).optional(),
  fsrsRetention: z.number().min(0.8).max(0.97).optional(),
});

export const LessonProgressUpdateSchema = z.object({
  status: z.enum(['not_started', 'in_progress', 'reviewed', 'mastered']).optional(),
  notesMarkdown: z.string().max(20000).optional(),
  bookmarked: z.boolean().optional(),
});

export const FlashcardReviewSchema = z.object({
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  responseMs: z.number().int().min(0).max(600000).optional(),
  entityType: z.enum(['flashcard', 'question']).default('flashcard'),
});

export const ExamModeSchema = z.enum(['quick', 'domain', 'weekly', 'cat', 'weak_spots']);

export const ExamStartSchema = z.object({
  mode: ExamModeSchema,
  domainId: z.number().int().min(1).max(8).optional(),
  questionCount: z.number().int().min(5).max(150).optional(),
  onlyUnseen: z.boolean().optional(),
});

export const ExamAnswerSchema = z.object({
  questionId: z.number().int().positive(),
  selectedOption: z.string().regex(/^[A-L](,[A-L])*$/),
  flagged: z.boolean().optional(),
  eliminatedOptions: z.array(z.string().regex(/^[A-L]$/)).optional(),
  timeSpentSec: z.number().int().min(0).max(3600).optional(),
});

export const TutorAskSchema = z.object({
  contextType: z.enum(['lesson', 'flashcard', 'question', 'general']),
  contextId: z.union([z.number().int().positive(), z.string()]).optional(),
  question: z.string().min(2).max(2000),
  previousInteractionId: z.string().min(1).optional(),
});

export const TutorKeyUpdateSchema = z.object({
  apiKey: z.string().min(10).max(512),
});

export const TutorModelIdSchema = z.enum(TUTOR_MODEL_IDS);

export const TutorModelUpdateSchema = z.object({
  model: TutorModelIdSchema,
});

export const FeedbackCategorySchema = z.enum(['bug', 'content', 'ux', 'idea']);
export const FeedbackStatusSchema = z.enum(['open', 'in_progress', 'resolved', 'wont_fix']);
export const FeedbackEntityTypeSchema = z.enum(['lesson', 'flashcard', 'question', 'exam']);

export const FeedbackAttachmentInputSchema = z.object({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  filename: z.string().min(1).max(160).optional(),
  dataBase64: z.string().min(1).max(7_200_000),
});

export const FeedbackDiagnosticsSchema = z
  .object({
    viewport: z.string().max(40).optional(),
    userAgent: z.string().max(300).optional(),
    appVersion: z.string().max(64).optional(),
    isStandalonePwa: z.boolean().optional(),
    recentErrors: z
      .array(
        z.object({
          kind: z.string().max(32),
          message: z.string().max(400),
          path: z.string().max(200).optional(),
          status: z.number().int().optional(),
          at: z.string().max(40),
        }),
      )
      .max(10)
      .optional(),
  })
  .optional();

export const FeedbackCreateSchema = z.object({
  category: FeedbackCategorySchema,
  title: z.string().max(140).optional().default(''),
  message: z.string().min(3).max(4000),
  route: z.string().max(300).optional().default(''),
  entityType: FeedbackEntityTypeSchema.nullable().optional(),
  entitySlug: z.string().max(160).nullable().optional(),
  entityLabel: z.string().max(160).nullable().optional(),
  diagnostics: FeedbackDiagnosticsSchema,
  attachment: FeedbackAttachmentInputSchema.nullable().optional(),
});

export const FeedbackUpdateSchema = z.object({
  status: FeedbackStatusSchema.optional(),
  resolutionNote: z.string().max(2000).nullable().optional(),
  resolvedCommit: z.string().max(64).nullable().optional(),
});

export const FeedbackGithubConfigUpdateSchema = z.object({
  enabled: z.boolean(),
  repo: z
    .string()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
    .or(z.literal(''))
    .optional(),
  token: z.string().min(10).max(512).optional(),
});

export type FeedbackCategory = z.infer<typeof FeedbackCategorySchema>;
export type FeedbackStatus = z.infer<typeof FeedbackStatusSchema>;
export type FeedbackEntityType = z.infer<typeof FeedbackEntityTypeSchema>;
export type FeedbackCreateInput = z.infer<typeof FeedbackCreateSchema>;
export type FeedbackUpdateInput = z.infer<typeof FeedbackUpdateSchema>;
export type FeedbackGithubConfigUpdate = z.infer<typeof FeedbackGithubConfigUpdateSchema>;
