import type {
  NewsDirectionCandidate,
  NewsDirectionSectorFlow,
  NewsItem,
  NewsRatingDirection,
  NewsRatingLevel,
} from "@/lib/contracts/dragon-head-v2";

export type NewsDirectionConfig = {
  key: string;
  name: string;
  bk: string;
  bk2: string[];
  core: string[];
  aux: string[];
  lead: string[];
  us: Array<{ c: string; n: string }>;
  refs: Array<{ c: string; n: string }>;
};

export const NEWS_DIRECTIONS: readonly NewsDirectionConfig[] = [
  {
    "key": "power",
    "name": "电力设备/储能/抽蓄",
    "bk": "BK0428",
    "bk2": [
      "BK0588",
      "BK0989",
      "BK1031"
    ],
    "core": [
      "电力",
      "电网",
      "储能",
      "抽水蓄能",
      "抽蓄",
      "光伏",
      "风电",
      "核电",
      "特高压",
      "新型电力系统",
      "充电桩",
      "绿电",
      "电厂",
      "输电",
      "变电",
      "虚拟电厂",
      "微电网",
      "光热",
      "新能源",
      "水网",
      "水利",
      "灌溉",
      "调峰",
      "沙戈荒",
      "大基地",
      "热电",
      "供热",
      "锅炉",
      "管道",
      "输变电",
      "配电",
      "充电",
      "氢能",
      "弃风",
      "消纳",
      "电站",
      "水电"
    ],
    "aux": [
      "装机",
      "并网",
      "投产",
      "投资",
      "开工",
      "中标",
      "容量",
      "发电",
      "电力设备",
      "迎峰度夏",
      "用电量",
      "机组",
      "全容量",
      "建设",
      "亿元",
      "项目"
    ],
    "lead": [
      "特高压",
      "新型电力系统",
      "电网投资"
    ],
    "us": [],
    "refs": [
      {
        "c": "sz002266",
        "n": "浙富控股"
      },
      {
        "c": "sz002202",
        "n": "金风科技"
      },
      {
        "c": "sh600900",
        "n": "长江电力"
      },
      {
        "c": "sh600406",
        "n": "国电南瑞"
      },
      {
        "c": "sz300274",
        "n": "阳光电源"
      }
    ]
  },
  {
    "key": "consume",
    "name": "家电/消费/以旧换新",
    "bk": "BK0438",
    "bk2": [
      "BK0486",
      "BK0459"
    ],
    "core": [
      "消费",
      "以旧换新",
      "家电",
      "零售",
      "社零",
      "餐饮",
      "旅游",
      "出行",
      "票房",
      "促消费",
      "消费券",
      "服务消费",
      "汽车销量",
      "百货",
      "免税",
      "批零",
      "贴息",
      "贷款",
      "假日",
      "文旅",
      "酒店",
      "旅游消费",
      "大宗消费"
    ],
    "aux": [
      "补贴",
      "假期",
      "发放",
      "政策",
      "增长",
      "旺季",
      "销售额",
      "客流",
      "假日"
    ],
    "lead": [
      "以旧换新",
      "消费补贴",
      "服务消费"
    ],
    "us": [],
    "refs": [
      {
        "c": "sh600690",
        "n": "海尔智家"
      },
      {
        "c": "sz000651",
        "n": "格力电器"
      },
      {
        "c": "sz000333",
        "n": "美的集团"
      },
      {
        "c": "sz002242",
        "n": "九阳股份"
      },
      {
        "c": "sh600519",
        "n": "贵州茅台"
      }
    ]
  },
  {
    "key": "cpo",
    "name": "光模块/CPO",
    "bk": "BK0448",
    "bk2": [
      "BK1134",
      "BK0960"
    ],
    "core": [
      "光模块",
      "CPO",
      "硅光",
      "光通信",
      "光芯片",
      "800G",
      "1.6T",
      "光器件",
      "DWDM",
      "EDFA",
      "光迅",
      "光库",
      "薄膜铌酸锂",
      "算力网",
      "通信网",
      "六张网",
      "新一代通信"
    ],
    "aux": [
      "算力",
      "大模型",
      "AI服务器",
      "GPU",
      "液冷",
      "英伟达",
      "AI集群",
      "智算",
      "推理",
      "数据中心",
      "交换机",
      "带宽"
    ],
    "lead": [
      "CPO",
      "光模块",
      "硅光"
    ],
    "us": [
      {
        "c": "usLITE",
        "n": "Lumentum"
      },
      {
        "c": "usCOHR",
        "n": "Coherent"
      },
      {
        "c": "usAVGO",
        "n": "博通"
      }
    ],
    "refs": [
      {
        "c": "sz300308",
        "n": "中际旭创"
      },
      {
        "c": "sz300502",
        "n": "新易盛"
      },
      {
        "c": "sh688498",
        "n": "源杰科技"
      },
      {
        "c": "sh600487",
        "n": "亨通光电"
      },
      {
        "c": "sz002281",
        "n": "光迅科技"
      }
    ]
  },
  {
    "key": "space",
    "name": "商业航天",
    "bk": "BK0480",
    "bk2": [],
    "core": [
      "商业航天",
      "航天",
      "卫星",
      "火箭",
      "北斗",
      "遥感",
      "空间站",
      "低轨",
      "运载",
      "发射",
      "星座",
      "导弹",
      "军贸"
    ],
    "aux": [
      "首飞",
      "发射成功",
      "组网",
      "订单",
      "招标",
      "中标",
      "测运控",
      "地面站"
    ],
    "lead": [
      "商业航天",
      "卫星互联网",
      "火箭"
    ],
    "us": [
      {
        "c": "usSPCX",
        "n": "SpaceX"
      }
    ],
    "refs": [
      {
        "c": "sh603131",
        "n": "上海沪工"
      },
      {
        "c": "sz002025",
        "n": "航天电器"
      },
      {
        "c": "sh600118",
        "n": "中国卫星"
      },
      {
        "c": "sz300101",
        "n": "振芯科技"
      }
    ]
  },
  {
    "key": "metal",
    "name": "有色/铜金",
    "bk": "BK0478",
    "bk2": [
      "BK1029",
      "BK0727"
    ],
    "core": [
      "有色",
      "铜",
      "铝",
      "黄金",
      "稀土",
      "锂",
      "钴",
      "镍",
      "矿产",
      "找矿",
      "钼",
      "锌",
      "铁矿",
      "锡",
      "白银",
      "有色金属",
      "铜金",
      "冶炼",
      "钢价"
    ],
    "aux": [
      "涨价",
      "减产",
      "扩产",
      "新增储量",
      "精矿",
      "冶炼",
      "产能",
      "库存",
      "金价",
      "矿",
      "金属",
      "钢铁"
    ],
    "lead": [
      "铜金",
      "稀土",
      "黄金"
    ],
    "us": [
      {
        "c": "usFCX",
        "n": "自由港铜金"
      },
      {
        "c": "usNEM",
        "n": "纽蒙特"
      },
      {
        "c": "usGLD",
        "n": "黄金ETF"
      },
      {
        "c": "usAA",
        "n": "美国铝业"
      }
    ],
    "refs": [
      {
        "c": "sh601899",
        "n": "紫金矿业"
      },
      {
        "c": "sz000630",
        "n": "铜陵有色"
      },
      {
        "c": "sh603993",
        "n": "洛阳钼业"
      },
      {
        "c": "sh600547",
        "n": "山东黄金"
      }
    ]
  },
  {
    "key": "storage",
    "name": "存储/内存",
    "bk": "BK1037",
    "bk2": [],
    "core": [
      "存储芯片",
      "DRAM",
      "NAND",
      "HBM",
      "闪存",
      "内存",
      "固态硬盘",
      "SSD",
      "eMMC",
      "UFS",
      "美光",
      "闪迪",
      "长江存储",
      "长鑫"
    ],
    "aux": [
      "涨价",
      "扩产",
      "减产",
      "产能",
      "服务器",
      "手机出货",
      "模组",
      "控制器"
    ],
    "lead": [
      "HBM",
      "存储涨价",
      "DRAM"
    ],
    "us": [
      {
        "c": "usWDC",
        "n": "西部数据"
      },
      {
        "c": "usSTX",
        "n": "希捷"
      },
      {
        "c": "usSNDK",
        "n": "闪迪"
      },
      {
        "c": "usMU",
        "n": "美光"
      }
    ],
    "refs": [
      {
        "c": "sh688008",
        "n": "澜起科技"
      },
      {
        "c": "sz301308",
        "n": "江波龙"
      },
      {
        "c": "sh603986",
        "n": "兆易创新"
      }
    ]
  },
  {
    "key": "semis",
    "name": "AI算力/半导体",
    "bk": "BK1036",
    "bk2": [],
    "core": [
      "半导体",
      "芯片",
      "晶圆",
      "先进制程",
      "封装",
      "光刻",
      "EDA",
      "流片",
      "制程",
      "晶圆厂",
      "IC设计",
      "国产替代",
      "GPU",
      "HBM",
      "EDA工具",
      "碳化硅",
      "氮化镓",
      "标准",
      "国标",
      "自主可控",
      "信创",
      "工业互联网",
      "数字化",
      "智能化",
      "算力网",
      "数字经济"
    ],
    "aux": [
      "算力",
      "存储",
      "AI芯片",
      "英伟达",
      "台积电",
      "三星",
      "内存接口",
      "产能",
      "设备",
      "材料"
    ],
    "lead": [
      "先进制程",
      "国产替代",
      "算力芯片"
    ],
    "us": [
      {
        "c": "usNVDA",
        "n": "英伟达"
      },
      {
        "c": "usAMD",
        "n": "AMD"
      },
      {
        "c": "usTSM",
        "n": "台积电"
      },
      {
        "c": "usAVGO",
        "n": "博通"
      },
      {
        "c": "usARM",
        "n": "ARM"
      },
      {
        "c": "usMRVL",
        "n": "迈威尔"
      }
    ],
    "refs": [
      {
        "c": "sh688256",
        "n": "寒武纪"
      },
      {
        "c": "sh688041",
        "n": "海光信息"
      },
      {
        "c": "sh688981",
        "n": "中芯国际"
      }
    ]
  },
  {
    "key": "tesla",
    "name": "特斯拉链/机器人",
    "bk": "BK0493",
    "bk2": [],
    "core": [
      "特斯拉",
      "人形机器人",
      "机器人",
      "自动驾驶",
      "智能驾驶",
      "Optimus",
      "激光雷达",
      "具身智能",
      "FSD"
    ],
    "aux": [
      "Model",
      "工厂",
      "量产",
      "发布",
      "供应链",
      "订单",
      "交付",
      "纯电"
    ],
    "lead": [
      "人形机器人",
      "特斯拉链",
      "自动驾驶"
    ],
    "us": [
      {
        "c": "usTSLA",
        "n": "特斯拉"
      }
    ],
    "refs": [
      {
        "c": "sh601689",
        "n": "拓普集团"
      },
      {
        "c": "sz002050",
        "n": "三花智控"
      }
    ]
  },
  {
    "key": "oil",
    "name": "石油石化",
    "bk": "BK0464",
    "bk2": [],
    "core": [
      "石油",
      "原油",
      "天然气",
      "油气",
      "炼化",
      "油价",
      "OPEC",
      "成品油",
      "LNG",
      "柴油",
      "汽油",
      "页岩油",
      "油服",
      "钻井",
      "管网",
      "油气管线",
      "接收站",
      "输油",
      "储备",
      "注碳",
      "封存",
      "气田",
      "油田",
      "原油储备",
      "炼厂"
    ],
    "aux": [
      "涨价",
      "减产",
      "投产",
      "出口",
      "进口",
      "释放",
      "库存",
      "地缘",
      "霍尔木兹",
      "欧佩克"
    ],
    "lead": [
      "油气",
      "油价",
      "原油"
    ],
    "us": [
      {
        "c": "usXOM",
        "n": "埃克森美孚"
      },
      {
        "c": "usCVX",
        "n": "雪佛龙"
      }
    ],
    "refs": [
      {
        "c": "sh601857",
        "n": "中国石油"
      },
      {
        "c": "sh600028",
        "n": "中国石化"
      },
      {
        "c": "sh600938",
        "n": "中国海油"
      }
    ]
  },
  {
    "key": "pharma",
    "name": "创新药/生物制品",
    "bk": "BK0465",
    "bk2": [],
    "core": [
      "创新药",
      "生物制品",
      "疫苗",
      "医保",
      "集采",
      "药品",
      "临床",
      "CXO",
      "中药",
      "医疗器械",
      "生物医药",
      "CAR-T",
      "GLP-1",
      "减肥药",
      "创新药械",
      "药企"
    ],
    "aux": [
      "获批",
      "上市",
      "研发",
      "出海",
      "授权",
      "涨价",
      "医保谈判",
      "专利"
    ],
    "lead": [
      "创新药",
      "减肥药",
      "集采"
    ],
    "us": [
      {
        "c": "usMRNA",
        "n": "莫德纳"
      }
    ],
    "refs": [
      {
        "c": "sh600276",
        "n": "恒瑞医药"
      },
      {
        "c": "sh688235",
        "n": "百济神州"
      },
      {
        "c": "sh688180",
        "n": "君实生物"
      }
    ]
  }
];

