// Behaviour behind spoken replies and the menu, independent of OpenCode.
import { stopEveryone, takeFloor } from "./floor.ts";
import { log } from "./log.ts";
import { COMMAND_NAME } from "./names.ts";
import { playAudio, stopAudio } from "./player.ts";
import { summaryPrompt } from "./reply.ts";
import { isLang, loadState, saveState } from "./state.ts";
import { generateAudio, listVoices } from "./tts.ts";

export { COMMAND_NAME };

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

// Bumped on every interruption so that audio still being prepared is not played late.
let epoch = 0;
/** The session whose reply is being summarized or spoken. */
let speaking: string | undefined;

/** Set while this process holds the floor, which is from claiming a reply until it has been said. */
let release: (() => void) | undefined;

/** Gives the floor back so that other sessions can speak. */
function yieldFloor(): void {
  speaking = undefined;
  release?.();
  release = undefined;
}

/** Silences this process's playback. Given a session, only if it is that session's reply. */
export function interrupt(sessionID?: string): void {
  if (sessionID !== undefined && sessionID !== speaking) return;
  epoch++;
  stopAudio();
  yieldFloor();
}

/** False if someone is already speaking, here or in another process. */
function claimFloor(): boolean {
  if (release) return false;
  release = takeFloor(() => interrupt());
  return release !== undefined;
}

const MIN_CLIP = 40;
const MIN_FIRST_CLIP = 12;

/**
 * Splits speech at sentence ends, joining very short sentences so it does not sound choppy. The
 * first may be shorter than the rest: the sooner it is generated, the sooner there is sound.
 */
export function clips(text: string): string[] {
  const result: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const last = result.at(-1);
    const minimum = result.length === 1 ? MIN_FIRST_CLIP : MIN_CLIP;
    if (last !== undefined && last.length < minimum) result[result.length - 1] = `${last} ${sentence}`;
    else result.push(sentence);
  }
  return result;
}

/**
 * Speaks one sentence at a time, so sound starts without waiting for the whole text. Resolves when
 * the first one starts playing; each next one is generated while the one before it plays. The
 * floor is given back after the last one.
 */
async function say(text: string, voice: string, started: number): Promise<boolean> {
  const [first = "", ...rest] = clips(text);
  const audio = await generateAudio(first, voice);
  if (started !== epoch) return false;
  let player = playAudio(audio);
  void (async () => {
    for (const clip of rest) {
      const [next] = await Promise.all([generateAudio(clip, voice), player.exited]);
      if (started !== epoch) return;
      player = playAudio(next);
    }
    await player.exited;
    if (started === epoch) yieldFloor();
  })().catch((error) => {
    log("speaking stopped early", error);
    if (started === epoch) yieldFloor();
  });
  return true;
}

/** How long to wait for a summary before reading the start of the reply instead. */
export const SUMMARY_TIMEOUT_MS = 15_000;

/** Replies shorter than this are read as they are, without asking a model to summarize. */
export const SHORT_REPLY = 240;

/**
 * Speaks a finished reply if speech is on and nobody else is speaking: the first one wins, and
 * later ones are dropped. A newer reply from the same session replaces its own. Returns what was
 * spoken. `summarize` sends a prompt to a model; if it fails, the start of the reply is read
 * instead.
 */
export async function speakReply(
  sessionID: string,
  reply: string,
  summarize: (prompt: string, signal: AbortSignal) => Promise<string>,
  timeout = SUMMARY_TIMEOUT_MS,
): Promise<string | undefined> {
  const state = await loadState();
  if (!state.enabled) return;
  if (speaking !== sessionID && !claimFloor()) return;
  const started = ++epoch;
  speaking = sessionID;
  stopAudio();
  let speech = toSpeech(reply);
  if (reply.length > SHORT_REPLY || !speech) {
    try {
      const signal = AbortSignal.timeout(timeout);
      const late = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
      speech = toSpeech(await Promise.race([summarize(summaryPrompt(reply), signal), late])) || speech;
    } catch (error) {
      log("summary failed, reading the start of the reply", error);
    }
  }
  if (started !== epoch) return;
  if (!speech) {
    yieldFloor();
    return;
  }
  try {
    return (await say(speech, state.voice, started)) ? speech : undefined;
  } catch (error) {
    log("speaking the reply failed", error);
    if (started === epoch) yieldFloor();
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
      stopEveryone();
      interrupt();
      await saveState({ enabled: false });
      return "Spoken summaries off.";
    case "stop":
      stopEveryone();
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
    case "test": {
      if (!claimFloor()) return `Something is already playing. Run /${COMMAND_NAME} stop to silence it.`;
      const started = ++epoch;
      try {
        await say(toSpeech(argument) || "Hello! Spoken summaries are working.", state.voice, started);
        return `Playing a test with voice ${state.voice}.`;
      } catch (error) {
        if (started === epoch) yieldFloor();
        log("test failed", error);
        return `Test failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    default:
      return USAGE;
  }
}
