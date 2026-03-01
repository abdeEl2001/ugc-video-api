import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { RenderingService, SubmitRenderDto } from './rendering.service';
import { JwtAuthGuard } from '../auth/guards/auth.guards';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreditsGuard } from '../credits/credits.guard';
import { CurrentUser, Roles, RequireCredits } from '../auth/decorators/auth.decorators';
import { JwtPayload } from '../auth/strategies/jwt.strategy';

@ApiTags('rendering')
@ApiBearerAuth()
@Controller({ path: 'render', version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
export class RenderingController {
  constructor(private renderingService: RenderingService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @Roles('editor', 'admin', 'owner')
  @RequireCredits(20) // HD render default — guard checks at route level
  @UseGuards(CreditsGuard)
  @ApiOperation({ summary: 'Submit a video render job' })
  submitRender(@Body() dto: SubmitRenderDto, @CurrentUser() user: JwtPayload) {
    return this.renderingService.submitRender(dto, user.sub, user.wsId, user.plan);
  }

  @Get(':jobId/status')
  @ApiOperation({ summary: 'Get render job status and progress' })
  getStatus(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.renderingService.getJobStatus(jobId, user.wsId);
  }
}
