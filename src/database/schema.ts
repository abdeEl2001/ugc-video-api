import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  bigint,
  decimal,
  jsonb,
  timestamp,
  inet,
  uniqueIndex,
  index,
  pgEnum,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { sql } from 'drizzle-orm';

// ─────────────────────────────────────────────────────────────────────────────
// ENUMS
// ─────────────────────────────────────────────────────────────────────────────

export const workspacePlanEnum = pgEnum('workspace_plan', [
  'free',
  'starter',
  'pro',
  'agency',
]);

export const workspaceMemberRoleEnum = pgEnum('workspace_member_role', [
  'owner',
  'admin',
  'editor',
  'viewer',
]);

export const subscriptionStatusEnum = pgEnum('subscription_status', [
  'active',
  'inactive',
  'trialing',
  'past_due',
  'canceled',
  'unpaid',
]);

export const projectStatusEnum = pgEnum('project_status', [
  'draft',
  'rendering',
  'rendered',
  'failed',
  'archived',
]);

export const mediaTypeEnum = pgEnum('media_type', [
  'video',
  'image',
  'audio',
  'font',
]);

export const mediaStatusEnum = pgEnum('media_status', [
  'pending',
  'processing',
  'ready',
  'failed',
]);

export const renderStatusEnum = pgEnum('render_status', [
  'queued',
  'processing',
  'done',
  'failed',
  'cancelled',
]);

export const aiGenerationTypeEnum = pgEnum('ai_generation_type', [
  'script',
  'voiceover',
  'image',
  'caption',
]);

export const aiProviderEnum = pgEnum('ai_provider', [
  'openai',
  'elevenlabs',
  'stability',
  'anthropic',
]);

export const creditTransactionTypeEnum = pgEnum('credit_transaction_type', [
  'subscription_grant',
  'purchase',
  'deduction',
  'refund',
  'bonus',
  'expiry',
]);

export const billingIntervalEnum = pgEnum('billing_interval', [
  'month',
  'year',
]);

// ─────────────────────────────────────────────────────────────────────────────
// HELPER: timestamps columns reused across tables
// ─────────────────────────────────────────────────────────────────────────────
const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
};

