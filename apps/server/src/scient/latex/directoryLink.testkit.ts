import * as HostProcess from "@t3tools/shared/HostProcess";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Node exposes the Windows directory link type.
import * as NodeFSP from "node:fs/promises";

// Keep testing real directory redirection on Windows accounts without the
// privilege to create symbolic links. A junction also resolves outside its path.
export async function directoryLink(target: string, link: string) {
  try {
    await NodeFSP.symlink(target, link, "dir");
  } catch (error) {
    if (
      HostProcess.Platform.defaultValue() !== "win32" ||
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== "EPERM"
    )
      throw error;
    await NodeFSP.symlink(target, link, "junction");
  }
}
