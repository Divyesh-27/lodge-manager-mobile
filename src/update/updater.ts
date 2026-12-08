import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { create } from 'zustand';
import { pickMobileRelease, RELEASES_URL, REPO, updateFromRelease, type AvailableUpdate, type GithubRelease } from './release';

/**
 * Manual self-update: one check when the app starts, plus "Check for updates"
 * in the menu. Nothing downloads or installs without a tap, and Android's
 * installer always asks before replacing the app. No background checks.
 */

interface ApkUpdaterPlugin {
  download(o: { url: string; fileName: string; sha256?: string }): Promise<{ path: string; size: number; sha256: string }>;
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  install(o: { path: string }): Promise<void>;
  addListener(event: 'downloadProgress', cb: (p: { received: number; total: number }) => void): Promise<PluginListenerHandle>;
}
const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'noReleases'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'needsPermission'
  | 'error';

export interface UpdateState {
  status: UpdateStatus;
  update: AvailableUpdate | null;
  progress: { received: number; total: number } | null;
  apkPath: string | null;
  error: string | null;
  /** The banner was closed with "Later" for this version (until the next app start). */
  dismissedVersion: string | null;
  lastCheckedAt: number | null;
}

export const useUpdate = create<UpdateState>()(() => ({
  status: 'idle',
  update: null,
  progress: null,
  apkPath: null,
  error: null,
  dismissedVersion: null,
  lastCheckedAt: null,
}));

const set = (p: Partial<UpdateState>) => useUpdate.setState(p);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Asks GitHub for the latest release. `silent` (the launch check) leaves the
 * state alone on failure, so a phone without internet shows nothing.
 */
export async function checkForUpdate({ silent = false }: { silent?: boolean } = {}): Promise<void> {
  const busy = useUpdate.getState().status;
  if (busy === 'checking' || busy === 'downloading') return;
  const before = useUpdate.getState();
  set({ status: 'checking', error: null });
  try {
    const res = await fetch(RELEASES_URL, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (res.status === 404) {
      set({ status: 'noReleases', update: null, lastCheckedAt: Date.now() });
      return;
    }
    if (res.status === 403 || res.status === 429) throw new Error('GitHub is limiting checks from this network. Try again in an hour.');
    if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
    const release = pickMobileRelease((await res.json()) as GithubRelease[]);
    if (!release) {
      set({ status: 'noReleases', update: null, lastCheckedAt: Date.now() });
      return;
    }
    const update = updateFromRelease(release, __APP_VERSION__);
    // A finished download of the same version stays ready to install.
    const keepReady = before.status === 'ready' && before.update?.version === update?.version;
    set({
      status: update ? (keepReady ? 'ready' : 'available') : 'upToDate',
      update,
      apkPath: keepReady ? before.apkPath : null,
      progress: null,
      lastCheckedAt: Date.now(),
    });
  } catch (e) {
    if (silent) set({ status: before.status, error: before.error });
    else set({ status: 'error', error: `Could not check for updates. ${message(e)}` });
  }
}

/** Downloads the APK (on the phone), or opens the release page (in a browser). */
export async function downloadUpdate(): Promise<void> {
  const { update, status } = useUpdate.getState();
  if (!update || status === 'downloading') return;
  if (!Capacitor.isNativePlatform()) {
    window.open(`https://github.com/${REPO}/releases/tag/${encodeURIComponent(update.tag)}`, '_blank');
    return;
  }
  set({ status: 'downloading', progress: { received: 0, total: update.apk.size }, error: null });
  const sub = await ApkUpdater.addListener('downloadProgress', (p) => set({ progress: { received: p.received, total: p.total > 0 ? p.total : update.apk.size } }));
  try {
    const r = await ApkUpdater.download({
      url: update.apk.url,
      fileName: `lodge-manager-${update.version}.apk`,
      ...(update.apk.sha256 ? { sha256: update.apk.sha256 } : {}),
    });
    set({ status: 'ready', apkPath: r.path, progress: null });
    await installUpdate();
  } catch (e) {
    set({ status: 'error', error: `Download failed. ${message(e)}`, progress: null });
  } finally {
    void sub.remove();
  }
}

/** Opens Android's installer for the downloaded APK, asking for "Install unknown apps" first if needed. */
export async function installUpdate(): Promise<void> {
  const { apkPath } = useUpdate.getState();
  if (!apkPath) return;
  try {
    const { allowed } = await ApkUpdater.canInstall();
    if (!allowed) {
      set({ status: 'needsPermission', error: null });
      await ApkUpdater.openInstallSettings();
      return;
    }
    await ApkUpdater.install({ path: apkPath });
    set({ status: 'ready', error: null });
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === 'INSTALL_NOT_ALLOWED') set({ status: 'needsPermission', error: null });
    else set({ status: 'error', error: message(e) });
  }
}

export const dismissUpdate = () => set({ dismissedVersion: useUpdate.getState().update?.version ?? null });
