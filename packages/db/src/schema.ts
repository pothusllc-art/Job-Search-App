/**
 * Database schema (Postgres + pgvector). See section 3 of the technical design.
 * Every user-owned table carries user_id; row-level security policies are added
 * in the migration that creates the Supabase project.
 */
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

/** Changing this means re-embedding every job, title and resume. */
export const EMBEDDING_DIMENSIONS = 1024;

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const embedding = () => vector('embedding', { dimensions: EMBEDDING_DIMENSIONS });

export const atsSource = pgEnum('ats_source', ['greenhouse', 'lever', 'ashby', 'workday']);
export const usStatus = pgEnum('us_status', ['us', 'other', 'unknown']);
export const workplaceType = pgEnum('workplace_type', ['remote', 'hybrid', 'onsite']);
export const jobStatus = pgEnum('job_status', ['open', 'closed']);
export const planTier = pgEnum('plan_tier', ['none', 'standard', 'premium']);
export const applyMode = pgEnum('apply_mode', ['off', 'approve', 'automatic']);
export const applicationSource = pgEnum('application_source', ['bulk', 'manual']);
export const applicationStatus = pgEnum('application_status', [
  'queued',
  'applied',
  'needs_attention',
  'failed',
  'response_received',
  'interview',
  'offer',
  'rejected',
  'withdrawn',
]);

/* ---------- Users ---------- */

/** One row per Supabase Auth user; `id` equals auth.users.id. */
export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  plan: planTier('plan').notNull().default('none'),
  stripeCustomerId: text('stripe_customer_id'),
  billingPeriodStart: timestamp('billing_period_start', { withTimezone: true }),
  billingPeriodEnd: timestamp('billing_period_end', { withTimezone: true }),
  bulkApplyConsentAt: timestamp('bulk_apply_consent_at', { withTimezone: true }),
  createdAt: createdAt(),
});

const userId = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

/** Master profile: the only source of facts for generated content (ACC-5). */
export const profiles = pgTable('profiles', {
  userId: userId().primaryKey(),
  fullName: text('full_name'),
  phone: text('phone'),
  links: jsonb('links').$type<Record<string, string>>().notNull().default({}),
  workHistory: jsonb('work_history').$type<unknown[]>().notNull().default([]),
  education: jsonb('education').$type<unknown[]>().notNull().default([]),
  skills: jsonb('skills').$type<string[]>().notNull().default([]),
  certifications: jsonb('certifications').$type<unknown[]>().notNull().default([]),
  updatedAt: updatedAt(),
});

export const preferences = pgTable('preferences', {
  userId: userId().primaryKey(),
  locations: jsonb('locations').$type<string[]>().notNull().default([]),
  workplaceTypes: jsonb('workplace_types').$type<string[]>().notNull().default([]),
  minSalary: integer('min_salary'),
  workAuthorization: text('work_authorization'),
  needsSponsorship: boolean('needs_sponsorship'),
  willingToRelocate: boolean('willing_to_relocate'),
  /** Standard application answers (ACC-7); demographic answers are encrypted before storage. */
  standardAnswers: jsonb('standard_answers').$type<Record<string, string>>().notNull().default({}),
  answersConfirmedAt: timestamp('answers_confirmed_at', { withTimezone: true }),
  updatedAt: updatedAt(),
});

export const lanes = pgTable(
  'lanes',
  {
    id: id(),
    userId: userId(),
    name: text('name').notNull(),
    targetTitles: jsonb('target_titles').$type<string[]>().notNull().default([]),
    minSalary: integer('min_salary'),
    coverLetterTone: text('cover_letter_tone'),
    applyMode: applyMode('apply_mode').notNull().default('off'),
    minFitScore: integer('min_fit_score').notNull().default(70),
    dailyCap: integer('daily_cap').notNull().default(25),
    excludedCompanies: jsonb('excluded_companies').$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('lanes_user_name').on(t.userId, t.name)],
);

export const resumes = pgTable('resumes', {
  id: id(),
  userId: userId(),
  laneId: uuid('lane_id').references(() => lanes.id, { onDelete: 'set null' }),
  /** Set on tailored versions; points at the lane resume it was derived from. */
  parentResumeId: uuid('parent_resume_id'),
  storagePath: text('storage_path').notNull(),
  parsedText: text('parsed_text'),
  embedding: embedding(),
  createdAt: createdAt(),
});

/* ---------- Jobs (shared by all users) ---------- */

export const companies = pgTable(
  'companies',
  {
    id: id(),
    name: text('name').notNull(),
    source: atsSource('source').notNull(),
    /** The company's board identifier on that ATS. */
    boardToken: text('board_token').notNull(),
    active: boolean('active').notNull().default(true),
    lastCrawledAt: timestamp('last_crawled_at', { withTimezone: true }),
    lastCrawlError: text('last_crawl_error'),
  },
  (t) => [uniqueIndex('companies_source_token').on(t.source, t.boardToken)],
);

