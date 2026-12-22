// One default export for both hosts: OpenCode V2 reads `id` and `setup`, V1 calls `server`.
import { server } from "./src/v1.ts";
import v2 from "./src/v2.ts";

export default { ...v2, server };
