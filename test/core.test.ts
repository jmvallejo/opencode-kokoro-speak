import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, closeSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toSpeech } from "../src/core.ts";
import { privateDir } from "../src/paths.ts";
import { findPlayer, isPlaying, openUnlinked, playAudio, stopAudio, type Player } from "../src/player.ts";
import { DEFAULT_STATE, loadState, saveState } from "../src/state.ts";
import { isModelLoaded, listVoices } from "../src/tts.ts";

const dir = await mkdtemp(join(tmpdir(), "kokoro-test-"));
afterAll(() => rm(dir, { recursive: true, force: true }));

const mode = (path: string) => statSync(path).mode & 0o777;

describe("state", () => {
  test("defaults, persistence and bad input", async () => {
    const path = join(dir, "nested", "state.json");
    expect(await loadState(path)).toEqual(DEFAULT_STATE);
    await saveState({ enabled: true }, path);
    expect(await Bun.file(path).json()).toEqual({ enabled: true, lang: "en-us", voice: "af_heart" });
    await Bun.write(path, "{ not json");
    expect(await loadState(path)).toEqual(DEFAULT_STATE);
    await Bun.write(path, JSON.stringify({ enabled: "yes", lang: "fr" }));
    expect(await loadState(path)).toEqual(DEFAULT_STATE);
  });
});

describe("voices", () => {
  test("filtered by language without loading the model", () => {
    const us = listVoices("en-us");
    const gb = listVoices("en-gb");
    expect(us).toContain("af_heart");
    expect(us.every((name) => name.startsWith("a"))).toBe(true);
    expect(gb).toContain("bf_emma");
    expect(gb.every((name) => name.startsWith("b"))).toBe(true);
    expect(listVoices()).toHaveLength(us.length + gb.length);
    expect(isModelLoaded()).toBe(false);
  });
});

describe("private files", () => {
  test("folders are tightened to the current user", () => {
    const path = join(dir, "loose");
    mkdirSync(path);
    chmodSync(path, 0o755);
    expect(mode(privateDir(path))).toBe(0o700);
  });

  test("audio on disk has no name by the time it can be read", () => {
    const audioDir = join(dir, "audio");
    const fd = openUnlinked(new TextEncoder().encode("audio bytes"), audioDir);
    expect(readdirSync(audioDir)).toEqual([]);
    expect(mode(audioDir)).toBe(0o700);
    expect(readFileSync(fd, "utf8")).toBe("audio bytes");
    closeSync(fd);
  });
});

describe("player", () => {
  const only = (name: string) => (candidate: string) => (candidate === name ? name : null);
  const audio = new TextEncoder().encode("audio bytes");

  test("picks a player per platform with fallbacks", () => {
    expect(findPlayer("darwin", only("afplay"))).toMatchObject({ input: "file", command: ["afplay", "/dev/fd/3"] });
    expect(findPlayer("linux", (name) => name)?.command[0]).toBe("mpv");
    expect(findPlayer("linux", only("ffplay"))?.command[0]).toBe("ffplay");
    expect(findPlayer("linux", only("aplay"))?.command[0]).toBe("aplay");
    expect(findPlayer("linux", () => null)).toBeUndefined();
  });

  // The child checks that it received exactly the bytes, through each way of passing them.
  for (const [input, source] of [["stdin", "-"], ["file", "/dev/fd/3"]] as const) {
    test(`hands the audio to the player through ${input}`, async () => {
      const command = ["sh", "-c", `test "$(cat ${source})" = "audio bytes"`];
      expect(await playAudio(audio, { command, input }).exited).toBe(0);
    });
  }

  test("does not block, interrupts the previous playback, and stops", async () => {
    const sleeper: Player = { command: ["sleep", "30"], input: "stdin" };
    const first = playAudio(audio, sleeper);
    const second = playAudio(audio, sleeper);
    await first.exited;
    expect(first.signalCode).toBe("SIGKILL");
    expect(second.killed).toBe(false);
    stopAudio();
    await second.exited;
    expect(second.signalCode).toBe("SIGKILL");
    expect(isPlaying()).toBe(false);
  });
});

describe("toSpeech", () => {
  test("strips markup", () => {
    expect(toSpeech("## Done\n- Fixed **`user_id`** in [the file](src/a.ts).\n```ts\nx()\n```\nSee https://x.dev now"))
      .toBe("Done Fixed user_id in the file. See now");
  });

  test("caps length at a sentence boundary", () => {
    const result = toSpeech("This is a sentence. ".repeat(100));
    expect(result.length).toBeLessThanOrEqual(600);
    expect(result.endsWith(".")).toBe(true);
  });
});
