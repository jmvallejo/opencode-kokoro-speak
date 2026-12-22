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
    /** Speaks the reply a session has just finished, if speech is on. */
    speakReply: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: { type: "object" },
    },
  },
  events: {},
} as const satisfies Rpc.PortableDefinition;
