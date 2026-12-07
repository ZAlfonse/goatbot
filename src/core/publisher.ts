// Public files: GoatBot's S3 bucket behind CloudFront. Each feature owns its own paths; see
// docs/architecture.md for the naming rule.
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export interface Publisher {
  put(path: string, body: string, contentType: string): Promise<void>;
  /** Public URL of a published path. */
  url(path: string): string;
}

export class S3Publisher implements Publisher {
  private bucket: string;
  private publicBaseUrl: string;
  private s3: S3Client;
  constructor(bucket: string, publicBaseUrl: string, s3 = new S3Client({})) {
    this.bucket = bucket;
    this.publicBaseUrl = publicBaseUrl;
    this.s3 = s3;
  }
  async put(path: string, body: string, contentType: string) {
    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: path,
      Body: body,
      ContentType: contentType,
      CacheControl: 'public, max-age=30',
    }));
  }
  url(path: string) {
    return `${this.publicBaseUrl.replace(/\/$/, '')}/${path}`;
  }
}

export class MemoryPublisher implements Publisher {
  files = new Map<string, string>();
  async put(path: string, body: string) {
    this.files.set(path, body);
  }
  url(path: string) {
    return `https://bot.example/${path}`;
  }
}
