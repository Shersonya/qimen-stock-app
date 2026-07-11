import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { generateQimenChart } from '../lib/qimen/engine';

const OUTPUT_PATH = path.resolve(
  process.cwd(),
  'data/reference-boards.generated.json',
);

const boards = [
  { key: 'sh', analysisTime: '1990-12-19T09:30:00+08:00' },
  { key: 'sz', analysisTime: '1994-07-20T09:30:00+08:00' },
  { key: 'cyb', analysisTime: '2010-05-31T09:30:00+08:00' },
] as const;

async function main() {
  const payload = {
    version: 1,
    boards: boards.map((board) => {
      const qimen = generateQimenChart(new Date(board.analysisTime));

      if (qimen.palaces.length !== 9) {
        throw new Error(`Reference board ${board.key} does not contain 9 palaces.`);
      }

      return {
        ...board,
        qimen,
      };
    }),
  };
  const temporaryPath = `${OUTPUT_PATH}.tmp-${process.pid}`;

  try {
    await writeFile(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, OUTPUT_PATH);
  } finally {
    await rm(temporaryPath, { force: true });
  }

  console.log(`Generated ${payload.boards.length} reference boards from the unified engine.`);
}

void main();
