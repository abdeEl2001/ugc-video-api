import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Inject } from '@nestjs/common';
import { Job } from 'bullmq';
import * as path from 'path';
import * as fs from 'fs/promises';
import { QUEUE_NAMES } from '../../app.module';
import { RenderingService } from './rendering.service';

export interface RenderJobPayload {
  jobId: string;
  projectId: string;
  workspaceId: string;
  scenes: any[];
  voiceoverUrl?: string | null;
  config: {
    resolution: string;
    fps: number;
    format: string;
  };
  creditsUsed: number;
}

@Processor(QUEUE_NAMES.VIDEO_RENDER, {
  concurrency: parseInt(process.env.WORKER_CONCURRENCY_RENDER || '2', 10),
})
export class RenderProcessor extends WorkerHost {
  private readonly logger = new Logger(RenderProcessor.name);

  constructor(private renderingService: RenderingService) {
    super();
  }

  async process(job: Job<RenderJobPayload>) {
    const { jobId, projectId, workspaceId, scenes, voiceoverUrl, config } = job.data;
    const tempDir = path.join(process.env.TEMP_DIR || '/tmp/ugcbuilder', jobId);

    this.logger.log(`Starting render job ${jobId} for project ${projectId}`);

    try {
      // 1. Create temp directory
      await fs.mkdir(tempDir, { recursive: true });
      await job.updateProgress(5);

      // 2. Download assets (S3 keys → local files)
      this.logger.debug(`[${jobId}] Downloading assets...`);
      // TODO: await this.s3Service.downloadAssets(scenes, tempDir);
      await job.updateProgress(20);

      // 3. Download voiceover if present
      if (voiceoverUrl) {
        this.logger.debug(`[${jobId}] Downloading voiceover...`);
        // TODO: await this.s3Service.downloadFile(voiceoverUrl, path.join(tempDir, 'voiceover.mp3'));
      }
      await job.updateProgress(30);

      // 4. Compose video with FFmpeg
      this.logger.debug(`[${jobId}] Composing video with FFmpeg...`);
      const outputPath = path.join(tempDir, `output.${config.format}`);

      await this.composeVideo({
        scenes,
        tempDir,
        outputPath,
        config,
        voiceoverPath: voiceoverUrl ? path.join(tempDir, 'voiceover.mp3') : undefined,
        onProgress: async (percent: number) => {
          // Map FFmpeg 0-100 to job 30-90
          await job.updateProgress(30 + Math.floor(percent * 0.6));
        },
      });

      await job.updateProgress(90);

      // 5. Upload output to S3
      this.logger.debug(`[${jobId}] Uploading output to S3...`);
      const s3Key = `renders/${workspaceId}/${projectId}/${jobId}.${config.format}`;
      // TODO: const outputUrl = await this.s3Service.uploadFile(outputPath, s3Key);
      const outputUrl = `https://cdn.example.com/${s3Key}`; // placeholder

      // 6. Extract thumbnail
      const thumbnailPath = path.join(tempDir, 'thumbnail.jpg');
      // TODO: await this.ffmpegService.extractFrame(outputPath, thumbnailPath, 1);
      // const thumbnailUrl = await this.s3Service.uploadFile(thumbnailPath, `thumbnails/${projectId}.jpg`);
      const thumbnailUrl = `https://cdn.example.com/thumbnails/${projectId}.jpg`; // placeholder

      await job.updateProgress(100);

      // 7. Notify API of completion
      await this.renderingService.handleJobComplete({
        jobId,
        outputUrl,
        thumbnailUrl,
        durationSec: 30, // TODO: get from FFmpeg output
      });

      this.logger.log(`Render job ${jobId} completed successfully`);

    } catch (error) {
      this.logger.error(`Render job ${jobId} failed:`, error);

      // Notify API of failure (triggers credit refund)
      await this.renderingService.handleJobComplete({
        jobId,
        error: error.message,
      });

      // Throw so BullMQ can retry
      throw error;

    } finally {
      // Always clean up temp files
      try {
        await fs.rm(tempDir, { recursive: true, force: true });
      } catch (cleanupError) {
        this.logger.warn(`Failed to clean up temp dir ${tempDir}:`, cleanupError);
      }
    }
  }

  private async composeVideo(options: {
    scenes: any[];
    tempDir: string;
    outputPath: string;
    config: { resolution: string; fps: number; format: string };
    voiceoverPath?: string;
    onProgress: (percent: number) => Promise<void>;
  }) {
    // Placeholder for FFmpeg/Remotion composition logic
    // Real implementation would use fluent-ffmpeg or @remotion/renderer

    /*
    Example with fluent-ffmpeg:
    
    return new Promise((resolve, reject) => {
      const command = ffmpeg();
      
      // Add scene inputs
      for (const scene of options.scenes) {
        command.input(path.join(options.tempDir, scene.videoFile));
      }
      
      // Add voiceover
      if (options.voiceoverPath) {
        command.input(options.voiceoverPath);
      }
      
      command
        .complexFilter([
          // Concat scenes
          `concat=n=${options.scenes.length}:v=1:a=0[v]`,
          // Mix audio if voiceover
          options.voiceoverPath ? '[v][1:a]amix=inputs=2[a]' : null,
        ].filter(Boolean))
        .outputOptions([
          '-map [v]',
          options.voiceoverPath ? '-map [a]' : '-an',
          `-r ${options.config.fps}`,
          '-c:v libx264',
          '-preset fast',
          '-crf 23',
          '-c:a aac',
          '-b:a 128k',
        ])
        .output(options.outputPath)
        .on('progress', (progress) => {
          options.onProgress(progress.percent ?? 0);
        })
        .on('end', resolve)
        .on('error', reject)
        .run();
    });
    */
    
    // Simulate rendering progress for scaffold
    for (let i = 0; i <= 100; i += 10) {
      await options.onProgress(i);
      await new Promise(r => setTimeout(r, 100));
    }
  }
}
