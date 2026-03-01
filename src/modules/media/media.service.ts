import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { eq, and, desc } from 'drizzle-orm';
import { DRIZZLE, DrizzleDB } from '@database/database.module';
import * as schema from '@database/schema';
import { S3Service, MediaType } from './s3.service';
import { QUEUE_NAMES } from '../../app.module';

export class RequestUploadDto {
  filename: string;
  mimeType: string;
  mediaType: MediaType;
  fileSize: number;
  projectId?: string;
}

export class ConfirmUploadDto {
  mediaAssetId: string;
}

@Injectable()
export class MediaService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    @InjectQueue(QUEUE_NAMES.MEDIA_PROCESS) private mediaQueue: Queue,
    private s3Service: S3Service,
  ) {}

  // ─── Step 1: Request presigned URL + create pending record ───────────────
  async requestUpload(
    dto: RequestUploadDto,
    userId: string,
    workspaceId: string,
  ) {
    const maxSizeMb = 500;
    if (dto.fileSize > maxSizeMb * 1024 * 1024) {
      throw new BadRequestException(`File size exceeds maximum of ${maxSizeMb}MB`);
    }

    // Get presigned URL from S3
    const { uploadUrl, fields, s3Key, s3Bucket } =
      await this.s3Service.createPresignedUploadUrl({
        workspaceId,
        filename: dto.filename,
        mimeType: dto.mimeType,
        mediaType: dto.mediaType,
        maxSizeMb,
      });

    // Create pending asset record
    const [asset] = await this.db
      .insert(schema.mediaAssets)
      .values({
        workspaceId,
        projectId: dto.projectId,
        uploadedBy: userId,
        type: dto.mediaType,
        filename: dto.filename,
        s3Key,
        s3Bucket,
        sizeBytes: dto.fileSize,
        mimeType: dto.mimeType,
        status: 'pending',
      })
      .returning();

    return {
      mediaAssetId: asset.id,
      uploadUrl,
      fields,
      s3Key,
      expiresIn: 300,
    };
  }

  // ─── Step 2: Confirm upload after client completes S3 PUT ────────────────
  async confirmUpload(mediaAssetId: string, workspaceId: string) {
    const [asset] = await this.db
      .select()
      .from(schema.mediaAssets)
      .where(
        and(
          eq(schema.mediaAssets.id, mediaAssetId),
          eq(schema.mediaAssets.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!asset) throw new NotFoundException('Media asset not found');
    if (asset.status !== 'pending') {
      throw new BadRequestException('Asset is not in pending state');
    }

    // Verify the object actually exists in S3
    const exists = await this.s3Service.objectExists(asset.s3Bucket, asset.s3Key);
    if (!exists) {
      throw new BadRequestException('Upload not found in storage. Please re-upload.');
    }

    const cdnUrl = this.s3Service.getCdnUrl(asset.s3Key);

    // Update asset status
    const [updated] = await this.db
      .update(schema.mediaAssets)
      .set({ status: 'processing', cdnUrl })
      .where(eq(schema.mediaAssets.id, mediaAssetId))
      .returning();

    // Queue for processing (thumbnail, video probe, etc.)
    await this.mediaQueue.add('process-media', {
      mediaAssetId: asset.id,
      s3Key: asset.s3Key,
      s3Bucket: asset.s3Bucket,
      mimeType: asset.mimeType,
      type: asset.type,
    });

    return updated;
  }

  async findAll(workspaceId: string, projectId?: string) {
    const conditions = projectId
      ? and(
          eq(schema.mediaAssets.workspaceId, workspaceId),
          eq(schema.mediaAssets.projectId, projectId),
        )
      : eq(schema.mediaAssets.workspaceId, workspaceId);

    return this.db
      .select()
      .from(schema.mediaAssets)
      .where(conditions)
      .orderBy(desc(schema.mediaAssets.createdAt));
  }

  async findById(id: string, workspaceId: string) {
    const [asset] = await this.db
      .select()
      .from(schema.mediaAssets)
      .where(
        and(
          eq(schema.mediaAssets.id, id),
          eq(schema.mediaAssets.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!asset) throw new NotFoundException('Media asset not found');
    return asset;
  }

  async deleteAsset(id: string, workspaceId: string) {
    const asset = await this.findById(id, workspaceId);

    // Delete from S3
    await this.s3Service.deleteObject(asset.s3Bucket, asset.s3Key);

    // Delete record
    await this.db
      .delete(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, id));

    return { message: 'Asset deleted successfully' };
  }
}
