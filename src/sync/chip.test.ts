import { describe, expect, it } from 'vitest';
import { syncChip } from './chip';
import { checkPublishableKey } from '@/lib/supabaseKey';

describe('syncChip', () => {
  it('Synced when online with nothing queued', () => {
    expect(syncChip({ online: true, pending: 0, needsAttention: 0 })).toEqual({ kind: 'synced', label: 'Synced' });
  });
  it('Pending N when online with queued writes', () => {
    expect(syncChip({ online: true, pending: 3, needsAttention: 0 }).label).toBe('Pending 3');
  });
  it('Offline beats pending', () => {
    expect(syncChip({ online: false, pending: 3, needsAttention: 0 }).label).toBe('Offline');
  });
  it('Sync error when online and the last pull or send failed', () => {
    expect(syncChip({ online: true, pending: 0, needsAttention: 0, error: true })).toEqual({ kind: 'error', label: 'Sync error' });
    expect(syncChip({ online: true, pending: 2, needsAttention: 0, error: true }).label).toBe('Sync error · 2 waiting');
  });
  it('Offline beats a sync error', () => {
    expect(syncChip({ online: false, pending: 0, needsAttention: 0, error: true }).label).toBe('Offline');
  });
  it('Needs attention beats everything', () => {
    expect(syncChip({ online: false, pending: 3, needsAttention: 2 }).label).toBe('Needs attention 2');
  });
});

describe('checkPublishableKey', () => {
  const jwt = (claims: object) => `x.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.y`;

  it('accepts a publishable key and a legacy anon JWT', () => {
    expect(checkPublishableKey('sb_publishable_abc').ok).toBe(true);
    expect(checkPublishableKey(jwt({ role: 'anon' })).ok).toBe(true);
  });
  it('rejects secret and service_role keys and blanks', () => {
    expect(checkPublishableKey('sb_secret_abc').ok).toBe(false);
    expect(checkPublishableKey(jwt({ role: 'service_role' })).ok).toBe(false);
    expect(checkPublishableKey('  ').ok).toBe(false);
  });
});
