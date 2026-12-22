// Runs the real model (downloads it on first run).
import { expect, test } from "bun:test";
import { join } from "node:path";

const tts = join(import.meta.dir, "../src/tts.ts");

// Both ways a host can end. `process.exit()` used to abort with code 134.
for (const ending of ["", "process.exit(0);"]) {
  test(
    `synthesizes, cleans up, and the host ${ending ? "can call process.exit()" : "exits by itself"}`,
    async () => {
      const script = `
        const { generateAudio, isModelLoaded } = await import(${JSON.stringify(tts)});
        const before = isModelLoaded();
        const [first, second] = await Promise.all([
          generateAudio("One.", "af_heart"),
          generateAudio("Two.", "bf_emma"),
        ]);
        console.log(JSON.stringify({
          before,
          firstExists: await Bun.file(first).exists(),
          secondBytes: Bun.file(second).size,
          header: await Bun.file(second).slice(0, 4).text(),
        }));
        await Bun.file(second).delete();
        ${ending}
      `;
      const child = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
      const [out, err, code] = await Promise.all([child.stdout.text(), child.stderr.text(), child.exited]);
      expect(err).toBe("");
      expect(code).toBe(0);
      const result = JSON.parse(out);
      expect(result).toMatchObject({ before: false, firstExists: false, header: "RIFF" });
      expect(result.secondBytes).toBeGreaterThan(10_000);
    },
    600_000,
  );
}
