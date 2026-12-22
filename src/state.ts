import { mkdir, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { log } from "./log.ts";

export type Lang = "en-us" | "en-gb";

export interface State {
  enabled: boolean;
  lang: Lang;
  voice: string;
}

export const DEFAULT_STATE: Readonly<State> = { enabled: false, lang: "en-us", voice: "af_heart" };

export const STATE_FILE = join(homedir(), ".cache", "opencode-kokoro.json");

export const isLang = (value: unknown): value is Lang => value === "en-us" || value === "en-gb";

/** Read on every call so that several OpenCode processes stay in sync. */
export async function loadState(path = STATE_FILE): Promise<State> {
  try {
    const file = Bun.file(path);
    if (!(await file.exists())) return { ...DEFAULT_STATE };
    const raw = (await file.json()) as Partial<State> | null;
    return {
      enabled: typeof raw?.enabled === "boolean" ? raw.enabled : DEFAULT_STATE.enabled,
      lang: isLang(raw?.lang) ? raw.lang : DEFAULT_STATE.lang,
      voice: typeof raw?.voice === "string" ? raw.voice : DEFAULT_STATE.voice,
    };
  } catch (error) {
    log(`could not read ${path}, using defaults`, error);
    return { ...DEFAULT_STATE };
  }
}

export async function saveState(patch: Partial<State>, path = STATE_FILE): Promise<State> {
  const state = { ...(await loadState(path)), ...patch };
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  await Bun.write(temp, `${JSON.stringify(state, null, 2)}\n`);
  await rename(temp, path);
  return state;
}
