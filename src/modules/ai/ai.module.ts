import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { QUEUE_NAMES } from '../../app.module';

@Module({
  imports: [BullModule.registerQueue({ name: QUEUE_NAMES.AI_GENERATION })],
})
export class AiModule {}
