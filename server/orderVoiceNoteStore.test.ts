import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  deleteOrderVoiceNote,
  getOrderVoiceNote,
  markOrderVoiceNoteAttached,
  pruneExpiredUnattachedVoiceNotes,
  saveOrderVoiceNote,
} from "./orderVoiceNoteStore";
import { ORDER_VOICE_NOTE_MAX_BYTES } from "../shared/orderVoiceNotes";

test("saved voice notes can be attached to orders and played from storage", async () => {
  const audio = Buffer.from("test audio content");
  const saved = await saveOrderVoiceNote(audio, "audio/webm;codecs=opus");
  try {
    const found = await getOrderVoiceNote(saved.id);
    assert.ok(found);
    assert.equal(found.mimeType, "audio/webm");
    assert.deepEqual(await readFile(found.filePath), audio);

    await markOrderVoiceNoteAttached(saved.id);
    await pruneExpiredUnattachedVoiceNotes(Date.now() + 2 * 24 * 60 * 60 * 1000);
    assert.ok(await getOrderVoiceNote(saved.id), "an order attachment should not be pruned");
  } finally {
    await deleteOrderVoiceNote(saved.id);
  }
});

test("voice note storage rejects unsupported types, empty recordings, and oversized files", async () => {
  await assert.rejects(saveOrderVoiceNote(Buffer.from("audio"), "text/plain"));
  await assert.rejects(saveOrderVoiceNote(Buffer.alloc(0), "audio/webm"));
  await assert.rejects(
    saveOrderVoiceNote(Buffer.alloc(ORDER_VOICE_NOTE_MAX_BYTES + 1), "audio/webm"),
  );
});
