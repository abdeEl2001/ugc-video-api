import {
  Injectable,
  Inject,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { eq, and, isNull, desc, sql } from 'drizzle-orm';
import { v4 as uuidv4 } from 'uuid';
import { DRIZZLE, DrizzleDB } from '@database/database.module';
import * as schema from '@database/schema';

export const PLAN_LIMITS = {
  free: { maxProjects: 3 },
  starter: { maxProjects: 20 },
  pro: { maxProjects: -1 },
  agency: { maxProjects: -1 },
} as const;

export class CreateProjectDto {
  name: string;
  config?: Record<string, any>;
  brandKitId?: string;
  aspectRatio?: string;
  resolution?: string;
}

export class UpdateProjectDto {
  name?: string;
  script?: string;
  config?: Record<string, any>;
  brandKitId?: string;
}

@Injectable()
export class ProjectsService {
  constructor(@Inject(DRIZZLE) private db: DrizzleDB) {}

  async create(dto: CreateProjectDto, userId: string, workspaceId: string) {
    // Check project limit based on plan
    const [workspace] = await this.db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId))
      .limit(1);

    const limit = PLAN_LIMITS[workspace.plan as keyof typeof PLAN_LIMITS]?.maxProjects ?? 3;

    if (limit !== -1) {
      const [{ count }] = await this.db
        .select({ count: sql<number>`count(*)` })
        .from(schema.projects)
        .where(
          and(
            eq(schema.projects.workspaceId, workspaceId),
            isNull(schema.projects.deletedAt),
          ),
        );

      if (Number(count) >= limit) {
        throw new ForbiddenException(
          `Project limit reached (${limit}) for ${workspace.plan} plan. Please upgrade to create more projects.`,
        );
      }
    }

    const [project] = await this.db
      .insert(schema.projects)
      .values({
        workspaceId,
        createdBy: userId,
        name: dto.name,
        status: 'draft',
        brandKitId: dto.brandKitId,
        config: {
          aspectRatio: dto.aspectRatio || '9:16',
          resolution: dto.resolution || '1080p',
          fps: 30,
          style: 'ugc',
          ...dto.config,
        },
      })
      .returning();

    // Save initial version
    await this.saveVersion(project.id, userId, project);

    return project;
  }

  async findAll(workspaceId: string, page = 1, limit = 20) {
    const offset = (page - 1) * limit;

    const [projects, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(schema.projects)
        .where(
          and(
            eq(schema.projects.workspaceId, workspaceId),
            isNull(schema.projects.deletedAt),
          ),
        )
        .orderBy(desc(schema.projects.updatedAt))
        .limit(limit)
        .offset(offset),

      this.db
        .select({ total: sql<number>`count(*)` })
        .from(schema.projects)
        .where(
          and(
            eq(schema.projects.workspaceId, workspaceId),
            isNull(schema.projects.deletedAt),
          ),
        ),
    ]);

    return {
      data: projects,
      meta: { total: Number(total), page, limit, pages: Math.ceil(Number(total) / limit) },
    };
  }

  async findById(id: string, workspaceId?: string) {
    const conditions = workspaceId
      ? and(eq(schema.projects.id, id), eq(schema.projects.workspaceId, workspaceId), isNull(schema.projects.deletedAt))
      : and(eq(schema.projects.id, id), isNull(schema.projects.deletedAt));

    const [project] = await this.db
      .select()
      .from(schema.projects)
      .where(conditions)
      .limit(1);

    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  async findByShareToken(shareToken: string) {
    const [project] = await this.db
      .select()
      .from(schema.projects)
      .where(
        and(
          eq(schema.projects.shareToken, shareToken),
          eq(schema.projects.shareEnabled, true),
          isNull(schema.projects.deletedAt),
        ),
      )
      .limit(1);

    if (!project) throw new NotFoundException('Shared project not found or link is disabled');
    return project;
  }

  async update(id: string, dto: UpdateProjectDto, workspaceId: string, userId: string) {
    await this.findById(id, workspaceId); // ensures ownership

    const [updated] = await this.db
      .update(schema.projects)
      .set({ ...dto, updatedAt: new Date() })
      .where(eq(schema.projects.id, id))
      .returning();

    await this.saveVersion(id, userId, updated);
    return updated;
  }

  async softDelete(id: string, workspaceId: string) {
    await this.findById(id, workspaceId);
    await this.db
      .update(schema.projects)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.projects.id, id));

    return { message: 'Project deleted successfully' };
  }

  async duplicate(id: string, workspaceId: string, userId: string) {
    const original = await this.findById(id, workspaceId);
    return this.create(
      {
        name: `${original.name} (Copy)`,
        config: original.config as any,
        brandKitId: original.brandKitId ?? undefined,
      },
      userId,
      workspaceId,
    );
  }

  async toggleShare(id: string, workspaceId: string) {
    const project = await this.findById(id, workspaceId);

    const shareToken = project.shareEnabled
      ? null
      : uuidv4().replace(/-/g, ''); // simple short token

    const [updated] = await this.db
      .update(schema.projects)
      .set({
        shareEnabled: !project.shareEnabled,
        shareToken,
        updatedAt: new Date(),
      })
      .where(eq(schema.projects.id, id))
      .returning();

    return {
      shareEnabled: updated.shareEnabled,
      shareToken: updated.shareToken,
      shareUrl: updated.shareToken ? `/share/${updated.shareToken}` : null,
    };
  }

  async updateStatus(id: string, status: schema.Project['status']) {
    await this.db
      .update(schema.projects)
      .set({ status, updatedAt: new Date() })
      .where(eq(schema.projects.id, id));
  }

  async getScenes(projectId: string) {
    return this.db
      .select()
      .from(schema.projectScenes)
      .where(eq(schema.projectScenes.projectId, projectId))
      .orderBy(schema.projectScenes.orderIndex);
  }

  async getVersions(projectId: string, workspaceId: string) {
    await this.findById(projectId, workspaceId);
    return this.db
      .select()
      .from(schema.projectVersions)
      .where(eq(schema.projectVersions.projectId, projectId))
      .orderBy(desc(schema.projectVersions.version));
  }

  private async saveVersion(
    projectId: string,
    userId: string,
    snapshot: Partial<schema.Project>,
  ) {
    const [lastVersion] = await this.db
      .select({ version: schema.projectVersions.version })
      .from(schema.projectVersions)
      .where(eq(schema.projectVersions.projectId, projectId))
      .orderBy(desc(schema.projectVersions.version))
      .limit(1);

    await this.db.insert(schema.projectVersions).values({
      projectId,
      version: (lastVersion?.version ?? 0) + 1,
      snapshot,
      createdBy: userId,
    });
  }
}
