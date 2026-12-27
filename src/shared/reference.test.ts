import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const refDir = fileURLToPath(new URL('../../reference/logic/', import.meta.url));
const sharedDir = fileURLToPath(new URL('./', import.meta.url));
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

describe('src/shared is an unchanged copy of reference/logic', () => {
  const files = readdirSync(refDir).filter((f) => f.endsWith('.ts'));

  it('has every reference file', () => {
    expect(files.sort()).toEqual([
      'availabilityUtils.ts',
      'bookingDateSearch.ts',
      'dateUtils.ts',
      'gstUtils.ts',
      'purchaseUtils.ts',
      'rateModeUtils.ts',
      'roomDayStatus.ts',
      'roomLabel.ts',
      'roomMarks.ts',
      'salaryCycleUtils.ts',
      'salaryReverse.ts',
      'types.ts',
    ]);
  });

  it.each(files)('%s is identical', (f) => {
    expect(read(sharedDir + f)).toBe(read(refDir + f));
  });
});
