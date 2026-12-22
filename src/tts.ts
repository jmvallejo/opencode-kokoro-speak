import { closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log.ts";
import { DATA_DIR, LOG_FILE, privateDir } from "./paths.ts";
import type { Lang } from "./state.ts";
import type { Request, Response } from "./tts-worker.ts";

type Pending = { child: Bun.Subprocess; resolve: (audio: Uint8Array) => void; reject: (error: Error) => void };

const pending = new Map<number, Pending>();
let worker: Bun.Subprocess | undefined;
let nextId = 0;

/** True once the model process exists; nothing is loaded before that. */
export const isModelLoaded = () => worker !== undefined;

export function stopWorker(): void {
  worker?.kill("SIGKILL");
  worker = undefined;
}

process.once("exit", stopWorker);

function startWorker(): Bun.Subprocess {
  privateDir(DATA_DIR);
  const errors = openSync(LOG_FILE, "a", 0o600);
  try {
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "tts-worker.ts")], {
      // Keeps a project's bunfig.toml and .env away from the worker.
      cwd: import.meta.dir,
      // Lets OpenCode's own compiled executable act as the `bun` CLI.
      env: { ...process.env, BUN_BE_BUN: "1" },
      stdio: ["ignore", "ignore", errors],
      serialization: "advanced", // carries the audio bytes
      ipc(message: Response) {
        const request = pending.get(message.id);
        pending.delete(message.id);
        if (message.audio) request?.resolve(message.audio);
        else request?.reject(new Error(message.error ?? "no audio was generated"));
      },
      onExit(proc, code, signal) {
        if (worker === proc) worker = undefined;
        for (const [id, request] of pending) {
          if (request.child !== proc) continue;
          pending.delete(id);
          request.reject(new Error(`speech process ended (${signal ?? code}), see ${LOG_FILE}`));
        }
      },
    });
    return child;
  } finally {
    closeSync(errors);
  }
}

/**
 * `voices` is a getter returning a constant table inside kokoro-js, so it can be
 * read from the prototype without downloading or loading the model.
 */
export function listVoices(langFilter?: Lang): string[] {
  const { KokoroTTS } = require("kokoro-js") as typeof import("kokoro-js");
  const table: object = Object.getOwnPropertyDescriptor(KokoroTTS.prototype, "voices")!.get!.call(undefined);
  const names = Object.keys(table).sort();
  if (!langFilter) return names;
  const prefix = langFilter === "en-us" ? "a" : "b";
  return names.filter((name) => name.startsWith(prefix));
}

let queue: Promise<unknown> = Promise.resolve();

async function synthesize(text: string, voice: string): Promise<Uint8Array> {
  if (!listVoices().includes(voice)) throw new Error(`Unknown voice "${voice}"`);
  const child = (worker ??= startWorker());
  const id = ++nextId;
  child.ref(); // wait for the reply, but never keep the host alive while idle
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      pending.set(id, { child, resolve, reject });
      child.send({ id, text, voice } satisfies Request);
    });
  } catch (error) {
    log("synthesis failed", error);
    throw error;
  } finally {
    pending.delete(id);
    child.unref();
  }
}

/** Returns the speech as .wav bytes; nothing is written to disk. Calls run one at a time. */
export function generateAudio(text: string, voice: string): Promise<Uint8Array> {
  const result = queue.then(() => synthesize(text, voice));
  queue = result.catch(() => {});
  return result;
}
