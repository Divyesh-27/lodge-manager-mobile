/**
 * App self-update from GitHub Releases: the pure parts (versions, picking the
 * APK, checking where it comes from). The network and Android parts are in
 * ./updater.ts and the ApkUpdater plugin (android/.../ApkUpdaterPlugin.java).
 *
 * Releasing: bump "version" in package.json and push; the Release APK
 * workflow publishes "mobile-v<version>" with the .apk to the public
 * releases repo (the app's code repo can stay private). The PC installer is
 * released in the same repo, so the phone picks the newest mobile-v tag.
 */

export const REPO = 'Divyesh-27/lodge-manager-releases';
export const RELEASES_URL = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
export const MOBILE_TAG_PREFIX = 'mobile-v';

/** The fields of GitHub's release JSON this app reads. */
export interface GithubRelease {
  tag_name: string;
  name?: string | null;
  body?: string | null;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
  assets: GithubAsset[];
}

export interface GithubAsset {
  name: string;
  size: number;
  content_type?: string;
  browser_download_url: string;
  /** "sha256:<hex>" on assets uploaded since mid-2025; absent on older ones. */
  digest?: string | null;
}

export interface AvailableUpdate {
  version: string;
  tag: string;
  notes: string;
  apk: { name: string; size: number; url: string; sha256: string | null };
}

/** "v1.2.3", "1.2.3", "1.2.3-beta.1" -> [1, 2, 3]; null if it is not a version. */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^\s*(?:mobile-)?v?(\d+)\.(\d+)(?:\.(\d+))?(?:[-+].*)?\s*$/i.exec(v ?? '');
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
}

/** True when `candidate` is a strictly higher version than `current`. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/**
 * Android versionCode for a version, the same formula android/app/build.gradle
 * uses: major * 10000 + minor * 100 + patch (1.2.3 -> 10203).
 */
export function versionCode(v: string): number {
  const p = parseVersion(v);
  if (!p) throw new Error(`Not a version: ${v}`);
  return p[0] * 10000 + p[1] * 100 + p[2];
}

/**
 * Only an https download from this repo's own release files is accepted:
 * the APK replaces the app, so it must come from where the app expects.
 */
export function isTrustedApkUrl(url: string, repo = REPO): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (
    u.protocol === 'https:' &&
    u.hostname === 'github.com' &&
    u.pathname.toLowerCase().startsWith(`/${repo.toLowerCase()}/releases/download/`) &&
    u.pathname.toLowerCase().endsWith('.apk')
  );
}

const sha256Of = (digest: string | null | undefined): string | null => {
  const m = /^sha256:([0-9a-f]{64})$/i.exec(digest ?? '');
  return m ? m[1].toLowerCase() : null;
};

/**
 * The update this release offers over `currentVersion`, or null when there
 * is nothing newer (or the release is a draft/prerelease, or has no usable APK).
 */
export function updateFromRelease(release: GithubRelease, currentVersion: string, repo = REPO): AvailableUpdate | null {
  if (release.draft || release.prerelease) return null;
  const parsed = parseVersion(release.tag_name);
  if (!parsed || !isNewer(release.tag_name, currentVersion)) return null;
  const apks = (release.assets ?? []).filter((a) => a.name.toLowerCase().endsWith('.apk') && isTrustedApkUrl(a.browser_download_url, repo));
  if (apks.length === 0) return null;
  // Prefer a release build if both are attached.
  const apk = apks.find((a) => !/debug/i.test(a.name)) ?? apks[0];
  return {
    version: parsed.join('.'),
    tag: release.tag_name,
    notes: (release.body ?? '').trim(),
    apk: { name: apk.name, size: apk.size, url: apk.browser_download_url, sha256: sha256Of(apk.digest) },
  };
}

/** The newest published phone release in a list that also holds PC releases. */
export function pickMobileRelease(releases: GithubRelease[]): GithubRelease | null {
  let best: GithubRelease | null = null;
  for (const r of releases ?? []) {
    if (r.draft || r.prerelease || !r.tag_name?.toLowerCase().startsWith(MOBILE_TAG_PREFIX) || !parseVersion(r.tag_name)) continue;
    if (!best || isNewer(r.tag_name, best.tag_name)) best = r;
  }
  return best;
}

/** "15.6 MB" */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 KB';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
