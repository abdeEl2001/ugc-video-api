import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import * as mime from 'mime-types';

const ALLOWED_UPLOAD_TYPES = {
  video: ['video/mp4', 'video/quicktime', 'video/webm', 'video/avi'],
  image: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
  audio: ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4'],
  font: ['font/ttf', 'font/otf', 'application/font-woff', 'application/font-woff2'],
};

export type MediaType = keyof typeof ALLOWED_UPLOAD_TYPES;

@Injectable()
export class S3Service {
  private readonly logger = new Logger(S3Service.name);
  private client: S3Client;

  constructor(private config: ConfigService) {
    this.client = new S3Client({
      region: config.get('aws.region'),
      credentials: {
        accessKeyId: config.get('aws.accessKeyId')!,
        secretAccessKey: config.get('aws.secretAccessKey')!,
      },
      ...(config.get('aws.s3.endpoint')
        ? {
            endpoint: config.get('aws.s3.endpoint'),
            forcePathStyle: config.get<boolean>('aws.s3.forcePathStyle', false),
          }
        : {}),
    });
  }

  // ─── Generate a pre-signed POST URL for direct client-to-S3 upload ─────────
  async createPresignedUploadUrl(options: {
    workspaceId: string;
    filename: string;
    mimeType: string;
    mediaType: MediaType;
    maxSizeMb?: number;
  }) {
    const { workspaceId, filename, mimeType, mediaType } = options;

    // Validate MIME type
    const allowed = ALLOWED_UPLOAD_TYPES[mediaType];
    if (!allowed.includes(mimeType)) {
      throw new Error(`File type ${mimeType} is not allowed for ${mediaType} uploads`);
    }

    const ext = mime.extension(mimeType) || path.extname(filename).replace('.', '');
    const s3Key = `uploads/${workspaceId}/${mediaType}s/${uuidv4()}.${ext}`;
    const bucket = this.config.get<string>('aws.s3.bucketUploads')!;
    const maxBytes = (options.maxSizeMb ?? 500) * 1024 * 1024;

    const { url, fields } = await createPresignedPost(this.client, {
      Bucket: bucket,
      Key: s3Key,
      Conditions: [
        ['content-length-range', 0, maxBytes],
        ['starts-with', '$Content-Type', mimeType.split('/')[0]],
      ],
      Expires: 300, // 5 minutes
    });

    return { uploadUrl: url, fields, s3Key, s3Bucket: bucket };
  }

  // ─── Check if an S3 object exists ──────────────────────────────────────────
  async objectExists(bucket: string, key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return true;
    } catch {
      return false;
    }
  }

  // ─── Get a CloudFront or S3 CDN URL ────────────────────────────────────────
  getCdnUrl(s3Key: string): string {
    const cfDomain = this.config.get<string>('aws.cloudfront.domain');
    if (cfDomain) return `${cfDomain}/${s3Key}`;
    const region = this.config.get('aws.region');
    const bucket = this.config.get('aws.s3.bucketUploads');
    return `https://${bucket}.s3.${region}.amazonaws.com/${s3Key}`;
  }

  // ─── Delete an S3 object ───────────────────────────────────────────────────
  async deleteObject(bucket: string, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    this.logger.log(`Deleted S3 object: ${bucket}/${key}`);
  }
}
