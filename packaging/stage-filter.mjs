// Copy filter shared by stage-lib.mjs and its test. The identity ladder (lib/alexa-client
// dist/identity) must never ship (D-026); the root npm tarball excludes it through the library
// package.json `files` entry and the staged trees do it here.
import path from "node:path";

/**
 * Returns a cpSync filter that skips `<distRoot>/identity` and everything below it. The path is
 * made relative and split on both separators so a win32 path is handled like a POSIX one.
 */
export function excludeIdentity(distRoot) {
  return (src) => {
    const parts = path.relative(distRoot, src).split(/[\\/]/);
    return parts[0] !== "identity";
  };
}
