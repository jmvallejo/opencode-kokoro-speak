// Contract between the TUI menu and the server part, which owns the settings and the audio.
import type { Rpc } from "@opencode/plugin/rpc";

export const Speak = {
  id: "kokoro-speak",
  methods: {
    /** Current settings and the available voices. */
    status: {
      input: { type: "object", additionalProperties: false },
      output: { type: "object" },
    },
    /** Runs the same arguments `/kokoro` accepts and returns the message to show. */
    run: {
      input: {
        type: "object",
        properties: { input: { type: "string" } },
        required: ["input"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { message: { type: "string" } },
        required: ["message"],
        additionalProperties: false,
      },
    },
  },
  events: {},
} as const satisfies Rpc.PortableDefinition;
