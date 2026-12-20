// 羽田空港 (RJTT) モチーフ：A滑走路 (34L/16R) + 中央T1/T2ターミナル + C滑走路 (34R/16L)

export const RUNWAYS = {
  A: {
    id: 'A',
    x: -95,
    northName: '34L', // -Z方向へ離着陸
    southName: '16R', // +Z方向へ離着陸
    taxiX: -65,       // 隣接平行誘導路のX座標
    holdX: -79,       // 滑走路手前待機位置X
    length: 300,
    width: 14,
    halfLength: 150,
    exitsNorth: [-42, -102], // 34L進入時の離脱Z
    exitsSouth: [42, 102],   // 16R進入時の離脱Z
  },
  C: {
    id: 'C',
    x: 95,
    northName: '34R',
    southName: '16L',
    taxiX: 65,
    holdX: 79,
    length: 300,
    width: 14,
    halfLength: 150,
    exitsNorth: [-42, -102],
    exitsSouth: [42, 102],
  },
  // B滑走路 (04/22：北側エリア・A/C滑走路北端Z=-150より北へ完全分離配置)
  B: {
    id: 'B',
    isAngled: true,
    northName: '22', // 北東(42, -242) -> 南西(-162, -172) 方向
    southName: '04', // 南西(-162, -172) -> 北東(42, -242) 方向
    startX: 42,
    startZ: -242,
    endX: -162,
    endZ: -172,
    centerX: -60,
    centerZ: -207,
    holdX: 45,
    holdZ: -224,
    length: 216,
    width: 13.0,
    dirX: -0.9459,
    dirZ: 0.3245,
    heading: 1.9013, // Math.atan2(204, -70) -> 機首(-Z)が南西22方向(-0.9459, +0.3245)を向く
  },
  // D滑走路 (05/23：南東沖の海上桟橋滑走路・羽田の離陸専用運用に対応)
  D: {
    id: 'D',
    isAngled: true,
    northName: '05', // 北風運用時：南西端(45, 258) -> 北東端(245, 192) へ海上離陸
    southName: '05', // 離陸専用として05運用
    startX: 45,
    startZ: 258,
    endX: 245,
    endZ: 192,
    centerX: 145,
    centerZ: 225,
    holdX: 43,
    holdZ: 244,
    length: 211,
    width: 13.5,
    dirX: 0.9496,    // (200 / 210.6)
    dirZ: -0.3134,   // (-66 / 210.6)
    heading: -1.252, // Math.atan2(-200, 66) -> 機首(-Z)が北東05方向を向く
  },
};

// 第1ターミナル (T1: 西側・JAL系) / 第2ターミナル (T2: 東側・ANA系) + 整備格納庫 (MAINT) + 貨物 (CARGO)
export const GATES = [
  { id: 'G11', label: 'Gate 11 (T1)', terminal: 'T1', kind: 'PAX',   side: 'A', x: -47, z: -42,  taxiX: -65, parkedHeading: -Math.PI / 2 },
  { id: 'G12', label: 'Gate 12 (T1)', terminal: 'T1', kind: 'PAX',   side: 'A', x: -47, z: 0,    taxiX: -65, parkedHeading: -Math.PI / 2 },
  { id: 'G13', label: 'Gate 13 (T1)', terminal: 'T1', kind: 'PAX',   side: 'A', x: -47, z: 42,   taxiX: -65, parkedHeading: -Math.PI / 2 },
  { id: 'G51', label: 'Gate 51 (T2)', terminal: 'T2', kind: 'PAX',   side: 'C', x: 47,  z: -42,  taxiX: 65,  parkedHeading: Math.PI / 2 },
  { id: 'G52', label: 'Gate 52 (T2)', terminal: 'T2', kind: 'PAX',   side: 'C', x: 47,  z: 0,    taxiX: 65,  parkedHeading: Math.PI / 2 },
  { id: 'G53', label: 'Gate 53 (T2)', terminal: 'T2', kind: 'PAX',   side: 'C', x: 47,  z: 42,   taxiX: 65,  parkedHeading: Math.PI / 2 },
  // 第3ターミナル (T3: 西側・国際線海外エアライン)
  { id: 'G105', label: 'Gate 105 (T3 INTL)', terminal: 'T3', kind: 'PAX', side: 'A', x: -138, z: -15, taxiX: -124, parkedHeading: Math.PI / 2 },
  { id: 'G106', label: 'Gate 106 (T3 INTL)', terminal: 'T3', kind: 'PAX', side: 'A', x: -138, z: 15,  taxiX: -124, parkedHeading: Math.PI / 2 },
  { id: 'G107', label: 'Gate 107 (T3 INTL)', terminal: 'T3', kind: 'PAX', side: 'A', x: -138, z: 45,  taxiX: -124, parkedHeading: Math.PI / 2 },
  // 西側 T3北 整備格納庫前エプロン（実物の羽田と同じくA滑走路西側・RWY16/B滑走路と完全非干渉）
  { id: 'M1',  label: 'JAL Maint Hangar', terminal: 'T1', kind: 'MAINT', side: 'A', x: -140, z: -72,  taxiX: -124, crossZ: -42, parkedHeading: Math.PI / 2 },
  { id: 'M2',  label: 'ANA Maint Hangar', terminal: 'T2', kind: 'MAINT', side: 'A', x: -140, z: -108, taxiX: -124, crossZ: -42, parkedHeading: Math.PI / 2 },
  // 南側 貨物エプロン（CARGO OPS）
  { id: 'C1',  label: 'Cargo Apron C1',   terminal: 'CARGO', kind: 'CARGO', side: 'C', x: 0,   z: 147,  taxiX: 65,  crossZ: 130,  parkedHeading: Math.PI },
];

