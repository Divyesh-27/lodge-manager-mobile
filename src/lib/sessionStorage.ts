import { Capacitor } from '@capacitor/core';

/**
 * Where the Supabase session lives. On Android: @aparajita/capacitor-secure-storage
 * (Android Keystore-backed encrypted preferences). In the browser preview:
 * localStorage. The adapter matches supabase-js's `SupportedStorage`.
 */
export interface SessionStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const PREFIX = 'lodge.';

let native: Promise<SessionStorage> | null = null;

async function loadNative(): Promise<SessionStorage> {
  const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
  await SecureStorage.setKeyPrefix(PREFIX);
  return {
    getItem: (k) => SecureStorage.getItem(k),
    setItem: (k, v) => SecureStorage.setItem(k, v),
    removeItem: (k) => SecureStorage.removeItem(k),
  };
}

const web: SessionStorage = {
  async getItem(k) {
    try {
      return localStorage.getItem(PREFIX + k);
    } catch {
      return null;
    }
  },
  async setItem(k, v) {
    try {
      localStorage.setItem(PREFIX + k, v);
    } catch {
      /* preview only */
    }
  },
  async removeItem(k) {
    try {
      localStorage.removeItem(PREFIX + k);
    } catch {
      /* preview only */
    }
  },
};

function impl(): Promise<SessionStorage> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve(web);
  native ??= loadNative();
  return native;
}

/** Lazy adapter so the plugin only loads on a device. */
export const sessionStorage: SessionStorage = {
  getItem: async (k) => (await impl()).getItem(k),
  setItem: async (k, v) => (await impl()).setItem(k, v),
  removeItem: async (k) => (await impl()).removeItem(k),
};
