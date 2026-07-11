/** @jest-environment node */

import { referenceBoards } from '@/lib/reference-boards';
import { generateQimenChart } from '@/lib/qimen/engine';

describe('generated reference boards', () => {
  it('stay identical to the unified qimen engine for every baseline timestamp', () => {
    expect(referenceBoards).toHaveLength(3);

    for (const reference of referenceBoards) {
      expect(reference.qimen).toEqual(
        generateQimenChart(new Date(reference.analysisTime)),
      );
    }
  });
});
