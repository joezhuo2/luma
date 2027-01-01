import type { AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import { pipeline } from "@/lib/ai/onnxPipeline";
import { errorText } from "@/lib/values";

let recognizer: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

const load = () => (recognizer ??= pipeline("automatic-speech-recognition", "Xenova/whisper-base.en", { dtype: "q8" }));

self.onmessage = async ({ data: { id, audio } }: MessageEvent<{ id: number; audio: Float32Array | null }>) => {
  try {
    const transcribe = await load();
    if (!audio) return;
    const output = await transcribe(audio, audio.length > 30 * 16_000 ? { chunk_length_s: 30, stride_length_s: 5 } : {});
    self.postMessage({ id, text: (Array.isArray(output) ? output.map((o) => o.text).join(" ") : output.text).trim() });
  } catch (err) {
    recognizer = null;
    if (audio) self.postMessage({ id, error: errorText(err) });
  }
};
