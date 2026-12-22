import { expect, test } from "bun:test";
import { addInstructions, type Request } from "../src/instructions.ts";

test("adds to the system prompt", () => {
  const request: Request = { system: [], options: {} };
  addInstructions(request, "Speak.");
  expect(request).toEqual({ system: [{ type: "text", text: "Speak." }], options: {} });
});

test("also adds to the copy that claude-agent sends", () => {
  const request: Request = { system: [], options: { claudeCodeInstructions: "Existing." } };
  addInstructions(request, "Speak.");
  expect(request.options.claudeCodeInstructions).toBe("Existing.\n\nSpeak.");
});

test("handles an empty copy", () => {
  const request: Request = { system: [], options: { claudeCodeInstructions: "" } };
  addInstructions(request, "Speak.");
  expect(request.options.claudeCodeInstructions).toBe("Speak.");
});