export const NOISE_WORDS: readonly string[] = ["收涨","收跌","收盘","指数集体","盘中","午评","收评","涨幅榜","跌幅榜","成交额","换手率","涨停板","跌停","财报","营收","净利","业绩预告","股东大会","减持公告","招股","IPO","上市申请","集体诉讼","律师","盘前异动","快速反弹","异动","拉升","跳水","创新高","创新低","成交","报","点位"];

export const NEG_WORDS: readonly string[] = [
  "遭袭", "遇袭", "爆炸", "事故", "停产", "减产", "下滑", "风险", "约谈", "处罚",
  "调查", "收紧", "限制", "制裁", "关税", "违规", "暴跌", "警示", "冲突", "裁员",
  "破产", "拖欠", "不足", "取消", "推迟", "终止", "失败", "过剩", "承压", "下行",
  "走低", "亏", "下降", "滞留", "封锁", "中断", "停牌", "减持", "质押", "立案",
  "问询", "退市", "亏损", "预亏", "商誉减值", "计提", "解禁", "诉讼", "仲裁",
  "冻结", "违约", "逾期", "停售", "限售", "辞职", "离任", "免职", "换帅", "失信",
  "被执行", "追责", "责令", "整顿", "叫停", "撤回", "驳回", "否决", "流失", "萎缩",
  "折价", "停业", "整改", "塌陷", "爆雷",
];

