import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionMessageInfo } from "@opencode/client";
import { isOnScreen } from "../src/menu.ts";
import { lastReply, summaryPrompt } from "../src/reply.ts";

const user = (text: string) => ({ type: "user", text }) as unknown as SessionMessageInfo;
const assistant = (id: string, content: object[], extra: object = {}) =>
  ({ type: "assistant", id, model: { providerID: "p", id: "m", variant: "x" }, content, ...extra }) as unknown as SessionMessageInfo;
const text = (value: string) => ({ type: "text", text: value });

describe("lastReply", () => {
  test("joins the text since the last prompt and ignores everything else", () => {
    const reply = lastReply([
      user("first"),
      assistant("a0", [text("old answer")]),
      user("second"),
      assistant("a1", [{ type: "reasoning", text: "hmm" }, text("Checking."), { type: "tool", name: "shell" }]),
      assistant("a2", [text("Done.")]),
    ]);
    expect(reply).toEqual({ id: "a2", text: "Checking.\n\nDone.", model: { providerID: "p", id: "m" } });
  });

  test("has nothing to say without new text or after an error", () => {
    expect(lastReply([assistant("a0", [text("old")]), user("new")])).toBeUndefined();
    expect(lastReply([user("x"), assistant("a1", [{ type: "tool" }])])).toBeUndefined();
    expect(lastReply([user("x"), assistant("a1", [text("half")], { error: { type: "aborted" } })])).toBeUndefined();
  });

  test("keeps both ends of a very long reply", () => {
    const prompt = summaryPrompt(`START ${"x".repeat(50_000)} END`);
    expect(prompt.length).toBeLessThan(9_000);
    expect(prompt).toContain("START");
    expect(prompt).toContain("END");
  });
});

test("only the session on screen is spoken", () => {
  expect(isOnScreen({ type: "session", sessionID: "s1" }, "s1")).toBe(true);
  expect(isOnScreen({ type: "session", sessionID: "s1" }, "headless")).toBe(false);
  expect(isOnScreen({ type: "home" }, "s1")).toBe(false);
});

