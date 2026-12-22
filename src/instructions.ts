/** The part of a model request that the spoken-summary instructions are added to. */
export interface Request {
  system: { type: "text"; text: string }[];
  options: Record<string, unknown>;
}

/**
 * The `claude-agent` provider does not send `system`. A built-in OpenCode hook copies it into this
 * option first, and runs before plugin hooks, so anything added later has to go into the copy too.
 * It is internal to OpenCode (seen in 2.6.3), so check it if Claude stops speaking after an upgrade.
 */
const CLAUDE_AGENT_INSTRUCTIONS = "claudeCodeInstructions";

export function addInstructions(request: Request, text: string): void {
  request.system.push({ type: "text", text });
  const copy = request.options[CLAUDE_AGENT_INSTRUCTIONS];
  if (typeof copy === "string") request.options[CLAUDE_AGENT_INSTRUCTIONS] = copy ? `${copy}\n\n${text}` : text;
}
