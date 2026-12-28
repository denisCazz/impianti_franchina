import fs from "fs/promises";
import path from "path";
import { deleteFromR2, getBufferFromR2, isR2Configured, r2KeyFromPercorso, uploadToR2 } from "./r2";

export function storageRoot() {
  return process.env.STORAGE_ROOT || path.join(process.cwd(), "storage/documenti");
}

export function uploadRoot() {
  return process.env.UPLOAD_ROOT || path.join(process.cwd(), "storage/uploads");
}

export function safeJoin(root: string, relative: string) {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, relative);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    throw new Error("Percorso non valido");
  }
  return resolved;
}

export function resolveStored(percorso: string) {
  if (percorso.startsWith("uploads/")) {
    return safeJoin(uploadRoot(), percorso.slice("uploads/".length));
  }
  if (percorso.startsWith("archivio/")) {
    return safeJoin(storageRoot(), percorso.slice("archivio/".length));
  }
  throw new Error("Percorso non valido");
}

export function mimeFor(filename: string) {
  const ext = path.extname(filename).toLowerCase();
  const table: Record<string, string> = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".txt": "text/plain; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".rtf": "application/rtf",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".p7m": "application/pkcs7-mime",
    ".msg": "application/vnd.ms-outlook",
  };
  return table[ext] || "application/octet-stream";
}

export function inlineKind(filename: string) {
  const ext = path.extname(filename).toLowerCase();
  return [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".txt"].includes(ext);
}

async function walk(dir: string, prefix = ""): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name.startsWith("~$")) continue;
    if (/^(thumbs\.db|desktop\.ini)$/i.test(entry.name)) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full, relative)));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

// All or nothing: with a folder that cannot be read the list is empty, never partial.
async function listFiles(root: string) {
  try {
    return await walk(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error(`Cartella non leggibile: ${root}`, error);
    return [];
  }
}

export async function listArchiveFiles() {
  return listFiles(storageRoot());
}

export async function listUploadFiles() {
  return listFiles(uploadRoot());
}

export function sanitizeFilename(name: string) {
  const base = path.basename(name).replace(/[^\p{L}\p{N}._ ()\-]+/gu, "_").trim();
  return base || "documento";
}

export async function saveStoredFile(
  category: "uploads" | "fatture",
  codice: string,
  originalName: string,
  bytes: Buffer
): Promise<{ percorso: string; storage: "r2" | "local" }> {
  const filename = `${Date.now()}-${sanitizeFilename(originalName)}`;
  const key = `${category}/${codice}/${filename}`;

  if (isR2Configured()) {
    await uploadToR2(key, bytes, mimeFor(originalName));
    return { percorso: `r2/${key}`, storage: "r2" };
  }

  const relativeLocal = category === "fatture" ? `fatture/${codice}/${filename}` : `${codice}/${filename}`;
  const fullPath = safeJoin(uploadRoot(), relativeLocal);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, bytes);
  return { percorso: `uploads/${relativeLocal}`, storage: "local" };
}

export async function readStoredFileBuffer(percorso: string): Promise<Buffer> {
  if (percorso.startsWith("r2/")) {
    return getBufferFromR2(r2KeyFromPercorso(percorso));
  }
  const absolute = resolveStored(percorso);
  return fs.readFile(absolute);
}

export async function deleteStoredFile(percorso: string) {
  if (percorso.startsWith("r2/")) {
    await deleteFromR2(r2KeyFromPercorso(percorso));
    return;
  }
  if (percorso.startsWith("uploads/")) {
    const absolute = resolveStored(percorso);
    await fs.unlink(absolute).catch(() => {});
  }
}
