import { describe, expect, it } from 'vitest';
import { formatBytes, isNewer, isTrustedApkUrl, parseVersion, pickMobileRelease, updateFromRelease, versionCode, type GithubRelease } from './release';

const REPO = 'Divyesh-27/lodge-manager-releases';
const dl = (tag: string, name: string) => `https://github.com/${REPO}/releases/download/${tag}/${name}`;
const release = (p: Partial<GithubRelease> = {}): GithubRelease => ({
  tag_name: 'v1.2.0',
  body: '  Fixes calendar.  ',
  assets: [{ name: 'app-release.apk', size: 15_000_000, browser_download_url: dl('v1.2.0', 'app-release.apk'), digest: `sha256:${'ab'.repeat(32)}` }],
  ...p,
});

describe('versions', () => {
  it('parses tags with or without v, and with suffixes', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('1.2')).toEqual([1, 2, 0]);
    expect(parseVersion('1.2.3-beta.1')).toEqual([1, 2, 3]);
    expect(parseVersion('latest')).toBeNull();
  });

  it('compares numerically, not as text', () => {
    expect(isNewer('v0.0.10', '0.0.9')).toBe(true);
    expect(isNewer('v1.0.0', '0.9.9')).toBe(true);
    expect(isNewer('v0.0.1', '0.0.1')).toBe(false);
    expect(isNewer('v0.0.1', '0.0.2')).toBe(false);
    expect(isNewer('nonsense', '0.0.1')).toBe(false);
  });

  it('gives each version a higher Android versionCode than the last', () => {
    expect(versionCode('0.0.1')).toBe(1);
    expect(versionCode('1.2.3')).toBe(10203);
    expect(versionCode('0.1.0')).toBeGreaterThan(versionCode('0.0.99'));
  });
});

describe('isTrustedApkUrl', () => {
  it("accepts only https APKs from this repo's releases", () => {
    expect(isTrustedApkUrl(dl('v1.2.0', 'app.apk'), REPO)).toBe(true);
    expect(isTrustedApkUrl(dl('v1.2.0', 'app.apk').replace('https', 'http'), REPO)).toBe(false);
    expect(isTrustedApkUrl(`https://github.com/someone-else/lodge-manager-releases/releases/download/v1/app.apk`, REPO)).toBe(false);
    expect(isTrustedApkUrl(`https://evil.example/${REPO}/releases/download/v1/app.apk`, REPO)).toBe(false);
    expect(isTrustedApkUrl(dl('v1.2.0', 'notes.txt'), REPO)).toBe(false);
    expect(isTrustedApkUrl('not a url', REPO)).toBe(false);
  });
});

describe('updateFromRelease', () => {
  it('offers a newer release with its APK, size and checksum', () => {
    expect(updateFromRelease(release(), '0.0.1', REPO)).toEqual({
      version: '1.2.0',
      tag: 'v1.2.0',
      notes: 'Fixes calendar.',
      apk: { name: 'app-release.apk', size: 15_000_000, url: dl('v1.2.0', 'app-release.apk'), sha256: 'ab'.repeat(32) },
    });
  });

  it('offers nothing when the release is not newer, a draft, a prerelease, or has no APK', () => {
    expect(updateFromRelease(release(), '1.2.0', REPO)).toBeNull();
    expect(updateFromRelease(release({ draft: true }), '0.0.1', REPO)).toBeNull();
    expect(updateFromRelease(release({ prerelease: true }), '0.0.1', REPO)).toBeNull();
    expect(updateFromRelease(release({ assets: [] }), '0.0.1', REPO)).toBeNull();
  });

  it('ignores APKs hosted anywhere else, and prefers a release build over a debug one', () => {
    const r = release({
      assets: [
        { name: 'app-debug.apk', size: 1, browser_download_url: dl('v1.2.0', 'app-debug.apk') },
        { name: 'app-release.apk', size: 2, browser_download_url: dl('v1.2.0', 'app-release.apk') },
        { name: 'other.apk', size: 3, browser_download_url: 'https://evil.example/other.apk' },
      ],
    });
    const u = updateFromRelease(r, '0.0.1', REPO)!;
    expect(u.apk.name).toBe('app-release.apk');
    expect(u.apk.sha256).toBeNull();
    expect(updateFromRelease(release({ assets: [r.assets[2]] }), '0.0.1', REPO)).toBeNull();
  });
});

describe('formatBytes', () => {
  it('reads like a phone shows sizes', () => {
    expect(formatBytes(15_850_881)).toBe('15.1 MB');
    expect(formatBytes(2048)).toBe('2 KB');
  });
});

describe('pickMobileRelease', () => {
  const r = (tag: string, p: Partial<GithubRelease> = {}): GithubRelease => ({ tag_name: tag, assets: [], ...p });
  it('takes the newest mobile-v release and skips PC, draft and prerelease ones', () => {
    expect(pickMobileRelease([r('v1.16.1'), r('mobile-v1.8.1'), r('mobile-v1.9.0', { draft: true }), r('mobile-v1.10.0'), r('mobile-v2.0.0', { prerelease: true })])?.tag_name).toBe('mobile-v1.10.0');
    expect(pickMobileRelease([r('v1.16.1')])).toBeNull();
    expect(parseVersion('mobile-v1.8.1')).toEqual([1, 8, 1]);
  });
});
