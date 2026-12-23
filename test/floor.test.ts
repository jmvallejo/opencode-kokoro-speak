import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stopEveryone, takeFloor } from "../src/floor.ts";

const root = await mkdtemp(join(tmpdir(), "kokoro-floor-"));
afterAll(() => rm(root, { recursive: true, force: true }));

/** Another process that takes the floor, reports it, and exits once asked to stop. */
async function holder(dir: string) {
  const script = `
    const { takeFloor } = await import(${JSON.stringify(join(import.meta.dir, "../src/floor.ts"))});
    const release = takeFloor(() => { release(); process.exit(0); }, ${JSON.stringify(dir)});
    console.log(release ? "held" : "taken");
    setInterval(() => {}, 1000);
  `;
  const child = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe", stderr: "inherit" });
  const { value } = await child.stdout.getReader().read();
  expect(new TextDecoder().decode(value).trim()).toBe("held");
  return child;
}

describe("floor", () => {
  test("only one holder in a process, until it gives it back", () => {
    const dir = join(root, "local");
    const release = takeFloor(() => {}, dir)!;
    expect(takeFloor(() => {}, dir)).toBeUndefined();
    release();
    release(); // twice is harmless
    takeFloor(() => {}, dir)!();
  });

  test("is shared between processes and freed when the holder is killed", async () => {
    const dir = join(root, "killed");
    const child = await holder(dir);
    expect(takeFloor(() => {}, dir)).toBeUndefined();
    child.kill("SIGKILL");
    await child.exited;
    const release = takeFloor(() => {}, dir);
    expect(release).toBeDefined();
    release!();
  });

  test("a stop reaches the holder in another process", async () => {
    const dir = join(root, "stopped");
    const child = await holder(dir);
    stopEveryone(dir);
    expect(await child.exited).toBe(0);
  });

  test("an earlier stop does not silence the next speaker", async () => {
    const dir = join(root, "earlier");
    stopEveryone(dir);
    let stopped = false;
    const release = takeFloor(() => (stopped = true), dir)!;
    await Bun.sleep(500);
    release();
    expect(stopped).toBe(false);
  });
});
