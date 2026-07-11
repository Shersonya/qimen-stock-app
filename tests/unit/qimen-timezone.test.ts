/** @jest-environment node */

import { execFileSync } from 'node:child_process';
import path from 'node:path';

describe('qimen engine timezone boundary', () => {
  it.each([
    '2001-08-27T09:30:00+08:00',
    '2024-03-10T02:30:00+08:00',
  ])('returns the same complete chart across process timezones at %s', (timestamp) => {
    const executable = path.join(process.cwd(), 'node_modules/.bin/tsx');
    const script = path.join(process.cwd(), 'scripts/print-qimen-snapshot.ts');
    const snapshots = ['Asia/Shanghai', 'UTC', 'America/Los_Angeles'].map((timezone) =>
      JSON.parse(
        execFileSync(executable, [script, timestamp], {
          encoding: 'utf8',
          env: { ...process.env, TZ: timezone },
        }),
      ),
    );

    expect(snapshots[1]).toEqual(snapshots[0]);
    expect(snapshots[2]).toEqual(snapshots[0]);
  });
});
