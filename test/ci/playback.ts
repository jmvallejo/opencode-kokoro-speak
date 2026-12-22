// Smoke test: real speech through every player installed here. It cannot tell whether sound is heard.
import { findPlayer, playAudio } from "../../src/player.ts";
import { generateAudio } from "../../src/tts.ts";

const names = process.argv.slice(2);
const audio = await generateAudio("Playback check.", "af_heart");
const seconds = (audio.length - 44) / (24_000 * 4); // 24 kHz, 32-bit float
let failed = false;
for (const name of names) {
  const player = findPlayer("linux", (candidate) => (candidate === name ? Bun.which(name) : null));
  if (!player) throw new Error(`${name} is not installed`);
  const started = performance.now();
  const code = await playAudio(audio, player).exited;
  const took = (performance.now() - started) / 1000;
  console.log(`${name}: exit ${code} after ${took.toFixed(1)}s for ${seconds.toFixed(1)}s of audio`);
  failed ||= code !== 0;
}
process.exit(failed ? 1 : 0);
