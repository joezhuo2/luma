import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/values";

const RATE = 16_000;
const MAX_SECONDS = 300;
const KEEP_MODEL_MS = 90_000;
const SILENCE = 0.004;

let worker: Worker | null = null;
let nextId = 0;
let retire: number | undefined;
const waiting = new Map<number, { resolve: (text: string) => void; reject: (e: Error) => void }>();

function drop(error?: Error) {
  window.clearTimeout(retire);
  worker?.terminate();
  worker = null;
  for (const job of waiting.values()) job.reject(error ?? new Error("Stopped"));
  waiting.clear();
}

function rest() {
  window.clearTimeout(retire);
  retire = window.setTimeout(() => (waiting.size ? rest() : drop()), KEEP_MODEL_MS);
}

function wake(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./voiceWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; text?: string; error?: string }>) => {
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error === undefined) job?.resolve(data.text ?? "");
      else job?.reject(new Error(data.error));
    };
    worker.onerror = (event) => drop(new Error(event.message || "The speech model could not start"));
  }
  rest();
  return worker;
}

/** Whisper writes these for silence and noise. */
export const cleanTranscript = (text: string) => text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, " ").replace(/\s+/g, " ").trim();

function transcribe(audio: Float32Array): Promise<string> {
  const id = ++nextId;
  return new Promise<string>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    wake().postMessage({ id, audio }, [audio.buffer]);
  }).then(cleanTranscript);
}

async function toSamples(blob: Blob): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, RATE);
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  const mono = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
  const source = mono.createBufferSource();
  source.buffer = decoded;
  source.connect(mono.destination);
  source.start();
  return (await mono.startRendering()).getChannelData(0).slice();
}

export const isSilent = (audio: Float32Array) => audio.every((v) => Math.abs(v) < SILENCE);

export const transcribeSamples = async (audio: Float32Array): Promise<string> => (isSilent(audio) ? "" : transcribe(audio));

export function explain(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError") return "Windows or Luna blocked the microphone. Allow it in Settings, Privacy, Microphone.";
  if (name === "NotFoundError") return "No microphone was found";
  if (name === "NotReadableError") return "Another app is using the microphone";
  if (err instanceof TypeError || /fetch|network/i.test(String(err))) return "The speech model could not be downloaded. Check your connection and try again.";
  return errorText(err);
}

export interface Recording {
  text: Promise<string>;
  stop: () => void;
  cancel: () => void;
}

export async function record(onWriting: () => void = () => undefined): Promise<Recording> {
  if (!navigator.mediaDevices) throw new Error("This page cannot use a microphone");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });
  const recorder = new MediaRecorder(stream);
  const parts: Blob[] = [];
  const stop = () => void (recorder.state !== "inactive" && recorder.stop());
  const limit = window.setTimeout(stop, MAX_SECONDS * 1000);
  const release = () => {
    window.clearTimeout(limit);
    stream.getTracks().forEach((t) => t.stop());
  };
  recorder.ondataavailable = (e) => void parts.push(e.data);
  const text = new Promise<string>((resolve, reject) => {
    recorder.onstop = async () => {
      release();
      onWriting();
      try {
        const audio = await toSamples(new Blob(parts, { type: recorder.mimeType }));
        resolve(await transcribeSamples(audio));
      } catch (err) {
        reject(err);
      }
    };
  });
  text.catch(() => undefined);
  recorder.start();
  wake().postMessage({ id: 0, audio: null });
  return {
    text,
    stop,
    cancel: () => {
      recorder.ondataavailable = recorder.onstop = null;
      stop();
      release();
    },
  };
}

export type VoicePhase = "off" | "starting" | "listening" | "writing";

/** Records, then turns the speech into text on this computer. The model (about 80 MB) downloads on first use. */
export function useVoice(onText: (text: string) => void, onError: (message: string) => void) {
  const [phase, setPhase] = useState<VoicePhase>("off");
  const recording = useRef<Recording | null>(null);
  const turn = useRef(0);
  const latest = useRef({ onText, onError });
  latest.current = { onText, onError };

  const cancel = useCallback(() => {
    turn.current++;
    recording.current?.cancel();
    recording.current = null;
    setPhase("off");
  }, []);
  useEffect(() => cancel, [cancel]);

  const start = useCallback(async () => {
    const mine = ++turn.current;
    const fail = (err: unknown) => {
      if (turn.current !== mine) return;
      setPhase("off");
      latest.current.onError(explain(err));
    };
    setPhase("starting");
    try {
      const mic = await record(() => {
        recording.current = null;
        if (turn.current === mine) setPhase("writing");
      });
      if (turn.current !== mine) return mic.cancel();
      recording.current = mic;
      setPhase("listening");
      const text = await mic.text;
      if (turn.current !== mine) return;
      setPhase("off");
      if (text) latest.current.onText(text);
      else latest.current.onError("Nothing was heard");
    } catch (err) {
      fail(err);
    }
  }, []);

  const toggle = useCallback(() => {
    if (recording.current) recording.current.stop();
    else if (phase === "off") void start();
    else cancel();
  }, [phase, start, cancel]);

  return { phase, toggle, cancel };
}

export const VOICE_LABEL: Record<VoicePhase, string> = {
  off: "Talk",
  starting: "Starting the microphone",
  listening: "Stop and write it down",
  writing: "Writing it down. Click to stop",
};
