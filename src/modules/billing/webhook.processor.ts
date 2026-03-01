import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Inject } from '@nestjs/common';
import { Job } from 'bullmq';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { eq, sql } from 'drizzle-orm';
import { DRIZZLE, DrizzleDB } from '@database/database.module';
import * as schema from '@database/schema';
import { CreditsService } from '../credits/credits.service';
import { QUEUE_NAMES } from '../../app.module';

const PLAN_CREDIT_GRANTS: Record<string, number> = {
  starter: 50,
  pro: 200,
  agency: 999999,
};

@Processor(QUEUE_NAMES.WEBHOOK)
export class WebhookProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhookProcessor.name);
  private stripe: Stripe;

  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private config: ConfigService,
    private creditsService: CreditsService,
  ) {
    super();
    this.stripe = new Stripe(config.get<string>('stripe.secretKey')!, {
      apiVersion: '2024-04-10',
    });
  }

  async process(job: Job<{ eventId: string; type: string }>) {
    const { eventId, type } = job.data;

    // Fetch the full event from DB (we stored it in the controller)
    const [storedEvent] = await this.db
      .select()
      .from(schema.stripeEvents)
      .where(eq(schema.stripeEvents.stripeEventId, eventId))
      .limit(1);

    if (!storedEvent || storedEvent.processed) return;

    const event = storedEvent.payload as unknown as Stripe.Event;

    try {
      await this.dispatch(event);

      // Mark as processed
      await this.db
        .update(schema.stripeEvents)
        .set({ processed: true, processedAt: new Date() })
        .where(eq(schema.stripeEvents.id, storedEvent.id));

    } catch (error) {
      this.logger.error(`Failed to process Stripe event ${eventId}:`, error);

      await this.db
        .update(schema.stripeEvents)
        .set({ error: error.message })
        .where(eq(schema.stripeEvents.id, storedEvent.id));

      throw error;
    }
  }

  private async dispatch(event: Stripe.Event) {
    switch (event.type) {
      case 'checkout.session.completed':
        await this.handleCheckoutComplete(event.data.object as Stripe.Checkout.Session);
        break;
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
        await this.handleSubscriptionChange(event.data.object as Stripe.Subscription);
        break;
      case 'customer.subscription.deleted':
        await this.handleSubscriptionCancelled(event.data.object as Stripe.Subscription);
        break;
      case 'invoice.payment_succeeded':
        await this.handlePaymentSuccess(event.data.object as Stripe.Invoice);
        break;
      case 'invoice.payment_failed':
        await this.handlePaymentFailed(event.data.object as Stripe.Invoice);
        break;
      default:
        this.logger.debug(`Unhandled Stripe event type: ${event.type}`);
    }
  }

  private async handleCheckoutComplete(session: Stripe.Checkout.Session) {
    const workspaceId = session.metadata?.workspaceId;
    if (!workspaceId) return;

    this.logger.log(`Checkout completed for workspace ${workspaceId}`);
  }

  private async handleSubscriptionChange(subscription: Stripe.Subscription) {
    const customer = await this.stripe.customers.retrieve(subscription.customer as string);
    if (customer.deleted) return;

    const workspaceId = (customer as Stripe.Customer).metadata?.workspaceId;
    if (!workspaceId) {
      this.logger.warn(`No workspaceId in Stripe customer metadata for ${subscription.customer}`);
      return;
    }

    // Determine plan from Stripe price ID
    const priceId = subscription.items.data[0]?.price?.id;
    const plan = this.getPlanFromPriceId(priceId);

    await this.db
      .update(schema.workspaces)
      .set({
        plan: plan as any,
        stripeSubscriptionId: subscription.id,
        subscriptionStatus: subscription.status as any,
        currentPeriodEnd: new Date(subscription.current_period_end * 1000),
        updatedAt: new Date(),
      })
      .where(eq(schema.workspaces.id, workspaceId));

    this.logger.log(`Workspace ${workspaceId} updated to plan: ${plan}`);
  }

  private async handleSubscriptionCancelled(subscription: Stripe.Subscription) {
    const customer = await this.stripe.customers.retrieve(subscription.customer as string);
    if (customer.deleted) return;
    const workspaceId = (customer as Stripe.Customer).metadata?.workspaceId;
    if (!workspaceId) return;

    await this.db
      .update(schema.workspaces)
      .set({
        plan: 'free',
        subscriptionStatus: 'canceled',
        updatedAt: new Date(),
      })
      .where(eq(schema.workspaces.id, workspaceId));

    this.logger.log(`Workspace ${workspaceId} subscription cancelled → downgraded to free`);
  }

  private async handlePaymentSuccess(invoice: Stripe.Invoice) {
    if (invoice.billing_reason !== 'subscription_cycle') return;

    const customer = await this.stripe.customers.retrieve(invoice.customer as string);
    if (customer.deleted) return;
    const workspaceId = (customer as Stripe.Customer).metadata?.workspaceId;
    if (!workspaceId) return;

    // Find the workspace plan and grant monthly credits
    const [workspace] = await this.db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId))
      .limit(1);

    const credits = PLAN_CREDIT_GRANTS[workspace.plan] ?? 0;
    if (credits > 0) {
      await this.creditsService.resetMonthly(workspaceId, credits);
      this.logger.log(`Granted ${credits} monthly credits to workspace ${workspaceId}`);
    }
  }

  private async handlePaymentFailed(invoice: Stripe.Invoice) {
    const customer = await this.stripe.customers.retrieve(invoice.customer as string);
    if (customer.deleted) return;
    const workspaceId = (customer as Stripe.Customer).metadata?.workspaceId;
    if (!workspaceId) return;

    await this.db
      .update(schema.workspaces)
      .set({ subscriptionStatus: 'past_due', updatedAt: new Date() })
      .where(eq(schema.workspaces.id, workspaceId));

    // TODO: Send payment failed email notification
    this.logger.warn(`Payment failed for workspace ${workspaceId}`);
  }

  private getPlanFromPriceId(priceId?: string): string {
    if (!priceId) return 'free';
    const prices = this.config.get('stripe.prices') as Record<string, string>;
    if (priceId === prices.starterMonthly || priceId === prices.starterYearly) return 'starter';
    if (priceId === prices.proMonthly || priceId === prices.proYearly) return 'pro';
    if (priceId === prices.agencyMonthly || priceId === prices.agencyYearly) return 'agency';
    return 'free';
  }
}
