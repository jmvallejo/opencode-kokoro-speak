// One voice at a time across every OpenCode process of this user: whoever holds the floor may
// speak, and anyone may ask the holder to stop.
import { Database } from "bun:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log.ts";
import { DATA_DIR, privateDir } from "./paths.ts";

const POLL_MS = 200;

const stopFile = (dir: string) => join(dir, "stop");

function lastStop(dir: string): string {
  try {
    return readFileSync(stopFile(dir), "utf8");
  } catch {
    return ""; // nobody has asked yet
  }
}

/** Asks whoever holds the floor, in any process, to stop. */
export function stopEveryone(dir = DATA_DIR): void {
  try {
    privateDir(dir);
    writeFileSync(stopFile(dir), `${Date.now()} ${process.pid} ${Math.random()}`, { mode: 0o600 });
  } catch (error) {
    log("could not ask other sessions to stop", error);
  }
}

/**
 * Returns a function that gives the floor back, or nothing if it is taken. `onStop` is called if
 * someone asks for silence in the meantime.
 *
 * The floor is an exclusive SQLite transaction. The system drops its lock when a process dies, so
 * a crash cannot leave everyone else muted.
 */
export function takeFloor(onStop: () => void, dir = DATA_DIR): (() => void) | undefined {
  let lock: Database | undefined;
  try {
    lock = new Database(join(privateDir(dir), "speaking.lock"));
    lock.run("BEGIN EXCLUSIVE");
  } catch (error) {
    lock?.close();
    // Staying silent is better than talking over someone.
    if ((error as { code?: string }).code !== "SQLITE_BUSY") log("could not check whether someone is speaking", error);
    return;
  }
  const before = lastStop(dir);
  const watch = setInterval(() => {
    if (lastStop(dir) !== before) onStop();
  }, POLL_MS);
  watch.unref();
  return () => {
    clearInterval(watch);
    lock.close(); // rolls back, which unlocks; harmless if called again
  };
}
