import { homedir } from "node:os";
import { join } from "node:path";

/** Outside the package, so reinstalling or upgrading the plugin keeps the download. */
export const MODEL_DIR = join(homedir(), ".cache", "opencode-kokoro", "models");