export const POLICY_WORDS: readonly string[] = [
  "国务院", "国常会", "中共中央", "中央经济工作会议", "发改委", "国家发展改革委",
  "工信部", "财政部", "能源局", "商务部", "人民银行", "央行", "国资委", "住建部",
  "农业农村部", "十五五", "规划", "专项", "试点", "印发", "通知", "意见", "方案",
  "部署", "出台", "政策", "会议", "决定",
];

export const MILE_WORDS: readonly string[] = [
  "首个", "首台", "首套", "首次", "首期", "最大", "突破", "投产", "并网", "量产",
  "全球首", "国内首", "标志着", "正式", "落地", "验收", "开工", "点火", "下线", "签约", "达成",
];

export const QUOTE_WORDS: readonly string[] = [
  "拟", "据悉", "知情人士", "传", "或将", "预计", "有望", "可能", "计划", "草案",
  "征求意见", "传出", "考虑", "寻求",
];

export const NEWS_LEVEL_META: Record<NewsRatingLevel, { cn: string; desc: string }> = {
  s: { cn: "S 强", desc: "消息面有量级 + 外盘同向 + 资金广度共振，三重共振" },
  a: { cn: "A 中强", desc: "消息明确、外盘或资金确认，重点跟踪" },
  b: { cn: "B 中", desc: "存在驱动但强度有限，需盘中验证" },
  c: { cn: "C 弱", desc: "信号偏弱，仅作备选观察" },
  n: { cn: "利空", desc: "利空明确，规避为主" },
};

