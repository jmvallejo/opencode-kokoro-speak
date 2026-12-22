// CI smoke test: real speech through the real player. It cannot tell whether sound is heard.
import { playAudio, playerCommand } from "../../src/player.ts";
import { generateAudio } from "../../src/tts.ts";

const file = await generateAudio("Playback check.", "af_heart");
console.log("player:", playerCommand(file)?.[0]);
const code = await playAudio(file).exited;
console.log("exit code:", code);
process.exit(code);
