import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import mjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { errorText } from "@/lib/values";

env.allowLocalModels = false;
env.useWasmCache = false;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = { mjs: new URL(mjs, self.location.href).href, wasm: new URL(wasm, self.location.href).href };
  env.backends.onnx.wasm.numThreads = 1;
}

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
