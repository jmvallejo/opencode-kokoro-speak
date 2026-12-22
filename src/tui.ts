// The terminal part of the plugin: adds the `/kokoro` menu.
import type { Definition } from "@opencode/plugin/tui/plugin";
import { log } from "./log.ts";
import { handleSlash, type Backend, type Status } from "./menu.ts";
import { COMMAND_NAME } from "./names.ts";
import { LOG_FILE } from "./paths.ts";
import { Speak } from "./rpc.ts";

export default {
  id: "kokoro-speak",
  setup(context) {
    const speak = context.client.rpc(Speak);
    const options = () => ({ location: context.location ?? context.data.location.default() });
    const backend: Backend = {
      status: async () => (await speak.status({}, options())) as unknown as Status,
      run: async (input) => ((await speak.run({ input }, options())) as { message: string }).message,
    };

    const run = (input?: string) =>
      handleSlash(backend, context.ui, input).catch((error) => {
        log("menu failed", error);
        context.ui.toast.show({ title: "Kokoro", message: `Something went wrong. See ${LOG_FILE}.`, variant: "error" });
      });

    // OpenCode only passes typed text to commands that take arguments, and picking one of those
    // from autocomplete just completes its name. So there are two: `/kokoro` opens the menu on
    // Enter like `/mcps`, and the second receives `/kokoro off` through its `kokoro` alias.
    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "kokoro-speak.menu",
          title: "Kokoro speech settings",
          description: "Spoken summaries menu",
          group: "Plugins",
          palette: true,
          slash: { name: COMMAND_NAME },
          run: () => run(),
        },
        {
          id: "kokoro-speak.set",
          title: "Change a Kokoro speech setting",
          description: "on | off | stop | voice <name> | lang <en-us|en-gb> | test",
          group: "Plugins",
          // The order of the aliases matters: with `kokoro` first, this ranks above `/kokoro` in autocomplete.
          slash: { name: `${COMMAND_NAME}-set`, aliases: ["set-voice", COMMAND_NAME], arguments: true },
          run,
        },
      ],
    }));
  },
} satisfies Definition;
