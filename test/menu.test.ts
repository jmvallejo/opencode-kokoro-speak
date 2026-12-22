import { describe, expect, test } from "bun:test";
import { handleSlash, type Backend, type Status, type UI } from "../src/menu.ts";

/** Answers each dialog with the next scripted pick; `undefined` is Escape. */
function fake(picks: (string | undefined)[]) {
  const state: Status = {
    enabled: false,
    lang: "en-us",
    voice: "af_heart",
    voices: { "en-us": ["af_heart", "am_adam"], "en-gb": ["bf_emma", "bm_george"] },
  };
  const ran: string[] = [];
  const dialogs: any[] = [];
  const backend: Backend = {
    status: async () => ({ ...state }),
    run: async (input) => {
      ran.push(input);
      const [verb, value] = input.split(" ");
      if (verb === "on" || verb === "off") state.enabled = verb === "on";
      if (verb === "voice") state.voice = value!;
      if (verb === "lang") state.lang = value as Status["lang"];
      return "ok";
    },
  };
  const ui: UI = {
    dialog: { select: async (options: any) => (dialogs.push(options), picks.shift() as any) },
    toast: { show() {} },
  };
  return { backend, ui, ran, dialogs };
}

describe("/kokoro menu", () => {
  test("bare command opens the menu and Escape closes it", async () => {
    const f = fake([undefined]);
    await handleSlash(f.backend, f.ui, "");
    expect(f.dialogs).toHaveLength(1);
    expect(f.dialogs[0].options.map((o: any) => o.value)).toEqual(["toggle", "voice", "lang", "test", "stop"]);
    expect(f.ran).toEqual([]);
  });

  test("toggles, stays open and shows the new state", async () => {
    const f = fake(["toggle", "toggle", undefined]);
    await handleSlash(f.backend, f.ui);
    expect(f.ran).toEqual(["on", "off"]);
    expect(f.dialogs.map((d) => d.options[0].footer)).toEqual(["○ Off", "✓ On", "○ Off"]);
  });

  test("language and voice submenus, then test and stop", async () => {
    const f = fake(["lang", "en-gb", "voice", "bm_george", "test", "stop", undefined]);
    await handleSlash(f.backend, f.ui);
    expect(f.ran).toEqual(["lang en-gb", "voice bm_george", "test", "stop"]);
    expect(f.dialogs[3].options.map((o: any) => o.value)).toEqual(["bf_emma", "bm_george"]);
  });

  test("Escape in a submenu returns to the menu without changes", async () => {
    const f = fake(["voice", undefined, undefined]);
    await handleSlash(f.backend, f.ui);
    expect(f.ran).toEqual([]);
    expect(f.dialogs.map((d) => d.title)).toEqual(["Kokoro", "Voice (American English)", "Kokoro"]);
    expect(f.dialogs[2].current).toBe("voice");
  });

  test("arguments run directly without a menu", async () => {
    const f = fake([]);
    await handleSlash(f.backend, f.ui, "off");
    await handleSlash(f.backend, f.ui, "/kokoro voice am_adam");
    expect(f.ran).toEqual(["off", "voice am_adam"]);
    expect(f.dialogs).toEqual([]);
  });
});
