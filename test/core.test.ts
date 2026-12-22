import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toSpeech } from "../src/core.ts";
import { isPlaying, playAudio, playerCommand, stopAudio } from "../src/player.ts";
import { DEFAULT_STATE, loadState, saveState } from "../src/state.ts";
import { isModelLoaded, listVoices } from "../src/tts.ts";

const dir = await mkdtemp(join(tmpdir(), "kokoro-test-"));
afterAll(() => rm(dir, { recursive: true, force: true }));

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

describe("player", () => {
  const only = (name: string) => (candidate: string) => (candidate === name ? name : null);

  test("command per platform with fallbacks", () => {
    expect(playerCommand("a.wav", "darwin", only("afplay"))).toEqual(["afplay", "a.wav"]);
    expect(playerCommand("a.wav", "linux", (name) => name)).toEqual(["mpv", "--no-video", "--really-quiet", "a.wav"]);
    expect(playerCommand("a.wav", "linux", only("ffplay"))).toEqual([
      "ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", "a.wav",
    ]);
    expect(playerCommand("a.wav", "linux", only("aplay"))).toEqual(["aplay", "a.wav"]);
    expect(playerCommand("a.wav", "linux", () => null)).toBeUndefined();
  });

  test("does not block, interrupts the previous playback, and stops", async () => {
    const first = playAudio("unused", ["sleep", "30"]);
    const second = playAudio("unused", ["sleep", "30"]);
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
