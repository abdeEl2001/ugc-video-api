import {
  Controller,
  Post,
  Headers,
  Req,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Request } from 'express';
import Stripe from 'stripe';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Inject } from '@nestjs/common';
import { DRIZZLE, DrizzleDB } from '@database/database.module';
import * as schema from '@database/schema';
import { InternalApiKeyGuard } from '../../common/guards/internal-api-key.guard';
import { Public } from '../auth/decorators/auth.decorators';
import { RenderingService } from '../rendering/rendering.service';
import { QUEUE_NAMES } from '../../app.module';
import { eq } from 'drizzle-orm';

@ApiTags('webhooks')
@Controller({ path: 'webhooks', version: '1' })
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);
  private stripe: Stripe;

  constructor(
    private config: ConfigService,
    private renderingService: RenderingService,
    @Inject(DRIZZLE) private db: DrizzleDB,
    @InjectQueue(QUEUE_NAMES.WEBHOOK) private webhookQueue: Queue,
  ) {
    this.stripe = new Stripe(config.get<string>('stripe.secretKey')!, {
      apiVersion: '2024-04-10',
    });
  }

  // ─── Stripe webhook ────────────────────────────────────────────────────────
  @Public()
  @Post('stripe')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stripe webhook endpoint' })
  async handleStripeWebhook(
    @Req() req: Request,
    @Headers('stripe-signature') signature: string,
  ) {
    const webhookSecret = this.config.get<string>('stripe.webhookSecret')!;

    // 1. Verify signature — reject immediately if invalid
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(
        req.rawBody as Buffer,
        signature,
        webhookSecret,
      );
    } catch (err) {
      this.logger.warn(`Stripe webhook signature verification failed: ${err.message}`);
      return { received: false, error: 'Invalid signature' };
    }

    this.logger.log(`Received Stripe event: ${event.type} (${event.id})`);

    // 2. Idempotency check — has this event been processed?
    const [existing] = await this.db
      .select()
      .from(schema.stripeEvents)
      .where(eq(schema.stripeEvents.stripeEventId, event.id))
      .limit(1);

    if (existing?.processed) {
      this.logger.log(`Stripe event ${event.id} already processed, skipping`);
      return { received: true };
    }

    // 3. Store event immediately (before processing)
    await this.db
      .insert(schema.stripeEvents)
      .values({
        stripeEventId: event.id,
        type: event.type,
        payload: event as any,
      })
      .onConflictDoNothing();

    // 4. Push to async queue for processing (return 200 fast)
    await this.webhookQueue.add(
      'stripe-event',
      { eventId: event.id, type: event.type },
      {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
      },
    );

    // 5. Return 200 immediately — Stripe requires fast acknowledgment
    return { received: true };
  }

  // ─── Internal render completion callback ────────────────────────────────────
  @Public()
  @Post('render-complete')
  @UseGuards(InternalApiKeyGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Internal: Render worker completion callback' })
  async handleRenderComplete(
    @Body()
    body: {
      jobId: string;
      outputUrl?: string;
      thumbnailUrl?: string;
      durationSec?: number;
      error?: string;
    },
  ) {
    this.logger.log(
      `Render complete callback: jobId=${body.jobId} success=${!body.error}`,
    );
    await this.renderingService.handleJobComplete(body);
    return { received: true };
  }
}