// ─────────────────────────────────────────────────────────────────────────────
// USERS
// ─────────────────────────────────────────────────────────────────────────────

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    passwordHash: text('password_hash'),
    fullName: varchar('full_name', { length: 255 }),
    avatarUrl: text('avatar_url'),
    googleId: varchar('google_id', { length: 255 }).unique(),
    isEmailVerified: boolean('is_email_verified').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    emailVerificationToken: varchar('email_verification_token', { length: 255 }),
    passwordResetToken: varchar('password_reset_token', { length: 255 }),
    passwordResetExpiresAt: timestamp('password_reset_expires_at', {
      withTimezone: true,
    }),
    ...timestamps,
  },
  (table) => ({
    emailIdx: uniqueIndex('users_email_idx').on(table.email),
    googleIdIdx: index('users_google_id_idx').on(table.googleId),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// REFRESH TOKENS
// ─────────────────────────────────────────────────────────────────────────────

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 255 }).notNull().unique(),
    deviceInfo: jsonb('device_info'),
    ipAddress: inet('ip_address'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    userActiveIdx: index('refresh_tokens_user_active_idx')
      .on(table.userId)
      .where(sql`${table.revokedAt} IS NULL`),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKSPACES
// ─────────────────────────────────────────────────────────────────────────────

export const workspaces = pgTable(
  'workspaces',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    slug: varchar('slug', { length: 100 }).notNull().unique(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    plan: workspacePlanEnum('plan').notNull().default('free'),
    creditBalance: integer('credit_balance').notNull().default(0),
    stripeCustomerId: varchar('stripe_customer_id', { length: 255 }),
    stripeSubscriptionId: varchar('stripe_subscription_id', { length: 255 }),
    subscriptionStatus: subscriptionStatusEnum('subscription_status')
      .notNull()
      .default('inactive'),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
    trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
    settings: jsonb('settings').notNull().default({}),
    ...timestamps,
  },
  (table) => ({
    slugIdx: uniqueIndex('workspaces_slug_idx').on(table.slug),
    ownerIdx: index('workspaces_owner_idx').on(table.ownerId),
    stripeCustomerIdx: index('workspaces_stripe_customer_idx').on(
      table.stripeCustomerId,
    ),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKSPACE MEMBERS
// ─────────────────────────────────────────────────────────────────────────────

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: workspaceMemberRoleEnum('role').notNull(),
    invitedBy: uuid('invited_by').references(() => users.id),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    uniqueMember: uniqueIndex('workspace_members_unique_idx').on(
      table.workspaceId,
      table.userId,
    ),
    workspaceIdx: index('workspace_members_workspace_idx').on(table.workspaceId),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKSPACE INVITATIONS
// ─────────────────────────────────────────────────────────────────────────────

export const workspaceInvitations = pgTable('workspace_invitations', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  email: varchar('email', { length: 255 }).notNull(),
  role: workspaceMemberRoleEnum('role').notNull(),
  token: varchar('token', { length: 255 }).notNull().unique(),
  invitedBy: uuid('invited_by').references(() => users.id),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ─────────────────────────────────────────────────────────────────────────────
// BRAND KITS
// ─────────────────────────────────────────────────────────────────────────────

export const brandKits = pgTable(
  'brand_kits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    logoUrl: text('logo_url'),
    primaryColor: varchar('primary_color', { length: 7 }),
    secondaryColor: varchar('secondary_color', { length: 7 }),
    accentColor: varchar('accent_color', { length: 7 }),
    fonts: jsonb('fonts').notNull().default({}),
    isDefault: boolean('is_default').notNull().default(false),
    ...timestamps,
  },
  (table) => ({
    workspaceIdx: index('brand_kits_workspace_idx').on(table.workspaceId),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// PROJECTS
// ─────────────────────────────────────────────────────────────────────────────

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id),
    name: varchar('name', { length: 255 }).notNull(),
    status: projectStatusEnum('status').notNull().default('draft'),
    brandKitId: uuid('brand_kit_id').references(() => brandKits.id, {
      onDelete: 'set null',
    }),
    config: jsonb('config').notNull().default({}),
    script: text('script'),
    voiceoverUrl: text('voiceover_url'),
    thumbnailUrl: text('thumbnail_url'),
    outputUrl: text('output_url'),
    shareToken: varchar('share_token', { length: 255 }).unique(),
    shareEnabled: boolean('share_enabled').notNull().default(false),
    durationSec: integer('duration_sec'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => ({
    workspaceActiveIdx: index('projects_workspace_active_idx')
      .on(table.workspaceId)
      .where(sql`${table.deletedAt} IS NULL`),
    shareTokenIdx: index('projects_share_token_idx')
      .on(table.shareToken)
      .where(sql`${table.shareEnabled} = true`),
    statusIdx: index('projects_status_idx').on(table.status),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// PROJECT SCENES
// ─────────────────────────────────────────────────────────────────────────────

export const projectScenes = pgTable(
  'project_scenes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    orderIndex: integer('order_index').notNull(),
    type: varchar('type', { length: 50 }),
    durationMs: integer('duration_ms'),
    config: jsonb('config').notNull().default({}),
    ...timestamps,
  },
  (table) => ({
    projectIdx: index('project_scenes_project_idx').on(table.projectId),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// PROJECT VERSIONS
// ─────────────────────────────────────────────────────────────────────────────

export const projectVersions = pgTable(
  'project_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    projectVersionIdx: uniqueIndex('project_versions_unique_idx').on(
      table.projectId,
      table.version,
    ),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// MEDIA ASSETS
// ─────────────────────────────────────────────────────────────────────────────

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, {
      onDelete: 'set null',
    }),
    uploadedBy: uuid('uploaded_by').references(() => users.id),
    type: mediaTypeEnum('type').notNull(),
    filename: varchar('filename', { length: 500 }).notNull(),
    s3Key: varchar('s3_key', { length: 1000 }).notNull(),
    s3Bucket: varchar('s3_bucket', { length: 255 }).notNull(),
    cdnUrl: text('cdn_url'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    mimeType: varchar('mime_type', { length: 255 }),
    durationSec: decimal('duration_sec', { precision: 10, scale: 2 }),
    width: integer('width'),
    height: integer('height'),
    metadata: jsonb('metadata').notNull().default({}),
    status: mediaStatusEnum('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index('media_assets_workspace_idx').on(table.workspaceId),
    projectIdx: index('media_assets_project_idx').on(table.projectId),
    typeIdx: index('media_assets_type_idx').on(table.type),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// AI GENERATIONS
// ─────────────────────────────────────────────────────────────────────────────

export const aiGenerations = pgTable(
  'ai_generations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, {
      onDelete: 'set null',
    }),
    createdBy: uuid('created_by').references(() => users.id),
    type: aiGenerationTypeEnum('type').notNull(),
    provider: aiProviderEnum('provider'),
    prompt: text('prompt'),
    result: text('result'),
    model: varchar('model', { length: 100 }),
    tokensUsed: integer('tokens_used'),
    creditsUsed: integer('credits_used'),
    status: varchar('status', { length: 50 }).notNull().default('pending'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceIdx: index('ai_generations_workspace_idx').on(table.workspaceId),
    projectIdx: index('ai_generations_project_idx').on(table.projectId),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// RENDER JOBS
// ─────────────────────────────────────────────────────────────────────────────

export const renderJobs = pgTable(
  'render_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    createdBy: uuid('created_by').references(() => users.id),
    status: renderStatusEnum('status').notNull().default('queued'),
    queueJobId: varchar('queue_job_id', { length: 255 }),
    priority: integer('priority').notNull().default(5),
    progress: integer('progress').notNull().default(0),
    outputS3Key: text('output_s3_key'),
    outputUrl: text('output_url'),
    thumbnailUrl: text('thumbnail_url'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    renderConfig: jsonb('render_config').notNull().default({}),
    creditsUsed: integer('credits_used').notNull().default(0),
    creditsConfirmed: boolean('credits_confirmed').notNull().default(false),
    ...timestamps,
  },
  (table) => ({
    statusIdx: index('render_jobs_status_idx').on(table.status, table.createdAt),
    workspaceIdx: index('render_jobs_workspace_idx').on(table.workspaceId),
    projectIdx: index('render_jobs_project_idx').on(table.projectId),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// SUBSCRIPTION PLANS
// ─────────────────────────────────────────────────────────────────────────────

export const subscriptionPlans = pgTable('subscription_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 100 }).notNull(),
  stripePriceId: varchar('stripe_price_id', { length: 255 }).unique(),
  creditsPerMonth: integer('credits_per_month').notNull(),
  maxTeamMembers: integer('max_team_members').notNull().default(1),
  maxProjects: integer('max_projects').notNull().default(5),
  maxStorageGb: integer('max_storage_gb').notNull().default(5),
  features: jsonb('features').notNull().default([]),
  priceCents: integer('price_cents').notNull().default(0),
  interval: billingIntervalEnum('interval').notNull().default('month'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
});

// ─────────────────────────────────────────────────────────────────────────────
// CREDIT TRANSACTIONS
// ─────────────────────────────────────────────────────────────────────────────

export const creditTransactions = pgTable(
  'credit_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id),
    type: creditTransactionTypeEnum('type').notNull(),
    amount: integer('amount').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    referenceType: varchar('reference_type', { length: 50 }),
    referenceId: uuid('reference_id'),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceTimeIdx: index('credit_txn_workspace_time_idx').on(
      table.workspaceId,
      table.createdAt,
    ),
    referenceIdx: index('credit_txn_reference_idx').on(
      table.referenceType,
      table.referenceId,
    ),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// STRIPE EVENTS (idempotency store)
// ─────────────────────────────────────────────────────────────────────────────

export const stripeEvents = pgTable(
  'stripe_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    stripeEventId: varchar('stripe_event_id', { length: 255 }).notNull().unique(),
    type: varchar('type', { length: 255 }).notNull(),
    payload: jsonb('payload').notNull(),
    processed: boolean('processed').notNull().default(false),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    stripeEventIdx: uniqueIndex('stripe_events_stripe_id_idx').on(
      table.stripeEventId,
    ),
    processedIdx: index('stripe_events_processed_idx').on(table.processed),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// USAGE EVENTS (analytics)
// ─────────────────────────────────────────────────────────────────────────────

export const usageEvents = pgTable(
  'usage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id),
    eventType: varchar('event_type', { length: 100 }).notNull(),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    workspaceEventTypeIdx: index('usage_events_workspace_type_idx').on(
      table.workspaceId,
      table.eventType,
      table.createdAt,
    ),
  }),
);

// ─────────────────────────────────────────────────────────────────────────────
// RELATIONS
// ─────────────────────────────────────────────────────────────────────────────

export const usersRelations = relations(users, ({ many }) => ({
  refreshTokens: many(refreshTokens),
  workspaceMembers: many(workspaceMembers),
  ownedWorkspaces: many(workspaces),
}));

export const workspacesRelations = relations(workspaces, ({ one, many }) => ({
  owner: one(users, { fields: [workspaces.ownerId], references: [users.id] }),
  members: many(workspaceMembers),
  projects: many(projects),
  brandKits: many(brandKits),
  mediaAssets: many(mediaAssets),
  creditTransactions: many(creditTransactions),
  renderJobs: many(renderJobs),
}));

export const workspaceMembersRelations = relations(
  workspaceMembers,
  ({ one }) => ({
    workspace: one(workspaces, {
      fields: [workspaceMembers.workspaceId],
      references: [workspaces.id],
    }),
    user: one(users, {
      fields: [workspaceMembers.userId],
      references: [users.id],
    }),
  }),
);

export const projectsRelations = relations(projects, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [projects.workspaceId],
    references: [workspaces.id],
  }),
  creator: one(users, {
    fields: [projects.createdBy],
    references: [users.id],
  }),
  brandKit: one(brandKits, {
    fields: [projects.brandKitId],
    references: [brandKits.id],
  }),
  scenes: many(projectScenes),
  versions: many(projectVersions),
  mediaAssets: many(mediaAssets),
  renderJobs: many(renderJobs),
  aiGenerations: many(aiGenerations),
}));

export const renderJobsRelations = relations(renderJobs, ({ one }) => ({
  project: one(projects, {
    fields: [renderJobs.projectId],
    references: [projects.id],
  }),
  workspace: one(workspaces, {
    fields: [renderJobs.workspaceId],
    references: [workspaces.id],
  }),
}));

// ─────────────────────────────────────────────────────────────────────────────
// TYPES — inferred from schema for type safety throughout the app
// ─────────────────────────────────────────────────────────────────────────────

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Workspace = typeof workspaces.$inferSelect;
export type NewWorkspace = typeof workspaces.$inferInsert;
export type WorkspaceMember = typeof workspaceMembers.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type ProjectScene = typeof projectScenes.$inferSelect;
export type MediaAsset = typeof mediaAssets.$inferSelect;
export type NewMediaAsset = typeof mediaAssets.$inferInsert;
export type RenderJob = typeof renderJobs.$inferSelect;
export type NewRenderJob = typeof renderJobs.$inferInsert;
export type AiGeneration = typeof aiGenerations.$inferSelect;
export type CreditTransaction = typeof creditTransactions.$inferSelect;
export type BrandKit = typeof brandKits.$inferSelect;
