import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Vite defines __APP_VERSION__ at build time; tests set it once (not via stubGlobal, which afterEach undoes).
(globalThis as Record<string, unknown>).__APP_VERSION__ = '0.0.1';
const { checkForUpdate, dismissUpdate, useUpdate } = await import('./updater');

const REPO = 'Divyesh-27/lodge-manager-releases';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const release = (tag: string) => ({
  tag_name: tag,
  body: 'Notes',
  assets: [{ name: 'app-release.apk', size: 1000, browser_download_url: `https://github.com/${REPO}/releases/download/${tag}/app-release.apk` }],
});

/** The PC installer's release lives in the same repo and must be skipped. */
const pc = { tag_name: 'v9.9.9', body: '', assets: [{ name: 'latest.yml', size: 1, browser_download_url: `https://github.com/${REPO}/releases/download/v9.9.9/latest.yml` }] };

const initial = useUpdate.getState();
beforeEach(() => useUpdate.setState(initial, true));
afterEach(() => vi.unstubAllGlobals());

describe('checkForUpdate', () => {
  it('asks GitHub for the latest release of the repo', async () => {
    const fetchMock = vi.fn(async () => json(200, [pc, release('mobile-v0.0.1')]));
    vi.stubGlobal('fetch', fetchMock);
    await checkForUpdate();
    expect(fetchMock).toHaveBeenCalledWith(`https://api.github.com/repos/${REPO}/releases?per_page=30`, expect.anything());
    expect(useUpdate.getState().status).toBe('upToDate');
  });

  it('offers a newer release', async () => {
    vi.stubGlobal('fetch', async () => json(200, [pc, release('mobile-v0.1.0')]));
    await checkForUpdate();
    const s = useUpdate.getState();
    expect(s.status).toBe('available');
    expect(s.update?.version).toBe('0.1.0');
  });

  it('says so plainly when there is no phone release yet', async () => {
    vi.stubGlobal('fetch', async () => json(200, [pc]));
    await checkForUpdate();
    expect(useUpdate.getState().status).toBe('noReleases');
  });

  it('says so plainly when the repo has no release (404)', async () => {
    vi.stubGlobal('fetch', async () => json(404, { message: 'Not Found' }));
    await checkForUpdate();
    expect(useUpdate.getState().status).toBe('noReleases');
  });

  it('reports a failed manual check, but the quiet launch check shows nothing', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await checkForUpdate({ silent: true });
    expect(useUpdate.getState().status).toBe('idle');
    await checkForUpdate();
    expect(useUpdate.getState()).toMatchObject({ status: 'error', error: expect.stringContaining('Failed to fetch') });
  });

  it('explains GitHub rate limiting', async () => {
    vi.stubGlobal('fetch', async () => json(403, { message: 'API rate limit exceeded' }));
    await checkForUpdate();
    expect(useUpdate.getState().error).toMatch(/limiting/);
  });

  it('"Later" hides only the version it was pressed for', async () => {
    vi.stubGlobal('fetch', async () => json(200, [pc, release('mobile-v0.1.0')]));
    await checkForUpdate();
    dismissUpdate();
    expect(useUpdate.getState().dismissedVersion).toBe('0.1.0');
  });
});
