import generatedReferenceBoards from '@/data/reference-boards.generated.json';
import type { QimenResult } from '@/lib/contracts/qimen';

type ReferenceBoardKey = 'sh' | 'sz' | 'cyb';

type ReferenceBoard = {
  key: ReferenceBoardKey;
  tabLabel: string;
  title: string;
  description: string;
  datetimeLabel: string;
  analysisTime: string;
  qimen: QimenResult;
};

const BOARD_METADATA = [
  {
    key: 'sh',
    tabLabel: '沪市',
    title: '沪市参考盘',
    description: '上证指数镇盘，用于比照沪市主盘气势。',
    datetimeLabel: '上证指数 1990.12.19 09:30',
    analysisTime: '1990-12-19T09:30:00+08:00',
  },
  {
    key: 'sz',
    tabLabel: '深市',
    title: '深市参考盘',
    description: '深证指数镇盘，用于比照深市主盘节奏。',
    datetimeLabel: '深证指数 1994.07.20 09:30',
    analysisTime: '1994-07-20T09:30:00+08:00',
  },
  {
    key: 'cyb',
    tabLabel: '创业板',
    title: '创业板参考盘',
    description: '创业板指镇盘，用于比照成长盘面势能。',
    datetimeLabel: '创业板指 2010.05.31 09:30',
    analysisTime: '2010-05-31T09:30:00+08:00',
  },
] as const satisfies ReadonlyArray<Omit<ReferenceBoard, 'qimen'>>;

const generatedByKey = new Map(
  generatedReferenceBoards.boards.map((board) => [board.key, board.qimen]),
);

export const referenceBoards: ReferenceBoard[] = BOARD_METADATA.map((metadata) => {
  const qimen = generatedByKey.get(metadata.key);

  if (!qimen) {
    throw new Error(`Missing generated reference board: ${metadata.key}`);
  }

  return {
    ...metadata,
    qimen: qimen as QimenResult,
  };
});
