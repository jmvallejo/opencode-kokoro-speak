import { log } from "./log.ts";

export function playerCommand(
  file: string,
  platform: NodeJS.Platform = process.platform,
  which: (name: string) => string | null = (name) => Bun.which(name),
): string[] | undefined {
  const candidates =
    platform === "darwin"
      ? [["afplay", file]]
      : [
          ["mpv", "--no-video", "--really-quiet", file],
          ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", file],
          ["aplay", file],
        ];
  return candidates.find((command) => which(command[0]!) !== null);
}

let current: Bun.Subprocess | undefined;

/** Kills the active playback, if any. */
export function stopAudio(): void {
  current?.kill("SIGKILL");
  current = undefined;
}

/** Starts playback in the background and returns immediately. */
export function playAudio(file: string, command = playerCommand(file)): Bun.Subprocess {
  if (!command) throw new Error("No audio player found (install mpv, ffplay or aplay)");
  stopAudio();
  const child = Bun.spawn(command, {
    stdio: ["ignore", "ignore", "ignore"],
    onExit(proc, code, signal) {
      if (current === proc) current = undefined;
      if (code !== 0 && !signal) log(`${command[0]} exited with code ${code}`);
    },
  });
  child.unref();
  current = child;
  return child;
}

export const isPlaying = () => current !== undefined;

// Do not leave audio running after OpenCode exits.
process.once("exit", stopAudio);
