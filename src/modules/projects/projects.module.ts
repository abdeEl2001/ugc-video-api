import { Module } from '@nestjs/common';
import { ProjectsController, PublicShareController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
  controllers: [ProjectsController, PublicShareController],
  providers: [ProjectsService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
