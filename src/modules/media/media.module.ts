import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { MediaService } from './media.service';
import { S3Service } from './s3.service';
import { QUEUE_NAMES } from '../../app.module';

@Module({
  imports: [BullModule.registerQueue({ name: QUEUE_NAMES.MEDIA_PROCESS })],
  providers: [MediaService, S3Service],
  exports: [MediaService, S3Service],
})
export class MediaModule {}
