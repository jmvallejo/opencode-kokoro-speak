import { chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Everything the plugin writes besides its settings. Outside the package, so upgrades keep it. */
export const DATA_DIR = join(homedir(), ".cache", "opencode-kokoro");
export const MODEL_DIR = join(DATA_DIR, "models");
export const LOG_FILE = join(DATA_DIR, "plugin.log");

/** Creates a folder only the current user can open, tightening it if it already exists. */
export function privateDir(path: string): string {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
  return path;
}