const regexCache = new Map<string, RegExp | null>();

function getWordRegex(words: readonly string[]): RegExp | null {
  const key = words.join("|");
  if (regexCache.has(key)) return regexCache.get(key) ?? null;
  if (words.length === 0) {
    regexCache.set(key, null);
    return null;
  }
  const escaped = words.map((w) => w.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"));
  const compiled = new RegExp(escaped.join("|"), "i");
  regexCache.set(key, compiled);
  return compiled;
}

function hasAnyWord(words: readonly string[], text: string): boolean {
  for (const word of words) {
    if (text.includes(word)) return true;
  }
  return false;
}

export function classifyNewsText(text: string): string[] {
  const out: string[] = [];
  for (const dir of NEWS_DIRECTIONS) {
    const coreRe = getWordRegex(dir.core);
    if (coreRe?.test(text)) {
      out.push(dir.key);
    }
  }
  return out;
}

export function isNoiseNews(text: string): boolean {
  let count = 0;
  for (const word of NOISE_WORDS) {
    if (text.includes(word)) {
      count += 1;
      if (count >= 2) return true;
    }
  }
  return false;
}

export function looksNegativeNews(text: string): boolean {
  for (const word of NEG_WORDS) {
    if (!text.includes(word)) continue;
    if (word === "调查" && !/被调查|立案调查|接受调查|调查发现/.test(text)) continue;
    if (word === "不足" && !/资金不足|人手不足|供给不足/.test(text)) continue;
    return true;
  }
  return false;
}

export function extractNewsTags(text: string, neg: boolean): string[] {
  const tags: string[] = [];
  if (hasAnyWord(POLICY_WORDS, text)) tags.push("政策");
  if (hasAnyWord(MILE_WORDS, text)) tags.push("里程碑");
  if (hasAnyWord(QUOTE_WORDS, text)) tags.push("传闻/待定");
  if (neg) tags.push("利空");
  if (/\d/.test(text)) tags.push("有数据");
  return tags;
}

export function scoreNewsItem(text: string, sourceWeight: number): number {
  let score = Math.max(5, sourceWeight || 8);
  if (hasAnyWord(POLICY_WORDS, text)) score *= 1.75;
  if (hasAnyWord(MILE_WORDS, text)) score *= 1.45;
  if (hasAnyWord(QUOTE_WORDS, text)) score *= 0.7;
  if (/\d/.test(text)) score *= 1.12;
  return Math.round(score * 100) / 100;
}

export function fmtPctText(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "--";
  return `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
}

export function fmtFlowYuanText(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "--";
  const abs = Math.abs(v);
  if (abs >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(v / 1e4).toFixed(0)}万`;
  return v.toFixed(0);
}

export function buildNewsItem(params: {
  id: string;
  date: string;
  time: string;
  title: string;
  digest?: string;
  src: string;
  srcId: string;
  url?: string;
  weight: number;
}): NewsItem | null {
  const title = params.title.trim();
  const digest = (params.digest ?? "").trim();
  if (!title && !digest) return null;
  const combined = `${title} ${digest}`.trim();
  const dirs = classifyNewsText(combined);
  if (dirs.length === 0) return null;
  if (isNoiseNews(combined)) return null;
  const neg = looksNegativeNews(combined);
  const tags = extractNewsTags(combined, neg);
  const score = scoreNewsItem(combined, params.weight);
  return {
    id: params.id,
    date: params.date,
    time: params.time,
    title: title || digest.slice(0, 80),
    digest: digest || title,
    dirs,
    neg,
    src: params.src,
    srcId: params.srcId,
    url: params.url ?? "",
    weight: params.weight,
    tags,
    score,
  };
}

export function matchDragonCandidatesForDirection(
  dir: NewsDirectionConfig,
  candidates: Array<NewsDirectionCandidate & { concepts?: string }>,
): NewsDirectionCandidate[] {
  const keywords = Array.from(new Set([...dir.lead, ...dir.core, dir.name.split("/")[0] ?? ""])).filter(
    (k) => k && k.length >= 2,
  );
  const refCodes = new Set(dir.refs.map((r) => r.c.replace(/^[a-z]+/i, "")));
  const scored: Array<{ candidate: NewsDirectionCandidate; score: number }> = [];

  for (const item of candidates) {
    const blob = [item.name, item.industry, item.concepts ?? ""].join(" ");
    let hits = 0;
    for (const kw of keywords) {
      if (blob.includes(kw)) hits += 1;
    }
    if (refCodes.has(item.code)) hits += 2;
    if (hits === 0) continue;

    const poolBonus = item.poolBadges.length * 4;
    const scoreBonus = (item.finalScore ?? item.geneScore ?? 0) / 10;
    scored.push({
      candidate: {
        code: item.code,
        name: item.name,
        market: item.market,
        price: item.price,
        pct: item.pct,
        industry: item.industry,
        poolBadges: item.poolBadges,
        geneScore: item.geneScore,
        finalScore: item.finalScore,
      },
      score: hits * 10 + poolBonus + scoreBonus,
    });
  }

  scored.sort((a, b) => b.score - a.score || b.candidate.pct - a.candidate.pct);
  return scored.slice(0, 6).map((entry) => entry.candidate);
}

export function rateNewsDirections(params: {
  news: NewsItem[];
  usQuotesByCode: Record<string, { pct: number | null; name?: string }>;
  cnPctByCode: Record<string, number | null>;
  sectorFlowsByKey: Record<string, NewsDirectionSectorFlow>;
  dragonCandidates: Array<NewsDirectionCandidate & { concepts?: string }>;
}): NewsRatingDirection[] {
  const { news, usQuotesByCode, cnPctByCode, sectorFlowsByKey, dragonCandidates } = params;
  const levelOrder: Record<NewsRatingLevel, number> = { s: 4, a: 3, b: 2, c: 1, n: 0 };

  const rated = NEWS_DIRECTIONS.map((dir): NewsRatingDirection => {
    const usStocks: Array<{ code: string; name: string; pct: number }> = [];
    let usSum = 0;
    let topUs: { code: string; name: string; pct: number } | null = null;

    for (const u of dir.us) {
      const pct = usQuotesByCode[u.c]?.pct ?? null;
      if (pct != null && Number.isFinite(pct)) {
        const entry = { code: u.c, name: u.n, pct: Math.round(pct * 100) / 100 };
        usStocks.push(entry);
        usSum += entry.pct;
        if (!topUs || Math.abs(entry.pct) > Math.abs(topUs.pct)) {
          topUs = entry;
        }
      }
    }
    const usAvg = usStocks.length > 0 ? usSum / usStocks.length : null;

    const dirNews = news.filter((item) => item.dirs.includes(dir.key));
    const posNews = dirNews.filter((item) => !item.neg);
    const negNews = dirNews.filter((item) => item.neg);

    let msgP = 0;
    posNews.slice(0, 8).forEach((item, idx) => {
      msgP += item.score * (1 / (1 + idx * 0.14));
    });
    msgP = Math.min(msgP, 55);

    let usScore = 0;
    if (topUs) usScore += Math.min(Math.abs(topUs.pct), 8) * 3.0 * Math.sign(topUs.pct);
    if (usAvg != null) usScore += Math.min(Math.abs(usAvg), 6) * 2.0 * Math.sign(usAvg);

    let sectorFlow: NewsDirectionSectorFlow | null = sectorFlowsByKey[dir.key] ?? null;
    const refStocks = dir.refs.map((ref) => {
      const bareCode = ref.c.replace(/^[a-z]+/i, "");
      const pct = cnPctByCode[bareCode] ?? cnPctByCode[ref.c] ?? null;
      return {
        code: bareCode,
        name: ref.n,
        pct: pct != null && Number.isFinite(pct) ? Math.round(pct * 100) / 100 : null,
      };
    });

    if (!sectorFlow) {
      const validPcts = refStocks
        .map((r) => r.pct)
        .filter((v): v is number => v != null && Number.isFinite(v));
      if (validPcts.length > 0) {
        const up = validPcts.filter((v) => v > 0).length;
        const avg = validPcts.reduce((a, b) => a + b, 0) / validPcts.length;
        sectorFlow = {
          src: "breadth",
          up,
          down: validPcts.length - up,
          pct: Math.round(avg * 100) / 100,
          score: Math.max(-10, Math.min(avg, 10)) * 2.4 + (up / validPcts.length - 0.5) * 10,
        };
      }
    }

    const bkScore = sectorFlow ? sectorFlow.score : 0;
    const posScore = msgP + usScore * 0.9 + bkScore * 0.9;

    let negMsg = 0;
    negNews.forEach((item, idx) => {
      negMsg += item.score * (1 / (1 + idx * 0.14));
    });
    negMsg = Math.min(negMsg, 45);
    const brAvg = sectorFlow?.pct ?? null;
    const negScore =
      negMsg * 1.05 +
      (usAvg != null && usAvg <= -1 ? Math.abs(usAvg) * 5 : 0) +
      (topUs && topUs.pct <= -5 ? Math.abs(topUs.pct) * 2.5 : 0) +
      (brAvg != null && brAvg <= -1 ? Math.abs(brAvg) * 4 : 0);

    let level: NewsRatingLevel;
    let finalScore: number;
    const reasons: Array<{ k: string; v: string }> = [];

    if (negScore >= posScore * 1.15 && negScore >= 18) {
      level = "n";
      finalScore = negScore;
      if (negMsg > 0) reasons.push({ k: "利空消息", v: `-${negMsg.toFixed(0)}` });
      if (usAvg != null && usAvg <= -1) reasons.push({ k: "外盘均值", v: fmtPctText(usAvg) });
      if (topUs && topUs.pct <= -5) reasons.push({ k: "关联美股", v: fmtPctText(topUs.pct) });
      if (sectorFlow?.src === "flow" && (sectorFlow.flowYuan ?? 0) < 0) {
        reasons.push({ k: "板块资金", v: fmtFlowYuanText(sectorFlow.flowYuan) });
      }
    } else if (posScore < 10) {
      level = "c";
      finalScore = posScore;
      reasons.push({ k: "信号偏弱", v: "无强驱动" });
    } else {
      finalScore = posScore;
      level = finalScore >= 62 ? "s" : finalScore >= 40 ? "a" : finalScore >= 22 ? "b" : "c";
      if (posNews.length > 0) reasons.push({ k: "消息面", v: `+${msgP.toFixed(0)}` });
      if (topUs) reasons.push({ k: "关联美股", v: fmtPctText(topUs.pct) });
      if (sectorFlow?.src === "flow") {
        reasons.push({
          k: "板块资金",
          v: `${(sectorFlow.flowYuan ?? 0) > 0 ? "+" : ""}${fmtFlowYuanText(sectorFlow.flowYuan)}`,
        });
        if (sectorFlow.ratioPct != null) {
          reasons.push({ k: "主力净占比", v: fmtPctText(sectorFlow.ratioPct) });
        }
      } else if (sectorFlow) {
        reasons.push({ k: "A股广度", v: `${sectorFlow.up}涨${sectorFlow.down}跌` });
      }
    }

    const matchedDragons = matchDragonCandidatesForDirection(dir, dragonCandidates);
    const meta = NEWS_LEVEL_META[level];

    return {
      key: dir.key,
      name: dir.name,
      bk: dir.bk,
      level,
      levelCn: meta.cn,
      levelDesc: meta.desc,
      score: Math.round(finalScore),
      factors: {
        msg: Math.round(msgP * 10) / 10,
        us: Math.round(usScore * 10) / 10,
        bk: Math.round(bkScore * 10) / 10,
        neg: Math.round(negMsg * 10) / 10,
      },
      reasons,
      usStocks: usStocks.sort((a, b) => b.pct - a.pct),
      sectorFlow,
      refStocks,
      matchedDragons,
      posNewsCount: posNews.length,
      negNewsCount: negNews.length,
      news: [...posNews, ...negNews].slice(0, 12),
    };
  });

  return rated.sort((a, b) => levelOrder[b.level] - levelOrder[a.level] || b.score - a.score);
}
