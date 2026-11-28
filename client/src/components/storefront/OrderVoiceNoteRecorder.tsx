import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ORDER_VOICE_NOTE_MAX_BYTES, ORDER_VOICE_NOTE_MAX_SECONDS } from "@shared/orderVoiceNotes";

type RecorderState = "idle" | "recording" | "uploading" | "ready";

export function OrderVoiceNoteRecorder({
  onVoiceNoteIdChange,
  onBusyChange,
}: {
  onVoiceNoteIdChange: (id: string | null) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [state, setState] = useState<RecorderState>("idle");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);

  const updateBusy = (busy: boolean) => {
    busyRef.current = busy;
    onBusyChange(busy);
  };

  const clearPreview = () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    setPreviewUrl(null);
  };

  const stopRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const startRecording = async () => {
    setError("");
    onVoiceNoteIdChange(null);
    updateBusy(true);
    clearPreview();
    setElapsedSeconds(0);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is not supported in this browser.");
      updateBusy(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const preferredTypes = [
        "audio/webm;codecs=opus",
        "audio/ogg;codecs=opus",
        "audio/mp4",
      ];
      const mimeType = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        chunksRef.current = [];
        if (!blob.size) {
          setState("idle");
          updateBusy(false);
          setError("No audio was captured. Please try again.");
          return;
        }
        if (blob.size > ORDER_VOICE_NOTE_MAX_BYTES) {
          setState("idle");
          updateBusy(false);
          setError("This recording is over 4 MB. Please record a shorter note.");
          return;
        }

        const nextPreviewUrl = URL.createObjectURL(blob);
        previewUrlRef.current = nextPreviewUrl;
        setPreviewUrl(nextPreviewUrl);
        setState("uploading");

        const controller = new AbortController();
        uploadAbortRef.current = controller;
        try {
          const response = await fetch("/api/order-voice-notes", {
            method: "POST",
            headers: { "Content-Type": blob.type || "audio/webm" },
            credentials: "include",
            body: blob,
            signal: controller.signal,
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || typeof result.voiceNoteId !== "string") {
            throw new Error(result.message || "Could not save the voice note. Please try again.");
          }
          if (!mountedRef.current) return;
          onVoiceNoteIdChange(result.voiceNoteId);
          setState("ready");
          updateBusy(false);
        } catch (uploadError: any) {
          if (mountedRef.current) {
            onVoiceNoteIdChange(null);
            setState("idle");
            updateBusy(false);
            setError(uploadError?.message || "Could not save the voice note. Please try again.");
          }
        } finally {
          uploadAbortRef.current = null;
        }
      };

      recorder.start();
      startedAtRef.current = Date.now();
      setState("recording");
      timerRef.current = window.setInterval(() => {
        const seconds = Math.min(
          ORDER_VOICE_NOTE_MAX_SECONDS,
          Math.floor((Date.now() - startedAtRef.current) / 1000),
        );
        setElapsedSeconds(seconds);
        if (seconds >= ORDER_VOICE_NOTE_MAX_SECONDS) stopRecording();
      }, 250);
    } catch (recordingError: any) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setState("idle");
      updateBusy(false);
      setError(
        recordingError?.name === "NotAllowedError"
          ? "Allow microphone access to record a voice note."
          : "Could not start recording. Please check your microphone and try again.",
      );
    }
  };

  const removeRecording = () => {
    onVoiceNoteIdChange(null);
    updateBusy(false);
    clearPreview();
    setElapsedSeconds(0);
    setError("");
    setState("idle");
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (recorderRef.current?.state === "recording") {
        recorderRef.current.ondataavailable = null;
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      uploadAbortRef.current?.abort();
      if (busyRef.current) onBusyChange(false);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, [onBusyChange]);

  return (
    <section className="mx-4 mt-3 rounded-2xl border border-[#e6c7a9] bg-white p-4 shadow-[0_3px_10px_rgba(82,39,15,.05)]">
      <div className="flex items-start gap-2.5">
        <Mic aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#7b3a14]" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-[#542813]">
            Voice note <span className="font-normal text-[#80634e]">(optional)</span>
          </h3>
          <p className="mt-1 text-xs text-[#80634e]">Record up to 1 minute for the store.</p>
        </div>
      </div>

      {state === "idle" && (
        <Button
          type="button"
          variant="outline"
          onClick={startRecording}
          className="mt-3 h-9 rounded-full border-[#d9b18e] text-[#7b3a14] hover:bg-[#fff7ed]"
        >
          <Mic className="mr-2 h-4 w-4" />
          Record voice note
        </Button>
      )}
      {state === "recording" && (
        <div className="mt-3 flex items-center gap-3">
          <span className="text-sm font-semibold tabular-nums text-[#7b3a14]" aria-live="polite">
            Recording {String(elapsedSeconds).padStart(2, "0")} / {ORDER_VOICE_NOTE_MAX_SECONDS} sec
          </span>
          <Button
            type="button"
            variant="destructive"
            onClick={stopRecording}
            className="h-9 rounded-full"
            aria-label="Stop voice recording"
          >
            <Square className="mr-2 h-3.5 w-3.5 fill-current" />
            Stop
          </Button>
        </div>
      )}
      {state === "uploading" && (
        <div className="mt-3 flex items-center gap-2 text-sm text-[#7b3a14]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          Saving voice note…
        </div>
      )}
      {state === "ready" && previewUrl && (
        <div className="mt-3 space-y-2">
          <audio controls src={previewUrl} className="h-10 w-full" aria-label="Preview voice note" />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={removeRecording}
            className="h-8 px-2 text-xs text-[#7b3a14] hover:bg-[#fff7ed]"
          >
            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
            Remove voice note
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-red-700" role="alert">{error}</p>}
    </section>
  );
}
