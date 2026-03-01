import { Module } from '@nestjs/common';
import { CreditsService } from './credits.service';
import { CreditsGuard } from './credits.guard';

@Module({
  providers: [CreditsService, CreditsGuard],
  exports: [CreditsService, CreditsGuard],
})
export class CreditsModule {}
