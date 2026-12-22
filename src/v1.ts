// OpenCode V1 adapter (@opencode-ai/plugin).
import { tool, type Plugin } from "@opencode-ai/plugin";
import {
  COMMAND_DESCRIPTION,
  COMMAND_NAME,
  interrupt,
  runCommand,
  speak,
  SYSTEM_PROMPT,
  TEXT_DESCRIPTION,
  TOOL_DESCRIPTION,
  TOOL_NAME,
} from "./core.ts";
import { loadState } from "./state.ts";

export const server: Plugin = async () => {
  // Sessions whose next message is the /kokoro command itself, which must not stop its own audio.
  const fromCommand = new Set<string>();

  return {
    config: async (config) => {
      config.command ??= {};
      config.command[COMMAND_NAME] = { description: COMMAND_DESCRIPTION, template: "$ARGUMENTS" };
    },

    tool: {
      [TOOL_NAME]: tool({
        description: TOOL_DESCRIPTION,
        args: { text: tool.schema.string().describe(TEXT_DESCRIPTION) },
        execute: ({ text }) => speak(text),
      }),
    },

    "command.execute.before": async (input, output) => {
      if (input.command !== COMMAND_NAME) return;
      const message = await runCommand(input.arguments);
      fromCommand.add(input.sessionID);
      // V1 cannot cancel a command's model turn, so have the model relay the result.
      // V1 fills in the part's ids, which the hook's `Part` type does not reflect.
      const text = `Reply with exactly this text and nothing else, without calling any tools:\n\n${message}`;
      output.parts.splice(0, output.parts.length, { type: "text", text } as (typeof output.parts)[number]);
    },

    "chat.message": async ({ sessionID }) => {
      if (!fromCommand.delete(sessionID)) interrupt();
    },

    "experimental.chat.system.transform": async (_input, output) => {
      if ((await loadState()).enabled) output.system.push(SYSTEM_PROMPT);
    },

    event: async ({ event }) => {
      if (event.type === "session.error" && event.properties.error?.name === "MessageAbortedError") interrupt();
    },

    dispose: async () => interrupt(),
  };
};
