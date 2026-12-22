// The server part of the plugin. `@opencode/plugin` is only used for types: its `define`
// returns its argument, and leaving it out keeps hundreds of megabytes off the install.
import type { Plugin } from "@opencode/plugin";
import {
  interrupt,
  runCommand,
  speak,
  status,
  SYSTEM_PROMPT,
  TEXT_DESCRIPTION,
  TOOL_DESCRIPTION,
  TOOL_NAME,
} from "./core.ts";
import { addInstructions } from "./instructions.ts";
import { log } from "./log.ts";
import { LOG_FILE } from "./paths.ts";
import { Speak } from "./rpc.ts";
import { loadState } from "./state.ts";
import { stopWorker } from "./tts.ts";

export default {
  id: "kokoro-speak",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: TOOL_NAME,
        description: TOOL_DESCRIPTION,
        input: {
          type: "object",
          properties: { text: { type: "string", description: TEXT_DESCRIPTION } },
          required: ["text"],
          additionalProperties: false,
        },
        // A direct tool, not one that is only reachable through Code Mode.
        options: { codemode: false },
        async execute(input) {
          return { content: await speak(String((input as { text?: unknown }).text ?? "")) };
        },
      });
    });

    // `/kokoro` lives in the TUI part (src/tui.ts), which calls these.
    await ctx.rpc.register(Speak, {
      status: async () => status(),
      run: async (input) => ({
        message: await runCommand((input as { input: string }).input).catch((error) => {
          log("command failed", error);
          return `/kokoro failed. See ${LOG_FILE}.`;
        }),
      }),
    });

    // Offer the tool and its instructions only while enabled, and never to subagents.
    await ctx.session.hook("context", async (event) => {
      try {
        const enabled = (await loadState()).enabled;
        if (enabled && !(await ctx.session.get({ sessionID: event.sessionID })).parentID) {
          addInstructions(event, SYSTEM_PROMPT);
        } else {
          delete event.tools[TOOL_NAME];
        }
      } catch (error) {
        log("context hook failed", error);
      }
    });

    // A new prompt from the user silences whatever is still playing.
    await ctx.session.hook("prompt", () => interrupt());

    // So does interrupting the session.
    const controller = new AbortController();
    void (async () => {
      for await (const _ of ctx.event.subscribe({ types: ["session.execution.interrupted"], signal: controller.signal })) {
        interrupt();
      }
    })().catch((error) => {
      if (!controller.signal.aborted) log("event subscription failed", error);
    });

    return () => {
      controller.abort();
      interrupt();
      stopWorker(); // a reload starts over, so this one would be left running
    };
  },
} satisfies Plugin.Plugin;
