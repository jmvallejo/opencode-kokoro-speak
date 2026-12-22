// Runs the real model (downloads it on first run).
import { expect, test } from "bun:test";
import { join } from "node:path";

const tts = join(import.meta.dir, "../src/tts.ts");

// Both ways a host can end. `process.exit()` used to abort with code 134.
for (const ending of ["", "process.exit(0);"]) {
  test(
    `synthesizes in memory, and the host ${ending ? "can call process.exit()" : "exits by itself"}`,
    async () => {
      const script = `
        const { generateAudio, isModelLoaded } = await import(${JSON.stringify(tts)});
        const before = isModelLoaded();
        const results = await Promise.all([
          generateAudio("One.", "af_heart"),
          generateAudio("Two.", "bf_emma"),
        ]);
        console.log(JSON.stringify({
          before,
          headers: results.map((audio) => new TextDecoder().decode(audio.slice(0, 4))),
          bytes: results.map((audio) => audio.length),
        }));
        ${ending}
      `;
      const child = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
      const [out, err, code] = await Promise.all([child.stdout.text(), child.stderr.text(), child.exited]);
      expect(err).toBe("");
      expect(code).toBe(0);
      const result = JSON.parse(out);
      expect(result).toMatchObject({ before: false, headers: ["RIFF", "RIFF"] });
      for (const bytes of result.bytes) expect(bytes).toBeGreaterThan(10_000);
    },
    600_000,
  );
}

test("a stopped speech process is replaced on the next request", async () => {
  const script = `
    const { generateAudio, stopWorker, isModelLoaded } = await import(${JSON.stringify(tts)});
    await generateAudio("One.", "af_heart");
    const interrupted = generateAudio("Two.", "af_heart").then(() => "finished", () => "failed");
    await Bun.sleep(20);
    stopWorker();
    const stopped = !isModelLoaded();
    const after = await generateAudio("Three.", "af_heart");
    console.log(JSON.stringify({ interrupted: await interrupted, stopped, bytes: after.length }));
  `;
  const child = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
  const [out, code] = await Promise.all([child.stdout.text(), child.exited]);
  expect(code).toBe(0);
  const result = JSON.parse(out);
  expect(result).toMatchObject({ interrupted: "failed", stopped: true });
  expect(result.bytes).toBeGreaterThan(10_000);
}, 600_000);
