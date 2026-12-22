import { closeSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log.ts";
import { DATA_DIR, privateDir } from "./paths.ts";

export interface Player {
  command: string[];
  /**
   * `stdin`: the audio is piped to the player and never touches the disk.
   * `file`: the player needs a seekable file, which it gets as descriptor 3, already deleted.
   */
  input: "stdin" | "file";
}

const LINUX: Player[] = [
  { command: ["mpv", "--no-video", "--really-quiet", "-"], input: "stdin" },
  { command: ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", "-i", "pipe:0"], input: "stdin" },
  { command: ["aplay", "-q", "-"], input: "stdin" },
];

/** `afplay` cannot read from a pipe. */
const MACOS: Player[] = [{ command: ["afplay", "/dev/fd/3"], input: "file" }];

export function findPlayer(
  platform: NodeJS.Platform = process.platform,
  which: (name: string) => string | null = (name) => Bun.which(name),
): Player | undefined {
  return (platform === "darwin" ? MACOS : LINUX).find((player) => which(player.command[0]!) !== null);
}

const AUDIO_DIR = join(DATA_DIR, "audio");
let count = 0;

/**
 * Returns a read descriptor for the audio whose file no longer has a name, so nothing is left
 * behind however playback ends. The system frees the space when the last descriptor closes.
 */
export function openUnlinked(audio: Uint8Array, dir = AUDIO_DIR): number {
  const file = join(privateDir(dir), `opencode-kokoro-${Date.now()}-${process.pid}-${++count}.wav`);
  writeFileSync(file, audio, { mode: 0o600, flag: "wx" });
  try {
    return openSync(file, "r");
  } finally {
    unlinkSync(file);
  }
}

let current: Bun.Subprocess | undefined;

/** Kills the active playback, if any. */
export function stopAudio(): void {
  current?.kill("SIGKILL");
  current = undefined;
}

/** Starts playback in the background and returns immediately. */
export function playAudio(audio: Uint8Array, player = findPlayer()): Bun.Subprocess {
  if (!player) throw new Error("No audio player found (install mpv, ffplay or aplay)");
  stopAudio();
  const { command, input } = player;
  const options = {
    onExit(proc: Bun.Subprocess, code: number | null, signal: number | null) {
      if (current === proc) current = undefined;
      if (code !== 0 && !signal) log(`${command[0]} exited with code ${code}`);
    },
  };
  let child: Bun.Subprocess;
  if (input === "stdin") {
    child = Bun.spawn(command, { ...options, stdio: [audio, "ignore", "ignore"] });
  } else {
    const fd = openUnlinked(audio);
    try {
      child = Bun.spawn(command, { ...options, stdio: ["ignore", "ignore", "ignore", fd] });
    } finally {
      closeSync(fd); // the player has its own copy
    }
  }
  child.unref();
  current = child;
  return child;
}

export const isPlaying = () => current !== undefined;

// Do not leave audio running after OpenCode exits.
process.once("exit", stopAudio);
