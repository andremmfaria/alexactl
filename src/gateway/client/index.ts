// Barrel for the alexactl side of the library bridge (plan T4.1, T4.2). The library identity
// module is deliberately not re-exported here: only identityStore.ts and its callers import it.
export { mapClientError } from "./errorMap.js";
export { RemoteLibTransport, remoteCredentials } from "./remoteLibTransport.js";
export type { RemoteCredentialOptions, RemoteHttpLike } from "./remoteLibTransport.js";
export { FileIdentityStore, identityFiles, summarizeVerdicts } from "./identityStore.js";
export type { IdentityFiles } from "./identityStore.js";
export { librarySelfCheck } from "./selfCheck.js";
export type { LibrarySelfCheck } from "./selfCheck.js";
