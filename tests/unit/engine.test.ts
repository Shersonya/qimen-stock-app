/** @jest-environment node */

import { generateQimenChart } from '@/lib/qimen/engine';

const RING_CW = [1, 8, 3, 4, 9, 2, 7, 6] as const;
const RING_CCW = [1, 6, 7, 2, 9, 4, 3, 8] as const;
const STARS_CW = ['天蓬', '天任', '天冲', '天辅', '天英', '天芮', '天柱', '天心'] as const;
const DOORS_CW = ['休门', '生门', '伤门', '杜门', '景门', '死门', '惊门', '开门'] as const;
const GODS = ['值符', '腾蛇', '太阴', '六合', '白虎', '玄武', '九地', '九天'] as const;
const LIUJIA: Record<string, string> = {
  甲子: '戊',
  甲戌: '己',
  甲申: '庚',
  甲午: '辛',
  甲辰: '壬',
  甲寅: '癸',
};

describe('generateQimenChart', () => {
  it('returns a stable nine-palace board that matches the benchmarked 拆补盘', () => {
    const result = generateQimenChart(new Date('2001-08-27T09:30:00+08:00'));

    expect(result.yinYang).toBe('阴');
    expect(result.ju).toBe(7);
    expect(result.valueStar).toBe('天冲');
    expect(result.valueDoor).toBe('伤门');
    expect(result.palaces).toHaveLength(9);
    expect(result.palaces.map((item) => item.position)).toEqual([
      4, 9, 2, 3, 5, 7, 8, 1, 6,
    ]);
    expect(result.palaces[4]).toMatchObject({
      name: '中',
      star: '天禽',
      door: '--',
      god: '--',
    });
    expect(result.meta).toMatchObject({
      solarTerm: '处暑',
      dayGanzhi: '壬戌',
      hourGanzhi: '乙巳',
      xunHead: '甲辰',
      xunHeadGan: '壬',
      rikong: '子丑',
      shikong: '寅卯',
      valueStarPalace: 8,
      valueDoorPalace: 2,
    });
    expect(result.palaces[0]).toMatchObject({
      skyGan: '丙',
      groundGan: '辛',
      star: '天英',
      door: '休门',
      god: '九地',
      wuxing: '木',
      branches: ['辰', '巳'],
      emptyMarkers: [],
      palaceFlags: [],
    });
  });

  it.each([
    '1990-12-19T09:30:00+08:00',
    '1991-04-03T09:30:00+08:00',
    '2001-08-27T09:30:00+08:00',
    '2020-06-08T10:25:00+08:00',
    '2024-03-15T09:30:00+08:00',
    '2024-03-15T23:30:00+08:00',
    '2024-08-15T09:30:00+08:00',
    '2026-12-11T09:30:00+08:00',
  ])('satisfies all Zhuanpan Chaibu invariants at %s', (timestamp) => {
    const q = generateQimenChart(new Date(timestamp));
    const meta = q.meta!;
    const byPos = new Map(q.palaces.map((palace) => [palace.position, palace]));

    expect(LIUJIA[meta.xunHead]).toBe(meta.xunHeadGan);

    // Stars & doors ALWAYS rotate clockwise regardless of 阳遁/阴遁
    const starStart = STARS_CW.indexOf(byPos.get(RING_CW[0])!.star as (typeof STARS_CW)[number]);
    const doorStart = DOORS_CW.indexOf(byPos.get(RING_CW[0])!.door as (typeof DOORS_CW)[number]);
    for (let i = 0; i < 8; i += 1) {
      expect(byPos.get(RING_CW[i])!.star).toBe(STARS_CW[(starStart + i) % 8]);
      expect(byPos.get(RING_CW[i])!.door).toBe(DOORS_CW[(doorStart + i) % 8]);
    }

    // Gods rotate clockwise in 阳遁 and counter-clockwise in 阴遁
    const godRing = q.yinYang === '阳' ? RING_CW : RING_CCW;
    const godStart = godRing.indexOf(meta.valueStarPalace as (typeof godRing)[number]);
    for (let i = 0; i < 8; i += 1) {
      expect(byPos.get(godRing[(godStart + i) % 8])!.god).toBe(GODS[i]);
    }

    // 值符随时干
    const zfPalace = byPos.get(meta.valueStarPalace)!;
    const hourStem = Array.from(meta.hourGanzhi)[0]!;
    const actualHourStem = hourStem === '甲' ? meta.xunHeadGan : hourStem;
    expect(zfPalace.god).toBe('值符');
    expect([zfPalace.skyGan, zfPalace.skyExtraGan]).toContain(meta.xunHeadGan);
    expect([zfPalace.groundGan, zfPalace.groundExtraGan]).toContain(actualHourStem);

    // 值使门落在 valueDoorPalace
    expect(byPos.get(meta.valueDoorPalace)!.door).toBe(q.valueDoor);

    // 中五寄坤二：仅天芮携带天盘寄干，且等于坤二地盘寄干
    const skyExtras = q.palaces.filter((palace) => Boolean(palace.skyExtraGan));
    expect(skyExtras).toHaveLength(1);
    expect(skyExtras[0]!.star).toBe('天芮');
    expect(skyExtras[0]!.skyExtraGan).toBe(byPos.get(2)!.groundExtraGan);
  });

  it('does not double-advance dayGanzhi during late Zi hour (23:00-23:59)', () => {
    const lateZi = generateQimenChart(new Date('2024-03-15T23:30:00+08:00'));
    const earlyZi = generateQimenChart(new Date('2024-03-16T00:30:00+08:00'));

    expect(lateZi.meta?.dayGanzhi).toBe('己卯');
    expect(earlyZi.meta?.dayGanzhi).toBe('己卯');
    expect(lateZi.ju).toBe(earlyZi.ju);
    expect(lateZi.yinYang).toBe(earlyZi.yinYang);
  });

  it('computes 击刑, 入墓, 门迫, and 空亡 palace flags accurately', () => {
    const q = generateQimenChart(new Date('1991-04-03T09:30:00+08:00'));
    const byPos = new Map(q.palaces.map((palace) => [palace.position, palace]));

    // 离9宫：辛(击刑) + 休门(水克火门迫)
    expect(byPos.get(9)!.palaceFlags).toEqual(expect.arrayContaining(['击刑', '门迫']));
    // 艮8宫：丁(入墓) + 空亡
    expect(byPos.get(8)!.palaceFlags).toEqual(expect.arrayContaining(['空亡', '入墓']));
    // 兑7宫：戊加丙（青龙返首），无四大凶态
    expect(byPos.get(7)!.palaceFlags).toEqual([]);
  });
});