// speakReply reads the real settings file, so it runs in a child process with its own HOME.
// Speech itself is replaced by the player check: nothing is played and no model is needed.
describe("speakReply", () => {
  let home: string;
  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "kokoro-home-"));
  });
  afterAll(() => rm(home, { recursive: true, force: true }));

  const run = async (enabled: boolean, body: string) => {
    await Bun.write(join(home, ".cache/opencode-kokoro.json"), JSON.stringify({ enabled }));
    const src = join(import.meta.dir, "../src");
    const script = `
      const { mock } = require("bun:test");
      const said = [];
      mock.module(${JSON.stringify(join(src, "tts.ts"))}, () => ({
        generateAudio: async (speech) => (said.push(speech), new Uint8Array()),
        listVoices: () => [],
      }));
      // Each clip "plays" until the test lets it finish.
      const playing = [];
      mock.module(${JSON.stringify(join(src, "player.ts"))}, () => ({
        playAudio() { const { promise, resolve } = Promise.withResolvers(); playing.push(resolve); return { exited: promise }; },
        stopAudio() {},
      }));
      const finishClip = async () => { playing.shift()?.(); await Bun.sleep(10); };
      const { speakReply, interrupt, clips, runCommand } = await import(${JSON.stringify(join(src, "core.ts"))});
      let asked = 0;
      const summarize = async () => (asked++, "A **short** summary.");
      const long = "word ".repeat(100);
      ${body}
    `;
    await Bun.write(join(home, "case.test.ts"), `import { test } from "bun:test";\ntest("case", async () => {${script}\nawait Bun.write(${JSON.stringify(join(home, "out.json"))}, JSON.stringify({ result, said, asked }));});`);
    const child = Bun.spawn([process.execPath, "test", "./case.test.ts"], { cwd: home, env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" });
    const [err, code] = await Promise.all([child.stderr.text(), child.exited]);
    if (code !== 0) throw new Error(err);
    return Bun.file(join(home, "out.json")).json();
  };

  test("says nothing while off", async () => {
    expect(await run(false, `const result = await speakReply("s", long, summarize) ?? null;`)).toEqual({ result: null, said: [], asked: 0 });
  });

  test("reads a short reply as it is and summarizes a long one", async () => {
    expect(await run(true, `const result = [await speakReply("s", "All **done**.", summarize), await speakReply("s", long, summarize)];`))
      .toEqual({ result: ["All done.", "A short summary."], said: ["All done.", "A short summary."], asked: 1 });
  });

  test("falls back to the reply when summarizing fails", async () => {
    const out = await run(true, `const result = await speakReply("s", long, async () => { throw new Error("no model"); });`);
    expect(out.result).toStartWith("word word");
  });

  const long3 = `"The first sentence is long enough to stand alone here. The second sentence is also long enough to stand. And the third one closes the whole thing out nicely."`;

  test("speaks one sentence at a time, in order, waiting for each to finish", async () => {
    const out = await run(true, `
      await speakReply("s", ${long3}, summarize);
      const counts = [said.length];
      await Bun.sleep(10); counts.push(playing.length);
      await finishClip(); counts.push(said.length);
      await finishClip(); await finishClip();
      const result = counts;`);
    expect(out.said).toEqual([
      "The first sentence is long enough to stand alone here.",
      "The second sentence is also long enough to stand.",
      "And the third one closes the whole thing out nicely.",
    ]);
    // Only the first clip was playing while the second was being prepared.
    expect(out.result[1]).toBe(1);
  });

  test("an interrupt stops the remaining sentences", async () => {
    const out = await run(true, `
      await speakReply("s", ${long3}, summarize);
      await Bun.sleep(10);
      interrupt("s");
      await finishClip(); await finishClip();
      const result = playing.length;`);
    expect(out.result).toBe(0);
    expect(out.said.length).toBeLessThan(3);
  });

  test("the first reply wins and later ones are dropped, not queued", async () => {
    const out = await run(true, `
      const first = await speakReply("a", "First.", summarize) ?? null;
      const during = await speakReply("b", long, summarize) ?? null;
      const test = await runCommand("test");
      await finishClip();
      const after = await speakReply("b", "Third.", summarize) ?? null;
      const result = { first, during, test, after };`);
    expect(out.result).toMatchObject({ first: "First.", during: null, after: "Third." });
    expect(out.result.test).toContain("already playing");
    expect(out.said).toEqual(["First.", "Third."]);
    expect(out.asked).toBe(0); // no summary is paid for when it could not be spoken
  });

  test("the floor is held until the last sentence has played", async () => {
    const out = await run(true, `
      await speakReply("a", ${long3}, summarize);
      await finishClip(); await finishClip();
      const during = await speakReply("b", "Other.", summarize) ?? null;
      await finishClip();
      const after = await speakReply("b", "Other.", summarize) ?? null;
      const result = { during, after };`);
    expect(out.result).toEqual({ during: null, after: "Other." });
  });

  test("a newer reply from the same session replaces its own", async () => {
    const out = await run(true, `
      await speakReply("a", "Old.", summarize);
      const result = await speakReply("a", "New.", summarize);`);
    expect(out.result).toBe("New.");
  });

  test("the floor is free again after an interrupt, a stop or a failure", async () => {
    const out = await run(true, `
      const result = [];
      const next = async () => { result.push(await speakReply("b", "Next.", summarize) ?? null); interrupt(); };
      await speakReply("a", "One.", summarize); interrupt("a"); await next();
      await speakReply("a", "Two.", summarize); await runCommand("stop"); await next();
      await speakReply("a", "\`\`\`js\\ncode()\\n\`\`\`", async () => ""); await next();`);
    expect(out.result).toEqual(["Next.", "Next.", "Next."]);
  });

  test("a short opening sentence is spoken on its own", async () => {
    const out = await run(true, `const result = clips("The build is fixed. Tests pass now. A much longer sentence that easily stands on its own.");`);
    expect(out.result).toEqual(["The build is fixed.", "Tests pass now. A much longer sentence that easily stands on its own."]);
  });

  test("short sentences are joined", async () => {
    const out = await run(true, `const result = clips("Yes. Sure. " + "A much longer sentence that easily stands on its own.");`);
    expect(out.result).toEqual(["Yes. Sure. A much longer sentence that easily stands on its own."]);
  });

  test("a summary that takes too long is dropped for the start of the reply", async () => {
    const out = await run(true, `const result = await speakReply("s", long, () => new Promise(() => {}), 50);`);
    expect(out.result).toStartWith("word word");
  });

  test("an interrupt during the summary cancels it, but only for that session", async () => {
    const slow = (other: string) => `
      const pending = speakReply("s", long, async () => { await Bun.sleep(50); return "Late."; });
      await Bun.sleep(10);
      interrupt(${other});
      const result = await pending ?? null;`;
    expect((await run(true, slow(`"s"`))).said).toEqual([]);
    expect((await run(true, slow(``))).said).toEqual([]);
    expect((await run(true, slow(`"another"`))).said).toEqual(["Late."]);
  });
});
