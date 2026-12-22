import { closeSync, openSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { log, LOG_FILE } from "./log.ts";
import type { Lang } from "./state.ts";
import type { Request, Response } from "./tts-worker.ts";

type Pending = { resolve: () => void; reject: (error: Error) => void };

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
  const errors = openSync(LOG_FILE, "a");
  try {
    const child = Bun.spawn([process.execPath, join(import.meta.dir, "tts-worker.ts")], {
      // Keeps a project's bunfig.toml and .env away from the worker.
      cwd: import.meta.dir,
      // Lets OpenCode's own compiled executable act as the `bun` CLI.
      env: { ...process.env, BUN_BE_BUN: "1" },
      stdio: ["ignore", "ignore", errors],
      serialization: "json",
      ipc(message: Response) {
        const request = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) request?.reject(new Error(message.error));
        else request?.resolve();
      },
      onExit(proc, code, signal) {
        if (worker === proc) worker = undefined;
        for (const request of pending.values()) {
          request.reject(new Error(`speech process ended (${signal ?? code}), see ${LOG_FILE}`));
        }
        pending.clear();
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

let previousFile: string | undefined;
let queue: Promise<unknown> = Promise.resolve();

async function synthesize(text: string, voice: string): Promise<string> {
  if (!listVoices().includes(voice)) throw new Error(`Unknown voice "${voice}"`);
  const file = `/tmp/opencode-kokoro-${Date.now()}.wav`;
  const child = (worker ??= startWorker());
  const id = ++nextId;
  child.ref(); // wait for the reply, but never keep the host alive while idle
  try {
    await new Promise<void>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.send({ id, text, voice, file } satisfies Request);
    });
  } catch (error) {
    log("synthesis failed", error);
    throw error;
  } finally {
    pending.delete(id);
    child.unref();
  }
  if (previousFile && previousFile !== file) await unlink(previousFile).catch(() => {});
  previousFile = file;
  return file;
}

/** Writes a .wav file and returns its path. Calls run one at a time. */
export function generateAudio(text: string, voice: string): Promise<string> {
  const result = queue.then(() => synthesize(text, voice));
  queue = result.catch(() => {});
  return result;
}
