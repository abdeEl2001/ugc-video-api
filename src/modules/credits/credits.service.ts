import {
  Injectable,
  Inject,
  PaymentRequiredException,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DRIZZLE, DrizzleDB } from '@database/database.module';
import * as schema from '@database/schema';

export const CREDIT_COSTS = {
  SCRIPT_GENERATION: 2,
  SCRIPT_REFINEMENT: 1,
  VOICEOVER_PER_MIN: 5,
  IMAGE_GENERATION: 3,
  VIDEO_RENDER_SD: 10,   // 720p
  VIDEO_RENDER_HD: 20,   // 1080p
  VIDEO_RENDER_4K: 50,   // 4K
} as const;

export type CreditOperation = keyof typeof CREDIT_COSTS;

@Injectable()
export class CreditsService {
  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  // ─── Get current balance ──────────────────────────────────────────────────
  async getBalance(workspaceId: string): Promise<number> {
    const [workspace] = await this.db
      .select({ creditBalance: schema.workspaces.creditBalance })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId))
      .limit(1);

    return workspace?.creditBalance ?? 0;
  }

  // ─── Guard: throw if insufficient ─────────────────────────────────────────
  async guard(workspaceId: string, cost: number): Promise<void> {
    const balance = await this.getBalance(workspaceId);
    if (balance < cost) {
      throw new PaymentRequiredException(
        `Insufficient credits. Required: ${cost}, Available: ${balance}. Please upgrade your plan or purchase more credits.`,
      );
    }
  }

  // ─── Atomic reserve (PostgreSQL-level, prevents race conditions) ──────────
  async reserve(
    workspaceId: string,
    referenceId: string,
    cost: number,
    description?: string,
  ): Promise<number> {
    return this.db.transaction(async (trx) => {
      // Atomic decrement with optimistic locking
      const [updated] = await trx
        .update(schema.workspaces)
        .set({
          creditBalance: sql`${schema.workspaces.creditBalance} - ${cost}`,
        })
        .where(
          sql`${schema.workspaces.id} = ${workspaceId} AND ${schema.workspaces.creditBalance} >= ${cost}`,
        )
        .returning({ creditBalance: schema.workspaces.creditBalance });

      if (!updated) {
        const balance = await this.getBalance(workspaceId);
        throw new PaymentRequiredException(
          `Insufficient credits. Required: ${cost}, Available: ${balance}`,
        );
      }

      // Record the transaction
      await trx.insert(schema.creditTransactions).values({
        workspaceId,
        type: 'deduction',
        amount: -cost,
        balanceAfter: updated.creditBalance,
        referenceId,
        description: description ?? `Credit reservation for ${referenceId}`,
      });

      return updated.creditBalance;
    });
  }

  // ─── Refund credits (on job failure) ──────────────────────────────────────
  async refund(
    workspaceId: string,
    amount: number,
    reason: string,
    referenceId?: string,
  ): Promise<number> {
    return this.db.transaction(async (trx) => {
      const [updated] = await trx
        .update(schema.workspaces)
        .set({
          creditBalance: sql`${schema.workspaces.creditBalance} + ${amount}`,
        })
        .where(eq(schema.workspaces.id, workspaceId))
        .returning({ creditBalance: schema.workspaces.creditBalance });

      await trx.insert(schema.creditTransactions).values({
        workspaceId,
        type: 'refund',
        amount: +amount,
        balanceAfter: updated.creditBalance,
        referenceId,
        description: reason,
      });

      return updated.creditBalance;
    });
  }

  // ─── Grant credits (subscription renewal, bonus) ──────────────────────────
  async grant(
    workspaceId: string,
    amount: number,
    type: 'subscription_grant' | 'purchase' | 'bonus',
    description?: string,
    userId?: string,
  ): Promise<number> {
    return this.db.transaction(async (trx) => {
      const [updated] = await trx
        .update(schema.workspaces)
        .set({
          creditBalance: sql`${schema.workspaces.creditBalance} + ${amount}`,
        })
        .where(eq(schema.workspaces.id, workspaceId))
        .returning({ creditBalance: schema.workspaces.creditBalance });

      await trx.insert(schema.creditTransactions).values({
        workspaceId,
        userId,
        type,
        amount: +amount,
        balanceAfter: updated.creditBalance,
        description: description ?? `${type}: ${amount} credits`,
      });

      return updated.creditBalance;
    });
  }

  // ─── Monthly credit reset (replaces balance, does not add) ───────────────
  async resetMonthly(workspaceId: string, planCredits: number): Promise<void> {
    await this.db.transaction(async (trx) => {
      await trx
        .update(schema.workspaces)
        .set({ creditBalance: planCredits })
        .where(eq(schema.workspaces.id, workspaceId));

      await trx.insert(schema.creditTransactions).values({
        workspaceId,
        type: 'subscription_grant',
        amount: planCredits,
        balanceAfter: planCredits,
        description: `Monthly credit reset: ${planCredits} credits`,
      });
    });
  }

  // ─── Transaction history ──────────────────────────────────────────────────
  async getTransactions(workspaceId: string, limit = 50, offset = 0) {
    return this.db
      .select()
      .from(schema.creditTransactions)
      .where(eq(schema.creditTransactions.workspaceId, workspaceId))
      .orderBy(sql`${schema.creditTransactions.createdAt} DESC`)
      .limit(limit)
      .offset(offset);
  }
}
