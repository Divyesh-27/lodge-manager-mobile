import { useData } from './store';

/**
 * Stand-in for the desktop's `@/store/useStore`, for the one desktop file that
 * reads it: src/shared/gstUtils.ts (a byte-identical copy). The alias is in
 * aliases.ts and tsconfig.json. It exposes only what that file reads, the
 * invoice settings, from the phone's store. The phone's billing always passes
 * settings explicitly, so this is only a fallback.
 */
export const useStore = {
  getState: () => ({ invoiceSettings: useData.getState().invoiceSettings }),
};
