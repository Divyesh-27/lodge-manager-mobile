import { fileURLToPath } from 'node:url';

const src = (p: string) => fileURLToPath(new URL(`./src/${p}`, import.meta.url));

/**
 * The reference logic in src/shared imports `@/types` and `@/utils/*` (desktop
 * paths). These aliases point them at src/shared so the files stay unchanged.
 * Order matters: the specific aliases must come before the generic `@/`.
 */
export const aliases = [
  { find: /^@\/types$/, replacement: src('shared/types.ts') },
  { find: /^@\/utils\/(.*)$/, replacement: src('shared/$1') },
  // gstUtils.ts (desktop) reads its store; the phone answers with a shim.
  { find: /^@\/store\/useStore$/, replacement: src('data/desktopStoreShim.ts') },
  { find: /^@\/(.*)$/, replacement: src('$1') },
];
