import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { WebhooksController } from './webhooks.controller';
import { RenderingModule } from '../rendering/rendering.module';
import { QUEUE_NAMES } from '../../app.module';

@Module({
  imports: [
    BullModule.registerQueue({ name: QUEUE_NAMES.WEBHOOK }),
    RenderingModule,
  ],
  controllers: [WebhooksController],
})
export class WebhooksModule {}
