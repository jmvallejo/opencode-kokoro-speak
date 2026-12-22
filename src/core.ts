// Host-independent behaviour shared by the OpenCode V1 and V2 adapters.
import { log } from "./log.ts";
import { COMMAND_NAME } from "./names.ts";
import { playAudio, stopAudio } from "./player.ts";
import { isLang, loadState, saveState } from "./state.ts";
import { generateAudio, listVoices } from "./tts.ts";

export { COMMAND_NAME };
export const TOOL_NAME = "speak";
export const COMMAND_DESCRIPTION = "Spoken summaries: on | off | stop | status | voices | voice <name> | lang <en-us|en-gb> | test";
export const TOOL_DESCRIPTION =
  "Speak a short, conversational summary aloud to the user through local text-to-speech. Playback runs in the background.";
export const TEXT_DESCRIPTION = "Plain spoken English, one to three sentences. No markdown, code, URLs or file paths.";

export const SYSTEM_PROMPT = `# Spoken summaries
The user has turned on spoken summaries, so calling the speech tool is mandatory in every reply, even a one-line one. In every reply, once any other tool work is done and you are ready to give your final answer, first call the \`${TOOL_NAME}\` tool exactly once with a short, conversational summary of that answer: one to three sentences of plain spoken English, with no markdown, code, URLs or file paths. Then write your full answer as text. Call the tool before the answer text, not after it, and do not mention the tool or the fact that you are speaking.`;

const MAX_CHARS = 600;

/** Strips markup that sounds wrong when read aloud and keeps the text short. */
export function toSpeech(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s*(?:#{1,6}|[-*+>])\s+/gm, "")
    .replace(/[`*~]|\b_|_\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= MAX_CHARS) return plain;
  const head = plain.slice(0, MAX_CHARS);
  const end = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  return end > 0 ? head.slice(0, end + 1) : head;
}

// Bumped on every interruption so that audio still being generated is not played late.
let epoch = 0;

export function interrupt(): void {
  epoch++;
  stopAudio();
}

async function say(text: string, voice: string): Promise<boolean> {
  const started = ++epoch;
  const file = await generateAudio(text, voice);
  if (started !== epoch) return false;
  playAudio(file);
  return true;
}

/** Backs the `speak` tool. Returns a message for the model instead of throwing. */
export async function speak(text: string): Promise<string> {
  const state = await loadState();
  if (!state.enabled) return `Spoken summaries are off. The user can enable them with /${COMMAND_NAME} on.`;
  const speech = toSpeech(text);
  if (!speech) return "Nothing to speak.";
  try {
    return (await say(speech, state.voice)) ? "Speaking. Now write your full answer as text, once." : "Skipped: interrupted.";
  } catch (error) {
    log("speak failed", error);
    return `Could not speak: ${error instanceof Error ? error.message : String(error)}`;
  }
}

const USAGE = `Usage: /${COMMAND_NAME} [on|off|stop|status|voices [en-us|en-gb]|voice <name>|lang <en-us|en-gb>|test [text]]`;

/** Settings and voices, for the TUI menu. */
export async function status() {
  return { ...(await loadState()), voices: { "en-us": listVoices("en-us"), "en-gb": listVoices("en-gb") } };
}

/** Backs the `/kokoro` command. Returns the message to show the user. */
export async function runCommand(input: string): Promise<string> {
  const [verb = "", ...rest] = input.trim().split(/\s+/);
  const argument = rest.join(" ");
  const state = await loadState();

  switch (verb.toLowerCase()) {
    case "":
    case "status":
      return `Spoken summaries are ${state.enabled ? "on" : "off"} (voice ${state.voice}, ${state.lang}).\n${USAGE}`;
    case "on":
      await saveState({ enabled: true });
      return `Spoken summaries on (voice ${state.voice}). The first one downloads and loads the model, so it takes longer.`;
    case "off":
      interrupt();
      await saveState({ enabled: false });
      return "Spoken summaries off.";
    case "stop":
      interrupt();
      return "Playback stopped.";
    case "voices": {
      if (argument && !isLang(argument)) return USAGE;
      const lang = isLang(argument) ? argument : state.lang;
      return `Voices for ${lang}: ${listVoices(lang).join(", ")}`;
    }
    case "voice": {
      if (!listVoices().includes(argument)) return `Unknown voice "${argument}". See /${COMMAND_NAME} voices.`;
      const lang = argument.startsWith("b") ? "en-gb" : "en-us";
      await saveState({ voice: argument, lang });
      return `Voice set to ${argument} (${lang}).`;
    }
    case "lang": {
      if (!isLang(argument)) return USAGE;
      const voices = listVoices(argument);
      const voice = voices.includes(state.voice) ? state.voice : argument === "en-gb" ? "bf_emma" : "af_heart";
      await saveState({ lang: argument, voice });
      return `Language set to ${argument} (voice ${voice}).`;
    }
    case "test":
      try {
        await say(toSpeech(argument) || "Hello! Spoken summaries are working.", state.voice);
        return `Playing a test with voice ${state.voice}.`;
      } catch (error) {
        log("test failed", error);
        return `Test failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    default:
      return USAGE;
  }
}
