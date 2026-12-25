import crypto from 'crypto';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env.js';
import { Errors } from '../../common/errors.js';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_DOC_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

let s3Client: S3Client | null = null;

function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
      credentials:
        env.S3_ACCESS_KEY && env.S3_SECRET_KEY
          ? { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY }
          : undefined,
    });
  }
  return s3Client;
}

export async function createPresignedUpload(params: {
  purpose: 'PROPERTY_IMAGE' | 'ROOM_IMAGE' | 'OWNER_KYC' | 'PROPERTY_DOCUMENT' | 'USER_AVATAR';
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  ownerScopeId: string;
}) {
  const maxBytes = env.MAX_UPLOAD_FILE_SIZE_MB * 1024 * 1024;
  if (params.fileSizeBytes <= 0 || params.fileSizeBytes > maxBytes) {
    throw Errors.badRequest('FILE_SIZE_INVALID', `File size must be between 1 byte and ${env.MAX_UPLOAD_FILE_SIZE_MB} MB.`);
  }

  const isPublicImage = ['PROPERTY_IMAGE', 'ROOM_IMAGE', 'USER_AVATAR'].includes(params.purpose);
  const allowed = isPublicImage ? ALLOWED_IMAGE_TYPES : ALLOWED_DOC_TYPES;
  if (!allowed.has(params.contentType)) {
    throw Errors.badRequest('MIME_TYPE_NOT_ALLOWED', `Unsupported file type: ${params.contentType}`);
  }

  const safeExt = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60);
  const folder = isPublicImage ? `public/${params.purpose.toLowerCase()}` : `private/${params.purpose.toLowerCase()}`;
  const storageKey = `${folder}/${params.ownerScopeId}/${crypto.randomUUID()}-${safeExt}`;

  const cmd = new PutObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: storageKey,
    ContentType: params.contentType,
  });

  const uploadUrl = await getSignedUrl(getS3Client(), cmd, { expiresIn: 300 });
  const publicUrl =
    isPublicImage && env.S3_PUBLIC_BASE_URL ? `${env.S3_PUBLIC_BASE_URL.replace(/\/$/, '')}/${storageKey}` : null;

  return {
    storageKey,
    uploadUrl,
    publicUrl,
    expiresInSeconds: 300,
    visibility: isPublicImage ? 'PUBLIC' : 'PRIVATE',
  };
}

export async function createPresignedPrivateRead(storageKey: string) {
  if (!storageKey.startsWith('private/')) {
    throw Errors.badRequest('INVALID_STORAGE_KEY', 'Only private document keys can use signed read URLs.');
  }
  const cmd = new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: storageKey });
  const downloadUrl = await getSignedUrl(getS3Client(), cmd, { expiresIn: 300 });
  return { downloadUrl, expiresInSeconds: 300 };
}
