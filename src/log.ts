// Never write to stdout/stderr from the plugin: it corrupts OpenCode's TUI.
import { appendFileSync } from "node:fs";
import { DATA_DIR, LOG_FILE, privateDir } from "./paths.ts";

export function log(message: string, error?: unknown): void {
  const detail = error === undefined ? "" : ` ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`;
  try {
    privateDir(DATA_DIR);
    appendFileSync(LOG_FILE, `${new Date().toISOString()} ${message}${detail}\n`, { mode: 0o600 });
  } catch {
    // Logging must never break the plugin.
  }
}
