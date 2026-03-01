import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { RenderingController } from './rendering.controller';
import { RenderingService } from './rendering.service';
import { RenderProcessor } from './rendering.processor';
import { CreditsModule } from '../credits/credits.module';
import { ProjectsModule } from '../projects/projects.module';
import { QUEUE_NAMES } from '../../app.module';

@Module({
  imports: [
    BullModule.registerQueue({ name: QUEUE_NAMES.VIDEO_RENDER }),
    CreditsModule,
    ProjectsModule,
  ],
  controllers: [RenderingController],
  providers: [RenderingService, RenderProcessor],
  exports: [RenderingService],
})
export class RenderingModule {}
