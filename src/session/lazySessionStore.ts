import type { StoreSelection, StoreSelectionInfo } from "./selectStore.js";
import type { SessionStore } from "./sessionStore.js";

export interface LazySessionStore extends SessionStore {
  // Rejects with the selection error (for example the "no place to keep the session" ConfigError).
  describe(): Promise<StoreSelectionInfo>;
}

// Selection runs at most once per process, on first use. Load, save and describe all await the
// same memoised promise, so every consumer sees one backend and pass is never probed twice.
export function createLazySessionStore(select: () => Promise<StoreSelection>): LazySessionStore {
  let selection: Promise<StoreSelection> | undefined;
  const resolve = () => (selection ??= select());
  return {
    async load() {
      return (await resolve()).store.load();
    },
    async save(data) {
      return (await resolve()).store.save(data);
    },
    async describe() {
      return (await resolve()).info;
    },
  };
}

export function isLazySessionStore(store: SessionStore): store is LazySessionStore {
  return typeof (store as Partial<LazySessionStore>).describe === "function";
}
