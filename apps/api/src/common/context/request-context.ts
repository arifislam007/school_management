import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestStore {
  /** Institute the current request acts on. Unset = system context (no tenant scoping). */
  instituteId?: string;
  userId?: string;
  userName?: string;
  ip?: string;
}

const storage = new AsyncLocalStorage<RequestStore>();

/**
 * Per-request context carried through async calls.
 * The auth guard fills in the user and institute; the Prisma tenant extension and the
 * audit service read from it, so services never pass instituteId around by hand.
 */
export const RequestContext = {
  run<T>(store: RequestStore, fn: () => T): T {
    return storage.run(store, fn);
  },
  get(): RequestStore | undefined {
    return storage.getStore();
  },
  set(values: Partial<RequestStore>): void {
    const store = storage.getStore();
    if (store) Object.assign(store, values);
  },
  instituteId(): string | undefined {
    return storage.getStore()?.instituteId;
  },
  requireInstituteId(): string {
    const id = storage.getStore()?.instituteId;
    if (!id) throw new Error('No institute in request context');
    return id;
  },
};
