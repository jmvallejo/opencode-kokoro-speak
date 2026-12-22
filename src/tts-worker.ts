// Runs the model in its own process. onnxruntime-node aborts with a C++ exception when a
// Bun process that loaded a model exits normally, so it must never live in OpenCode's
// process, and this one always ends with SIGKILL to skip native teardown.
import { env } from "@huggingface/transformers";
import { KokoroTTS, type GenerateOptions } from "kokoro-js";
import { MODEL_DIR } from "./paths.ts";

env.cacheDir = MODEL_DIR;

export const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";

export interface Request {
  id: number;
  text: string;
  voice: string;
}

export interface Response {
  id: number;
  /** A complete .wav file, held in memory. */
  audio?: Uint8Array;
  error?: string;
}

let model: Promise<KokoroTTS> | undefined;

/** Loads the model on first use and keeps one instance until the process ends. */
function loadModel(): Promise<KokoroTTS> {
  model ??= KokoroTTS.from_pretrained(MODEL_ID, { dtype: "q8", device: "cpu" }).catch((error) => {
    model = undefined; // allow a retry, e.g. after a failed first download
    throw error;
  });
  return model;
}

async function handle({ id, text, voice }: Request): Promise<void> {
  const response: Response = { id };
  try {
    const tts = await loadModel();
    const audio = await tts.generate(text, { voice: voice as GenerateOptions["voice"] });
    response.audio = new Uint8Array(audio.toWav());
  } catch (error) {
    response.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  }
  process.send!(response);
}

if (import.meta.main) {
  process.on("message", (request: Request) => void handle(request));
  process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));
}
