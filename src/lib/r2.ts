import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const globalForR2 = globalThis as unknown as { r2Client?: S3Client };

function r2Config() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const bucket = process.env.R2_BUCKET?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const endpoint =
    process.env.R2_ENDPOINT?.trim() ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");

  // Optional folder inside the bucket, so several apps can share one bucket.
  const prefix = (process.env.R2_PREFIX?.trim() || "").replace(/^\/+|\/+$/g, "");

  if (!bucket || !accessKeyId || !secretAccessKey || !endpoint) return null;
  return { bucket, accessKeyId, secretAccessKey, endpoint, prefix };
}

export function isR2Configured() {
  return r2Config() !== null;
}

function getClient() {
  const cfg = r2Config();
  if (!cfg) throw new Error("Cloudflare R2 non configurato");
  if (!globalForR2.r2Client) {
    globalForR2.r2Client = new S3Client({
      region: "auto",
      endpoint: cfg.endpoint,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }
  return { client: globalForR2.r2Client, bucket: cfg.bucket, prefix: cfg.prefix };
}

function fullKey(prefix: string, key: string) {
  return prefix ? `${prefix}/${key}` : key;
}

export function r2KeyFromPercorso(percorso: string) {
  if (!percorso.startsWith("r2/")) throw new Error("Percorso R2 non valido");
  return percorso.slice("r2/".length);
}

export async function uploadToR2(key: string, body: Buffer, contentType: string) {
  const { client, bucket, prefix } = getClient();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: fullKey(prefix, key),
      Body: body,
      ContentType: contentType,
    })
  );
}

export async function getFromR2(key: string) {
  const { client, bucket, prefix } = getClient();
  const response = await client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: fullKey(prefix, key),
    })
  );
  return response;
}

export async function getBufferFromR2(key: string): Promise<Buffer> {
  const response = await getFromR2(key);
  if (!response.Body) throw new Error("Oggetto R2 vuoto");
  const bytes = await response.Body.transformToByteArray();
  return Buffer.from(bytes);
}

export async function headR2(key: string) {
  const { client, bucket, prefix } = getClient();
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: fullKey(prefix, key) }));
    return true;
  } catch {
    return false;
  }
}

export async function deleteFromR2(key: string) {
  const { client, bucket, prefix } = getClient();
  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: fullKey(prefix, key),
    })
  );
}
