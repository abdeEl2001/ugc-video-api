import {
  Injectable,
  Inject,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { eq, and, desc } from 'drizzle-orm';
import { DRIZZLE, DrizzleDB } from '@database/database.module';
import * as schema from '@database/schema';
import { CreditsService, CREDIT_COSTS } from '../credits/credits.service';
import { ProjectsService } from '../projects/projects.service';
import { QUEUE_NAMES } from '../../app.module';

export const PLAN_PRIORITY = {
  free: 10,
  starter: 7,
  pro: 3,
  agency: 1,
} as const;

export interface SubmitRenderDto {
  projectId: string;
  resolution?: '720p' | '1080p' | '4k';
  format?: 'mp4' | 'mov';
}

export interface RenderCompleteDto {
  jobId: string;
  outputUrl?: string;
  thumbnailUrl?: string;
  durationSec?: number;
  error?: string;
}

@Injectable()
export class RenderingService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    @InjectQueue(QUEUE_NAMES.VIDEO_RENDER) private renderQueue: Queue,
    private creditsService: CreditsService,
    private projectsService: ProjectsService,
  ) {}

  async submitRender(dto: SubmitRenderDto, userId: string, workspaceId: string, plan: string) {
    const project = await this.projectsService.findById(dto.projectId, workspaceId);

    const resolution = dto.resolution || '1080p';
    const costKey = `VIDEO_RENDER_${resolution.replace('p', '').toUpperCase()}` as keyof typeof CREDIT_COSTS;
    const creditCost = CREDIT_COSTS[costKey] ?? CREDIT_COSTS.VIDEO_RENDER_HD;

    // Guard: check balance BEFORE creating any records
    await this.creditsService.guard(workspaceId, creditCost);

    // Create render job record
    const [job] = await this.db
      .insert(schema.renderJobs)
      .values({
        projectId: project.id,
        workspaceId,
        createdBy: userId,
        status: 'queued',
        creditsUsed: creditCost,
        renderConfig: { resolution, fps: 30, format: dto.format || 'mp4' },
        priority: PLAN_PRIORITY[plan as keyof typeof PLAN_PRIORITY] ?? 5,
      })
      .returning();

    // Atomic credit reservation
    await this.creditsService.reserve(
      workspaceId,
      job.id,
      creditCost,
      `Video render: ${project.name}`,
    );

    // Build full job payload for worker
    const scenes = await this.projectsService.getScenes(project.id);

    const bullJob = await this.renderQueue.add(
      'render',
      {
        jobId: job.id,
        projectId: project.id,
        workspaceId,
        scenes,
        voiceoverUrl: project.voiceoverUrl,
        outputUrl: project.outputUrl,
        config: job.renderConfig,
        creditsUsed: creditCost,
      },
      {
        priority: job.priority,
        jobId: job.id, // deterministic ID for deduplication
        attempts: 3,
        backoff: { type: 'exponential', delay: 15_000 },
      },
    );

    // Update with BullMQ job ID
    await this.db
      .update(schema.renderJobs)
      .set({ queueJobId: String(bullJob.id) })
      .where(eq(schema.renderJobs.id, job.id));

    // Update project status
    await this.projectsService.updateStatus(project.id, 'rendering');

    return { jobId: job.id, status: 'queued', creditCost };
  }

  async getJobStatus(jobId: string, workspaceId: string) {
    const [job] = await this.db
      .select()
      .from(schema.renderJobs)
      .where(and(eq(schema.renderJobs.id, jobId), eq(schema.renderJobs.workspaceId, workspaceId)))
      .limit(1);

    if (!job) throw new NotFoundException('Render job not found');
    return job;
  }

  async getProjectRenders(projectId: string, workspaceId: string) {
    return this.db
      .select()
      .from(schema.renderJobs)
      .where(
        and(
          eq(schema.renderJobs.projectId, projectId),
          eq(schema.renderJobs.workspaceId, workspaceId),
        ),
      )
      .orderBy(desc(schema.renderJobs.createdAt));
  }

  // Called by the render worker (via internal webhook)
  async handleJobComplete(payload: RenderCompleteDto) {
    const [job] = await this.db
      .select()
      .from(schema.renderJobs)
      .where(eq(schema.renderJobs.id, payload.jobId))
      .limit(1);

    if (!job) return;

    if (payload.error) {
      // Job failed — refund credits
      await this.db
        .update(schema.renderJobs)
        .set({
          status: 'failed',
          errorMessage: payload.error,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.renderJobs.id, payload.jobId));

      await this.creditsService.refund(
        job.workspaceId,
        job.creditsUsed,
        `Render failed: ${payload.jobId}`,
        job.id,
      );

      await this.projectsService.updateStatus(job.projectId, 'failed');
    } else {
      // Job succeeded
      await this.db
        .update(schema.renderJobs)
        .set({
          status: 'done',
          outputUrl: payload.outputUrl,
          thumbnailUrl: payload.thumbnailUrl,
          creditsConfirmed: true,
          completedAt: new Date(),
          progress: 100,
          updatedAt: new Date(),
        })
        .where(eq(schema.renderJobs.id, payload.jobId));

      // Update project with final output
      await this.db
        .update(schema.projects)
        .set({
          status: 'rendered',
          outputUrl: payload.outputUrl,
          thumbnailUrl: payload.thumbnailUrl,
          durationSec: payload.durationSec,
          updatedAt: new Date(),
        })
        .where(eq(schema.projects.id, job.projectId));
    }
  }
}
