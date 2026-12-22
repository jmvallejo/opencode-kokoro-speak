// Never write to stdout/stderr from the plugin: it corrupts OpenCode's TUI.
import { appendFileSync } from "node:fs";

export const LOG_FILE = "/tmp/kokoro-speak.log";

export function log(message: string, error?: unknown): void {
  const detail = error === undefined ? "" : ` ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`;
  try {
    appendFileSync(LOG_FILE, `${new Date().toISOString()} ${message}${detail}\n`);
  } catch {
    // Logging must never break the plugin.
  }
}