export const AIRLINES = [
  // 国内線 (T1 / T2) — 羽田の実運航に合わせて ANA・JAL を主役に重み付け
  { code: 'ANA', iata: 'NH', callsign: 'All Nippon', name: 'ANA', terminal: 'T2', intl: false, weight: 30, primary: 0x0b3d91, accent: 0x1e90ff, tail: 0x0b3d91 },
  { code: 'JAL', iata: 'JL', callsign: 'Japan Air',  name: 'JAL', terminal: 'T1', intl: false, weight: 30, primary: 0xd91e2a, accent: 0xffffff, tail: 0xd91e2a },
  { code: 'SKY', iata: 'BC', callsign: 'Skymark',    name: 'SKY', terminal: 'T1', intl: false, weight: 7,  primary: 0x004ea2, accent: 0xffd700, tail: 0x004ea2 },
  { code: 'ADO', iata: 'HD', callsign: 'Air Do',     name: 'ADO', terminal: 'T2', intl: false, weight: 6,  primary: 0x00a0e9, accent: 0xffd100, tail: 0x00a0e9 },
  { code: 'SFJ', iata: '7G', callsign: 'Starflyer',  name: 'SFJ', terminal: 'T1', intl: false, weight: 5,  primary: 0x181a1f, accent: 0xe6e6e6, tail: 0x111318 },
  { code: 'SNA', iata: '6J', callsign: 'Solaseed',   name: 'SNA', terminal: 'T2', intl: false, weight: 4,  primary: 0x65a30d, accent: 0xd9f99d, tail: 0x65a30d },
  // 国際線海外エアライン (T3) — 全体の約18%
  { code: 'UAL', iata: 'UA', callsign: 'United',     name: 'UAL', terminal: 'T3', intl: true,  weight: 3,  primary: 0x005daa, accent: 0x60a5fa, tail: 0x003366 },
  { code: 'DAL', iata: 'DL', callsign: 'Delta',      name: 'DAL', terminal: 'T3', intl: true,  weight: 3,  primary: 0x003366, accent: 0xc8102e, tail: 0x002244 },
  { code: 'SIA', iata: 'SQ', callsign: 'Singapore',  name: 'SIA', terminal: 'T3', intl: true,  weight: 3,  primary: 0x1d3557, accent: 0xf59e0b, tail: 0x1d3557 },
  { code: 'BAW', iata: 'BA', callsign: 'Speedbird',  name: 'BAW', terminal: 'T3', intl: true,  weight: 3,  primary: 0x075aaa, accent: 0xef4444, tail: 0x1e3a8a },
  { code: 'AFR', iata: 'AF', callsign: 'Air France', name: 'AFR', terminal: 'T3', intl: true,  weight: 3,  primary: 0x002157, accent: 0xef4444, tail: 0xf8fafc },
  { code: 'KAL', iata: 'KE', callsign: 'Korean Air', name: 'KAL', terminal: 'T3', intl: true,  weight: 3,  primary: 0x009fe3, accent: 0xe11d48, tail: 0x009fe3 },
];

export function pickWeightedAirline(pool = AIRLINES) {
  const total = pool.reduce((sum, a) => sum + (a.weight || 1), 0);
  let r = Math.random() * total;
  for (const a of pool) {
    r -= a.weight || 1;
    if (r <= 0) return a;
  }
  return pool[0];
}

