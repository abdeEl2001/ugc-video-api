import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { WebhookProcessor } from './webhook.processor';
import { CreditsModule } from '../credits/credits.module';
import { QUEUE_NAMES } from '../../app.module';
@Module({
  imports: [BullModule.registerQueue({ name: QUEUE_NAMES.WEBHOOK }), CreditsModule],
  providers: [WebhookProcessor],
})
export class BillingModule {}
