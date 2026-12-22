// The interactive `/kokoro` menu. It only needs dialogs and toasts, so it can be tested
// without a terminal. It runs in the TUI process and must not import the speech engine.
import type { Context, Route } from "@opencode/plugin/tui/context";
import { COMMAND_NAME } from "./names.ts";
import type { Lang, State } from "./state.ts";

export interface Status extends State {
  voices: Record<Lang, string[]>;
}

export interface Backend {
  status(): Promise<Status>;
  run(input: string): Promise<string>;
}

export type UI = { dialog: Pick<Context["ui"]["dialog"], "select">; toast: Context["ui"]["toast"] };

type Item = "toggle" | "voice" | "lang" | "test" | "stop";

const LANGUAGES: Record<Lang, string> = { "en-us": "American English", "en-gb": "British English" };
const GENDERS: Record<string, string> = { f: "female", m: "male" };

async function run(backend: Backend, ui: UI, input: string): Promise<void> {
  const message = await backend.run(input);
  ui.toast.show({ title: "Kokoro", message, variant: "info" });
}

async function pickVoice(backend: Backend, ui: UI, status: Status): Promise<void> {
  const voice = await ui.dialog.select<string>({
    title: `Voice (${LANGUAGES[status.lang]})`,
    placeholder: "Search voices",
    current: status.voice,
    options: status.voices[status.lang].map((name) => ({
      title: name,
      value: name,
      description: GENDERS[name[1]!],
    })),
  });
  if (voice) await run(backend, ui, `voice ${voice}`);
}

async function pickLanguage(backend: Backend, ui: UI, status: Status): Promise<void> {
  const lang = await ui.dialog.select<Lang>({
    title: "Language",
    current: status.lang,
    options: (Object.keys(LANGUAGES) as Lang[]).map((value) => ({
      title: LANGUAGES[value],
      value,
      description: value,
    })),
  });
  if (lang) await run(backend, ui, `lang ${lang}`);
}

/** Shows the menu until the user presses Escape, like the `/mcps` dialog. */
export async function openMenu(backend: Backend, ui: UI): Promise<void> {
  let current: Item = "toggle";
  while (true) {
    const status = await backend.status();
    const item: Item | undefined = await ui.dialog.select<Item>({
      title: "Kokoro",
      current,
      options: [
        {
          title: "Spoken summaries",
          value: "toggle",
          description: status.enabled ? "turn off" : "turn on",
          footer: status.enabled ? "✓ On" : "○ Off",
        },
        { title: "Voice", value: "voice", footer: status.voice },
        { title: "Language", value: "lang", footer: LANGUAGES[status.lang] },
        { title: "Play a test", value: "test", description: "hear the current voice" },
        { title: "Stop playback", value: "stop" },
      ],
    });
    if (!item) return;
    current = item;
    if (item === "toggle") await run(backend, ui, status.enabled ? "off" : "on");
    else if (item === "voice") await pickVoice(backend, ui, status);
    else if (item === "lang") await pickLanguage(backend, ui, status);
    else if (item === "test") {
      ui.toast.show({ title: "Kokoro", message: "Generating a test…", variant: "info" });
      await run(backend, ui, "test");
    } else await run(backend, ui, "stop");
  }
}

/** `/kokoro` opens the menu; `/kokoro <arguments>` runs them directly. */
export async function handleSlash(backend: Backend, ui: UI, input = ""): Promise<void> {
  const argument = input.trim().replace(new RegExp(`^/${COMMAND_NAME}(?:\\s+|$)`), "");
  if (argument) await run(backend, ui, argument);
  else await openMenu(backend, ui);
}

/**
 * Only a reply finishing on screen is spoken. This is what keeps headless runs silent: there is no
 * terminal showing their session.
 */
export function isOnScreen(route: Route, sessionID: string): boolean {
  return route.type === "session" && route.sessionID === sessionID;
}
