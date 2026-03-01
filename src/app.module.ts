import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { CacheModule } from '@nestjs/cache-manager';
import { BullModule } from '@nestjs/bullmq';
import { createKeyv } from 'cache-manager-redis-yet';

import configuration from './config/configuration';
import { DatabaseModule } from './database/database.module';

// Feature Modules
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { WorkspacesModule } from './modules/workspaces/workspaces.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { MediaModule } from './modules/media/media.module';
import { AiModule } from './modules/ai/ai.module';
import { RenderingModule } from './modules/rendering/rendering.module';
import { BillingModule } from './modules/billing/billing.module';
import { CreditsModule } from './modules/credits/credits.module';
import { AdminModule } from './modules/admin/admin.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';

// Queue names as constants (used across modules)
export const QUEUE_NAMES = {
  VIDEO_RENDER: 'video-render',
  AI_GENERATION: 'ai-generation',
  EMAIL: 'email',
  WEBHOOK: 'webhook-processing',
  ANALYTICS: 'analytics-events',
  MEDIA_PROCESS: 'media-processing',
} as const;

@Module({
  imports: [
    // ── Config ───────────────────────────────────────────────────────────────
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      envFilePath: ['.env', '.env.local'],
      cache: true,
    }),

    // ── Throttle (rate limiting) ──────────────────────────────────────────
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.get('throttle.ttl', 60000),
          limit: config.get('throttle.limit', 100),
        },
      ],
    }),

    // ── Event emitter (in-process events) ────────────────────────────────
    EventEmitterModule.forRoot({ wildcard: true, maxListeners: 20 }),

    // ── Scheduler (cron jobs) ─────────────────────────────────────────────
    ScheduleModule.forRoot(),

    // ── Redis Cache ───────────────────────────────────────────────────────
    CacheModule.registerAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => {
        const redisUrl = config.get<string>('redis.url', 'redis://localhost:6379');
        return {
          stores: [createKeyv(redisUrl)],
          ttl: 300_000, // 5 min default TTL
        };
      },
    }),

    // ── BullMQ ────────────────────────────────────────────────────────────
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get<string>('redis.host', 'localhost'),
          port: config.get<number>('redis.port', 6379),
          password: config.get<string>('redis.password') || undefined,
          tls: config.get('redis.tls') ? {} : undefined,
        },
        defaultJobOptions: {
          removeOnComplete: 100,
          removeOnFail: 200,
        },
      }),
    }),

    // ── Database ──────────────────────────────────────────────────────────
    DatabaseModule,

    // ── Feature Modules ───────────────────────────────────────────────────
    AuthModule,
    UsersModule,
    WorkspacesModule,
    ProjectsModule,
    MediaModule,
    AiModule,
    RenderingModule,
    BillingModule,
    CreditsModule,
    AdminModule,
    AnalyticsModule,
    WebhooksModule,
  ],
})
export class AppModule {}