export const DESTINATIONS_INTL = [
  { en: 'Los Angeles (LAX)',   jp: 'ロサンゼルス' },
  { en: 'San Francisco (SFO)', jp: 'サンフランシスコ' },
  { en: 'London (LHR)',        jp: 'ロンドン' },
  { en: 'Paris (CDG)',         jp: 'パリ' },
  { en: 'Singapore (SIN)',     jp: 'シンガポール' },
  { en: 'Seoul (ICN)',         jp: 'ソウル仁川' },
  { en: 'Honolulu (HNL)',      jp: 'ホノルル' },
  { en: 'New York (JFK)',      jp: 'ニューヨーク' },
];

export const DESTINATIONS = [
  { en: 'Sapporo (CTS)', jp: '新千歳' },
  { en: 'Osaka (ITM)',   jp: '伊丹' },
  { en: 'Fukuoka (FUK)', jp: '福岡' },
  { en: 'Okinawa (OKA)', jp: '那覇' },
  { en: 'Miyako (MMY)',  jp: '宮古' },
  { en: 'Miyazaki (KMI)', jp: '宮崎' },
  { en: 'Kobe (UKB)',    jp: '神戸' },
  { en: 'Toyama (TOY)',  jp: '富山' },
  { en: 'Kagoshima (KOJ)', jp: '鹿児島' },
  { en: 'Hiroshima (HIJ)', jp: '広島' },
  { en: 'Komatsu (KMQ)', jp: '小松' },
  { en: 'Nagasaki (NGS)', jp: '長崎' },
];

// ゆったり落ち着いてさばける進入速度・物理パラメータ
export const AIRCRAFT_CLASSES = {
  HEAVY: {
    code: 'H',
    label: 'HEAVY',
    models: ['B789', 'B77W', 'A359', 'B748', 'A380'],
    scale: 1.25,
    approachSpeed: 11.5,
    minApproachSpeed: 8.0,
    takeoffAccel: 6.2,
    vrSpeed: 30,
    brakeDecel: 7.2,
    wakeDuration: 24,
    score: 200,
  },
  MEDIUM: {
    code: 'M',
    label: 'MEDIUM',
    models: ['B738', 'A321', 'A320'],
    scale: 0.96,
    approachSpeed: 10.2,
    minApproachSpeed: 7.2,
    takeoffAccel: 7.5,
    vrSpeed: 26,
    brakeDecel: 8.6,
    wakeDuration: 14,
    score: 150,
  },
  LIGHT: {
    code: 'L',
    label: 'LIGHT',
    models: ['DH8D', 'ATR72', 'CRJ7', 'E170'],
    scale: 0.80,
    approachSpeed: 9.0,
    minApproachSpeed: 6.5,
    takeoffAccel: 8.8,
    vrSpeed: 22,
    brakeDecel: 10.5,
    wakeDuration: 7,
    score: 120,
  },
};

export const TRAFFIC_LEVELS = {
  LOW:    { label: '少',   intervalMin: 62, intervalRange: 20, maxArr: 2 },
  NORMAL: { label: '標準', intervalMin: 40, intervalRange: 16, maxArr: 2 },
  HIGH:   { label: '多',   intervalMin: 22, intervalRange: 12, maxArr: 3 },
};

export function isWakeDangerous(wakeClass, followerClass) {
  if (!wakeClass) return false;
  if (wakeClass === 'HEAVY' && (followerClass === 'MEDIUM' || followerClass === 'LIGHT')) return true;
  if (wakeClass === 'MEDIUM' && followerClass === 'LIGHT') return true;
  return false;
}

export const TIME_MODES = {
  DUSK: {
    name: 'DUSK',
    label: '夕暮れ',
    skyTop: 0x0f1e38,
    skyHorizon: 0xb8684b,
    fogColor: 0x6b4b4c,
    fogDensity: 0.00095,
    sunColor: 0xffa06b,
    sunIntensity: 1.45,
    ambientColor: 0x627394,
    ambientIntensity: 0.9,
    waterColor: 0x162638,
    lightsOn: true,
  },
  NIGHT: {
    name: 'NIGHT',
    label: '夜間',
    skyTop: 0x040814,
    skyHorizon: 0x111d33,
    fogColor: 0x0e182b,
    fogDensity: 0.0011,
    sunColor: 0x7a99e0,
    sunIntensity: 0.45,
    ambientColor: 0x2a3b5c,
    ambientIntensity: 0.65,
    waterColor: 0x07101f,
    lightsOn: true,
  },
  DAY: {
    name: 'DAY',
    label: '昼間',
    skyTop: 0x4b85bd,
    skyHorizon: 0xc2d8eb,
    fogColor: 0xbcd3e6,
    fogDensity: 0.00072,
    sunColor: 0xfff8ec,
    sunIntensity: 2.15,
    ambientColor: 0x9ab8d4,
    ambientIntensity: 1.15,
    waterColor: 0x264b6e,
    lightsOn: false,
  },
};
