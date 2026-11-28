import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import { ORDER_VOICE_NOTE_MAX_BYTES } from "../shared/orderVoiceNotes";
const ORDER_VOICE_NOTE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const VOICE_NOTE_DIRECTORY = path.resolve("uploads/order-voice-notes");

const AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
};

type VoiceNoteMetadata = {
  mimeType: string;
  createdAt: string;
  attachedToOrder: boolean;
};

export function normalizeVoiceNoteMimeType(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const mimeType = value.split(";", 1)[0].trim().toLowerCase();
  return Object.hasOwn(AUDIO_EXTENSIONS, mimeType) ? mimeType : null;
}

function isValidVoiceNoteId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

function pathsFor(id: string, mimeType: string) {
  const extension = AUDIO_EXTENSIONS[mimeType];
  return {
    audio: path.join(VOICE_NOTE_DIRECTORY, `${id}.${extension}`),
    metadata: path.join(VOICE_NOTE_DIRECTORY, `${id}.json`),
  };
}

export async function pruneExpiredUnattachedVoiceNotes(now = Date.now()): Promise<void> {
  let files: string[];
  try {
    files = await fs.readdir(VOICE_NOTE_DIRECTORY);
  } catch (error: any) {
    if (error?.code === "ENOENT") return;
    throw error;
  }

  await Promise.all(files.filter((file) => file.endsWith(".json")).map(async (file) => {
    const metadataPath = path.join(VOICE_NOTE_DIRECTORY, file);
    try {
      const metadata = JSON.parse(await fs.readFile(metadataPath, "utf8")) as VoiceNoteMetadata;
      const createdAt = Date.parse(metadata.createdAt);
      if (metadata.attachedToOrder || !Number.isFinite(createdAt) || now - createdAt < ORDER_VOICE_NOTE_MAX_AGE_MS) {
        return;
      }
      const id = file.slice(0, -".json".length);
      if (!isValidVoiceNoteId(id)) return;
      const mimeType = normalizeVoiceNoteMimeType(metadata.mimeType);
      if (!mimeType) return;
      const { audio } = pathsFor(id, mimeType);
      await Promise.all([fs.rm(audio, { force: true }), fs.rm(metadataPath, { force: true })]);
    } catch {
      // Leave unreadable metadata for inspection rather than deleting unknown files.
    }
  }));
}

export async function saveOrderVoiceNote(
  data: Buffer,
  contentType: unknown,
): Promise<{ id: string; mimeType: string }> {
  const mimeType = normalizeVoiceNoteMimeType(contentType);
  if (!mimeType) {
    throw new Error("Use a supported audio recording format.");
  }
  if (data.length === 0) {
    throw new Error("The voice recording is empty.");
  }
  if (data.length > ORDER_VOICE_NOTE_MAX_BYTES) {
    throw new Error("The voice recording is too large. Please keep it under 4 MB.");
  }

  await fs.mkdir(VOICE_NOTE_DIRECTORY, { recursive: true });
  await pruneExpiredUnattachedVoiceNotes();

  const id = randomUUID();
  const { audio, metadata } = pathsFor(id, mimeType);
  const details: VoiceNoteMetadata = {
    mimeType,
    createdAt: new Date().toISOString(),
    attachedToOrder: false,
  };

  try {
    await fs.writeFile(audio, data, { flag: "wx" });
    await fs.writeFile(metadata, JSON.stringify(details), { flag: "wx" });
  } catch (error) {
    await Promise.all([fs.rm(audio, { force: true }), fs.rm(metadata, { force: true })]);
    throw error;
  }
  return { id, mimeType };
}

export async function getOrderVoiceNote(id: string): Promise<{
  filePath: string;
  mimeType: string;
} | null> {
  if (!isValidVoiceNoteId(id)) return null;
  try {
    const metadataPath = path.join(VOICE_NOTE_DIRECTORY, `${id}.json`);
    const metadata = JSON.parse(await fs.readFile(metadataPath, "utf8")) as VoiceNoteMetadata;
    const mimeType = normalizeVoiceNoteMimeType(metadata.mimeType);
    if (!mimeType) return null;
    const { audio } = pathsFor(id, mimeType);
    await fs.access(audio);
    return { filePath: audio, mimeType };
  } catch {
    return null;
  }
}

export async function markOrderVoiceNoteAttached(id: string): Promise<void> {
  if (!isValidVoiceNoteId(id)) return;
  const metadataPath = path.join(VOICE_NOTE_DIRECTORY, `${id}.json`);
  const metadata = JSON.parse(await fs.readFile(metadataPath, "utf8")) as VoiceNoteMetadata;
  metadata.attachedToOrder = true;
  await fs.writeFile(metadataPath, JSON.stringify(metadata));
}

export async function deleteOrderVoiceNote(id: string): Promise<void> {
  if (!isValidVoiceNoteId(id)) return;
  const metadataPath = path.join(VOICE_NOTE_DIRECTORY, `${id}.json`);
  let mimeType: string | null = null;
  try {
    const metadata = JSON.parse(await fs.readFile(metadataPath, "utf8")) as VoiceNoteMetadata;
    mimeType = normalizeVoiceNoteMimeType(metadata.mimeType);
  } catch {
    // Still remove the metadata file below.
  }
  const removals = [fs.rm(metadataPath, { force: true })];
  if (mimeType) removals.push(fs.rm(pathsFor(id, mimeType).audio, { force: true }));
  await Promise.all(removals);
}
