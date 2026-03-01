import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { ProjectsService, CreateProjectDto, UpdateProjectDto } from './projects.service';
import { JwtAuthGuard } from '../auth/guards/auth.guards';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser, Roles } from '../auth/decorators/auth.decorators';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { Public } from '../auth/decorators/auth.decorators';

@ApiTags('projects')
@ApiBearerAuth()
@Controller({ path: 'projects', version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProjectsController {
  constructor(private projectsService: ProjectsService) {}

  @Get()
  @ApiOperation({ summary: 'List all projects in the current workspace' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findAll(
    @CurrentUser() user: JwtPayload,
    @Query('page') page = 1,
    @Query('limit') limit = 20,
  ) {
    return this.projectsService.findAll(user.wsId, +page, +limit);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Roles('editor', 'admin', 'owner')
  @ApiOperation({ summary: 'Create a new video project' })
  create(@Body() dto: CreateProjectDto, @CurrentUser() user: JwtPayload) {
    return this.projectsService.create(dto, user.sub, user.wsId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a project by ID' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.projectsService.findById(id, user.wsId);
  }

  @Patch(':id')
  @Roles('editor', 'admin', 'owner')
  @ApiOperation({ summary: 'Update a project' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.projectsService.update(id, dto, user.wsId, user.sub);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @Roles('editor', 'admin', 'owner')
  @ApiOperation({ summary: 'Soft-delete a project' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.projectsService.softDelete(id, user.wsId);
  }

  @Post(':id/duplicate')
  @Roles('editor', 'admin', 'owner')
  @ApiOperation({ summary: 'Duplicate a project' })
  duplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.projectsService.duplicate(id, user.wsId, user.sub);
  }

  @Post(':id/share/toggle')
  @Roles('admin', 'owner')
  @ApiOperation({ summary: 'Toggle public share link for a project' })
  toggleShare(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.projectsService.toggleShare(id, user.wsId);
  }

  @Get(':id/versions')
  @ApiOperation({ summary: 'Get project version history' })
  getVersions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.projectsService.getVersions(id, user.wsId);
  }
}

// ── Public share route (no auth) ──────────────────────────────────────────────
@ApiTags('projects')
@Controller({ path: 'share', version: '1' })
export class PublicShareController {
  constructor(private projectsService: ProjectsService) {}

  @Public()
  @Get(':shareToken')
  @ApiOperation({ summary: 'View a shared project (public, no auth required)' })
  getShared(@Param('shareToken') shareToken: string) {
    return this.projectsService.findByShareToken(shareToken);
  }
}
