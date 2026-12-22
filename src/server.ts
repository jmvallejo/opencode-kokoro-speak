// The server part of the plugin. `@opencode/plugin` is only used for types: its `define`
// returns its argument, and leaving it out keeps hundreds of megabytes off the install.
import type { Plugin } from "@opencode/plugin";
import { interrupt, runCommand, speakReply, status } from "./core.ts";
import { log } from "./log.ts";
import { LOG_FILE } from "./paths.ts";
import { lastReply } from "./reply.ts";
import { Speak } from "./rpc.ts";
import { stopWorker } from "./tts.ts";

export default {
  id: "kokoro-speak",
  async setup(ctx) {
    // The last reply spoken in each session: several terminals may report the same one.
    const spoken = new Map<string, string>();

    const speakSession = async (sessionID: string) => {
      const session = await ctx.session.get({ sessionID });
      if (session.parentID) return; // subagents report to their parent, not to the user
      const reply = lastReply(await ctx.session.context({ sessionID }));
      if (!reply || spoken.get(sessionID) === reply.id) return;
      spoken.set(sessionID, reply.id);
      return speakReply(sessionID, reply.text, async (prompt, signal) =>
        // A separate request with only the reply in it: no tools, history or effect on the session.
        (await ctx.experimental.generate.text({ model: reply.model, prompt }, { signal })).text,
      );
    };

    // `/kokoro` lives in the TUI part (src/tui.ts), which calls these.
    await ctx.rpc.register(Speak, {
      status: async () => status(),
      run: async (input) => ({
        message: await runCommand((input as { input: string }).input).catch((error) => {
          log("command failed", error);
          return `/kokoro failed. See ${LOG_FILE}.`;
        }),
      }),
      speakReply: async (input) => {
        const text = await speakSession((input as { sessionID: string }).sessionID).catch((error) => {
          log("could not speak the reply", error);
          return undefined;
        });
        return { spoken: text ?? null };
      },
    });

    // A new prompt, or interrupting the session, silences its reply.
    await ctx.session.hook("prompt", (event) => interrupt(event.sessionID));

    const controller = new AbortController();
    void (async () => {
      for await (const event of ctx.event.subscribe({ types: ["session.execution.interrupted"], signal: controller.signal })) {
        interrupt(event.data.sessionID);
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