export const jobs = pgTable(
  'jobs',
  {
    id: id(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    source: atsSource('source').notNull(),
    sourceJobId: text('source_job_id').notNull(),
    title: text('title').notNull(),
    /** Lower-cased, punctuation-free title; wildcard patterns run against this. */
    titleNormalized: text('title_normalized').notNull(),
    locations: jsonb('locations').$type<string[]>().notNull().default([]),
    usStatus: usStatus('us_status').notNull(),
    workplaceType: workplaceType('workplace_type'),
    department: text('department'),
    descriptionText: text('description_text').notNull(),
    /** Hash of company + normalised title + description; equal hashes are one listing (SRC-6). */
    contentHash: text('content_hash').notNull(),
    url: text('url').notNull(),
    applyUrl: text('apply_url').notNull(),
    salaryMin: integer('salary_min'),
    salaryMax: integer('salary_max'),
    salaryCurrency: text('salary_currency'),
    salaryInterval: text('salary_interval'),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    status: jobStatus('status').notNull().default('open'),
    isRepost: boolean('is_repost').notNull().default(false),
    /** Must-have and nice-to-have requirements, extracted once per job (FIT-2). */
    requirements: jsonb('requirements').$type<unknown>(),
    embedding: embedding(),
  },
  (t) => [
    uniqueIndex('jobs_source_job').on(t.source, t.companyId, t.sourceJobId),
    index('jobs_status_posted').on(t.status, t.postedAt),
    index('jobs_content_hash').on(t.contentHash),
    // Added in SQL migrations: GIN trigram index on title_normalized, GIN full-text
    // index on title + description_text, HNSW index on embedding.
  ],
);

/** Distinct normalised titles, for related-title suggestions (SRCH-5). */
export const titles = pgTable('titles', {
  titleNormalized: text('title_normalized').primaryKey(),
  jobCount: integer('job_count').notNull().default(0),
  embedding: embedding(),
});

/* ---------- Per-user job data ---------- */

export const fitScores = pgTable(
  'fit_scores',
  {
    userId: userId(),
    laneId: uuid('lane_id')
      .notNull()
      .references(() => lanes.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    score: integer('score').notNull(),
    dealbreaker: boolean('dealbreaker').notNull().default(false),
    breakdown: jsonb('breakdown').$type<unknown>().notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('fit_scores_lane_job').on(t.laneId, t.jobId), index('fit_scores_user').on(t.userId)],
);

export const savedSearches = pgTable('saved_searches', {
  id: id(),
  userId: userId(),
  laneId: uuid('lane_id').references(() => lanes.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  queryText: text('query_text').notNull(),
  filters: jsonb('filters').$type<Record<string, unknown>>().notNull().default({}),
  alert: text('alert').notNull().default('none'),
  feedsBulkApply: boolean('feeds_bulk_apply').notNull().default(false),
  createdAt: createdAt(),
});

export const applications = pgTable(
  'applications',
  {
    id: id(),
    userId: userId(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    laneId: uuid('lane_id').references(() => lanes.id, { onDelete: 'set null' }),
    resumeId: uuid('resume_id').references(() => resumes.id, { onDelete: 'set null' }),
    source: applicationSource('source').notNull(),
    status: applicationStatus('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    /** For jobs added by hand that are not in our jobs table (TRK-3). */
    externalCompany: text('external_company'),
    externalTitle: text('external_title'),
    notes: text('notes'),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // One application per user and job: makes a double apply impossible (APPLY-7).
    uniqueIndex('applications_user_job').on(t.userId, t.jobId),
    index('applications_user_status').on(t.userId, t.status),
  ],
);

/** Audit record of every status change and what was submitted (APPLY-11). */
export const applicationEvents = pgTable('application_events', {
  id: id(),
  applicationId: uuid('application_id')
    .notNull()
    .references(() => applications.id, { onDelete: 'cascade' }),
  userId: userId(),
  status: applicationStatus('status').notNull(),
  detail: text('detail'),
  answers: jsonb('answers').$type<Record<string, string>>(),
  screenshotPath: text('screenshot_path'),
  createdAt: createdAt(),
});

/** Employer questions seen and the user's saved answers (APPLY-14). */
export const questionAnswers = pgTable(
  'question_answers',
  {
    id: id(),
    userId: userId(),
    questionNormalized: text('question_normalized').notNull(),
    answer: text('answer').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('question_answers_user_question').on(t.userId, t.questionNormalized)],
);

/** One row per user per billing period; incremented when an application is confirmed (APPLY-9). */
export const usageCounters = pgTable(
  'usage_counters',
  {
    userId: userId(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    applications: integer('applications').notNull().default(0),
    tailoredDocuments: integer('tailored_documents').notNull().default(0),
  },
  (t) => [uniqueIndex('usage_counters_user_period').on(t.userId, t.periodStart)],
);

/** Plan limits as data, so they change without a release (BILL-4). */
export const plans = pgTable('plans', {
  tier: planTier('tier').primaryKey(),
  applicationsPerMonth: integer('applications_per_month').notNull(),
  maxLanes: integer('max_lanes'),
  tailoredDocumentsPerMonth: integer('tailored_documents_per_month'),
  instantAlerts: boolean('instant_alerts').notNull().default(false),
});
