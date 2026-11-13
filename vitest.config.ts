import { defineConfig } from 'vitest/config';
import { aliases } from './aliases.ts';

export default defineConfig({
  resolve: { alias: aliases },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // The lodge runs on IST. Pin the zone so local-date rules are tested the
    // way the phone sees them (incl. the 00:00–05:30 UTC-shift window).
    env: { TZ: 'Asia/Kolkata' },
  },
});
