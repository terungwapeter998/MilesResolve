// Secrets come from files mounted by the platform (Docker, Kubernetes, systemd credentials): never from source or the database.
// <dir>/<ref> is the current secret; <dir>/<ref>.previous is accepted while it is being rotated.
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

export function fileSecrets(dir: string): (ref: string) => Promise<string[]> {
  const root = resolve(dir) + sep;
  const read = async (path: string) => {
    try {
      return (await readFile(path, "utf8")).replace(/\r?\n$/, "");
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return undefined;
      throw error;
    }
  };
  return async (ref) => {
    const path = resolve(root, ref);
    if (!/^[A-Za-z0-9/_.-]+$/.test(ref) || ref.startsWith("/") || ref.includes("..") || !path.startsWith(root)) return [];
    return (await Promise.all([read(path), read(`${path}.previous`)])).filter((s): s is string => s !== undefined);
  };
}
