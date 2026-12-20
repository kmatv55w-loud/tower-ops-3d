import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RUNWAYS, GATES, TIME_MODES } from './config.js?v=24';

// 羽田空港島ベース用の高精細地面テクスチャ（落ち着いた空港芝＋舗装ムラ＋排水筋）
function createHanedaGroundTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#333d36';
  ctx.fillRect(0, 0, 512, 512);

  // 微妙な土壌・草地の明暗パッチ
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const g = 46 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgba(${Math.floor(g * 0.82)}, ${g}, ${Math.floor(g * 0.8)}, 0.45)`;
    ctx.fillRect(x, y, 4, 4);
  }
  // 空港特有のメンテナンス区画線・排水溝の細い筋
  ctx.strokeStyle = 'rgba(28, 34, 30, 0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 18);
  tex.anisotropy = 8;
  return tex;
}

// プロシージャル滑走路テクスチャ（タイヤ痕・ゼブラ・34L/16R または 34R/16L 表記）
function createRunwayTexture(northLabel, southLabel) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 4096;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#25282e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * canvas.width;
    const y = Math.random() * canvas.height;
    const v = 30 + Math.floor(Math.random() * 22);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 3);
  }

  // 両端の接地帯タイヤ痕（ラバーマーク）
  const drawSkidMarks = (startY, dir) => {
    const grad = ctx.createLinearGradient(0, startY, 0, startY + dir * 720);
    grad.addColorStop(0, 'rgba(10,11,14,0)');
    grad.addColorStop(0.25, 'rgba(10,11,14,0.68)');
    grad.addColorStop(0.65, 'rgba(12,13,16,0.42)');
    grad.addColorStop(1, 'rgba(12,13,16,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(150, Math.min(startY, startY + dir * 720), 212, 720);
  };
  drawSkidMarks(260, 1);
  drawSkidMarks(canvas.height - 260, -1);

  ctx.fillStyle = '#e8edf5';
  ctx.fillRect(26, 20, 10, canvas.height - 40);
  ctx.fillRect(canvas.width - 36, 20, 10, canvas.height - 40);

  const drawThreshold = (yStart) => {
    const stripes = 8;
    const stripeW = 24;
    const gap = 22;
    const totalW = stripes * stripeW + (stripes - 1) * gap;
    const startX = (canvas.width - totalW) / 2;
    for (let i = 0; i < stripes; i++) {
      ctx.fillRect(startX + i * (stripeW + gap), yStart, stripeW, 130);
    }
  };
  drawThreshold(60);
  drawThreshold(canvas.height - 190);

  // 南端（+Z側 -> 北向き離着陸用: 34L / 34R）
  const nNum = northLabel.slice(0, 2);
  const nSide = northLabel.slice(2);
  ctx.save();
  ctx.font = 'bold 110px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#edf2f7';
  ctx.fillText(nNum, canvas.width / 2, canvas.height - 300);
  ctx.font = 'bold 76px monospace';
  ctx.fillText(nSide, canvas.width / 2, canvas.height - 400);
  ctx.restore();

  // 北端（-Z側 -> 南向き離着陸用: 16R / 16L）
  const sNum = southLabel.slice(0, 2);
  const sSide = southLabel.slice(2);
  ctx.save();
  ctx.translate(canvas.width / 2, 300);
  ctx.rotate(Math.PI);
  ctx.font = 'bold 110px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#edf2f7';
  ctx.fillText(sNum, 0, 0);
  ctx.font = 'bold 76px monospace';
  ctx.fillText(sSide, 0, -100);
  ctx.restore();

  // センターライン
  for (let y = 520; y < canvas.height - 520; y += 150) {
    ctx.fillRect(canvas.width / 2 - 7, y, 14, 85);
  }

  // エイミングポイント & タッチダウンゾーン
  const drawAiming = (y) => {
    ctx.fillRect(96, y, 64, 190);
    ctx.fillRect(canvas.width - 160, y, 64, 190);
  };
  drawAiming(680);
  drawAiming(canvas.height - 870);

  [520, 980, 1180].forEach((offset) => {
    ctx.fillRect(110, offset, 26, 75);
    ctx.fillRect(canvas.width - 136, offset, 26, 75);
    ctx.fillRect(110, canvas.height - offset - 75, 26, 75);
    ctx.fillRect(canvas.width - 136, canvas.height - offset - 75, 26, 75);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  return tex;
}

// 看板・スポット番号の簡易テキストテクスチャ
function createSignTexture(text, bgColor, fgColor, w = 256, h = 64, fontSize = 36) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fgColor;
  ctx.font = `bold ${fontSize}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  return new THREE.CanvasTexture(c);
}

// ターミナル外壁のリアルなガラスカーテンウォールテクスチャ
function createTerminalFacadeTexture(warmTint = true) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');

  // 金属フレーム下地
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 512, 128);

  // 3フロア分のガラス窓パネル
  const cols = 32;
  const rows = 3;
  const padX = 2;
  const padY = 4;
  const cellW = 512 / cols;
  const cellH = 128 / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const lit = Math.random() > 0.28;
      if (lit) {
        ctx.fillStyle = warmTint
          ? `rgba(${225 + Math.floor(Math.random() * 25)}, ${185 + Math.floor(Math.random() * 30)}, 125, ${0.45 + Math.random() * 0.4})`
          : `rgba(${150 + Math.floor(Math.random() * 45)}, ${205 + Math.floor(Math.random() * 35)}, 245, ${0.45 + Math.random() * 0.4})`;
      } else {
        ctx.fillStyle = '#182436';
      }
      ctx.fillRect(col * cellW + padX, r * cellH + padY, cellW - padX * 2, cellH - padY * 2);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

// リアルな空港エプロン舗装テクスチャ（コンクリート目地・補修パッチ・オイル煤・GSEサービス車線破線）
function createConcreteApronTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#474f5b';
  ctx.fillRect(0, 0, 1024, 1024);

  // 1. コンクリートパネル目地と経年ムラ（濃い/明るい補修スラブをランダム配置）
  const step = 32;
  for (let y = 0; y < 1024; y += step) {
    for (let x = 0; x < 1024; x += step) {
      const isPatch = Math.random() < 0.09;
      const v = isPatch ? 84 + Math.floor(Math.random() * 14) : 60 + Math.floor(Math.random() * 14);
      ctx.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
    }
  }

  // 2. スポット周辺のタイヤ痕・オイル煤汚れ（放射状グラデーション）
  for (let i = 0; i < 24; i++) {
    const ox = Math.random() * 1024;
    const oy = Math.random() * 1024;
    const r = 24 + Math.random() * 48;
    const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
    g.addColorStop(0, 'rgba(18, 22, 28, 0.38)');
    g.addColorStop(1, 'rgba(18, 22, 28, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(ox - r, oy - r, r * 2, r * 2);
  }

  // 3. GSEサービス車両走行帯（白い実線＋破線レーン）
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
  ctx.lineWidth = 3;
  [128, 896].forEach((lx) => {
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, 1024);
    ctx.stroke();
    ctx.save();
    ctx.setLineDash([14, 14]);
    ctx.beginPath();
    ctx.moveTo(lx + 18, 0);
    ctx.lineTo(lx + 18, 1024);
    ctx.stroke();
    ctx.restore();
  });

  // 4. 細かなアスファルト骨材ノイズ
  for (let i = 0; i < 9000; i++) {
    const v = 45 + Math.floor(Math.random() * 40);
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 5);
  tex.anisotropy = 8;
  return tex;
}

// 視認性抜群の3D滑走路識別ビルボードプレート（RWY 34L / 34R / 05 等）
function createRunwayMarkerSprite(label, accentColor = '#38bdf8') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 80;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(7, 15, 29, 0.88)';
  ctx.fillRect(4, 4, 248, 72);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 248, 72);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 36px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 42);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
  );
  sp.scale.set(28, 8.8, 1);
  sp.renderOrder = 20;
  return sp;
}

// 空港緑地の自然な芝生テクスチャ
function createGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#253528';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 12000; i++) {
    const g = 42 + Math.floor(Math.random() * 26);
    ctx.fillStyle = `rgb(${Math.floor(g * 0.65)}, ${g}, ${Math.floor(g * 0.68)})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 12);
  return tex;
}

// 航空会社ごとのリアルな垂直尾翼デザインテクスチャ（キャッシュ付き）
const tailTexCache = new Map();
function getAirlineTailTexture(code) {
  if (tailTexCache.has(code)) return tailTexCache.get(code);
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');

  if (code === 'ANA') {
    ctx.fillStyle = '#0b3d91';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#1e90ff';
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.lineTo(128, 22);
    ctx.lineTo(128, 56);
    ctx.lineTo(0, 128);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic bold 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ANA', 66, 78);
  } else if (code === 'JAL') {
    // 白地に赤い鶴丸モチーフ
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#d91e2a';
    ctx.beginPath();
    ctx.arc(64, 66, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(64, 72, 20, Math.PI * 1.1, Math.PI * 1.9);
    ctx.fill();
    ctx.fillStyle = '#d91e2a';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('JAL', 64, 74);
  } else if (code === 'SKY') {
    ctx.fillStyle = '#004ea2';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ffd700';
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★', 64, 86);
  } else if (code === 'ADO') {
    ctx.fillStyle = '#00a0e9';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ffd100';
    ctx.fillRect(0, 74, 128, 54);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ADO', 64, 62);
  } else if (code === 'SFJ') {
    ctx.fillStyle = '#111318';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 58, 128, 14);
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SFJ', 64, 102);
  } else if (code === 'UAL') {
    ctx.fillStyle = '#003366';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(64, 68, 36, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('UA', 64, 76);
  } else if (code === 'DAL') {
    ctx.fillStyle = '#002244';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#c8102e';
    ctx.beginPath();
    ctx.moveTo(64, 24);
    ctx.lineTo(106, 100);
    ctx.lineTo(22, 100);
    ctx.closePath();
    ctx.fill();
  } else if (code === 'SIA') {
    ctx.fillStyle = '#1d3557';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(22, 92);
    ctx.lineTo(108, 34);
    ctx.lineTo(94, 92);
    ctx.closePath();
    ctx.fill();
  } else if (code === 'BAW') {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, 50, 128, 22);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 72, 128, 14);
  } else if (code === 'AFR') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#002157';
    ctx.fillRect(22, 18, 24, 96);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(72, 18, 26, 96);
  } else if (code === 'KAL') {
    ctx.fillStyle = '#009fe3';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(64, 66, 30, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.arc(64, 66, 30, Math.PI, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#65a30d';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#ecfccb';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(code, 64, 74);
  }

  const tex = new THREE.CanvasTexture(c);
  tailTexCache.set(code, tex);
  return tex;
}

// 東京湾の揺らぐ波のバンプマップ（水面のキラキラ反射用）
function createWaterBumpTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 6 + Math.random() * 18;
    const h = 1.5 + Math.random() * 3;
    const v = 90 + Math.floor(Math.random() * 90);
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}

// 旅客機の胴体テクスチャ（512x512：円周X・前後Yを厳密一致させた客室窓＋乗降ドア＋胴体側面エアラインロゴ）
const fuselageTexCache = new Map();
function createFuselageTexture(airline, isBlackBody) {
  const key = airline.code;
  if (fuselageTexCache.has(key)) return fuselageTexCache.get(key);

  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // 1. ベース胴体色（白 or スターフライヤー漆黒）
  ctx.fillStyle = isBlackBody ? '#181b22' : '#f4f7fb';
  ctx.fillRect(0, 0, 512, 512);

  // 2. 下面ベリー（u=0付近: X=0..68 & X=444..512 が機体真下）
  ctx.fillStyle = isBlackBody ? '#0e1016' : '#cbd5e1';
  ctx.fillRect(0, 0, 68, 512);
  ctx.fillRect(444, 0, 68, 512);

  const primaryCol = '#' + airline.primary.toString(16).padStart(6, '0');
  const accentCol = '#' + airline.accent.toString(16).padStart(6, '0');

  const titleMap = {
    ANA: 'ANA',
    JAL: 'JAPAN AIRLINES',
    SKY: 'SKYMARK',
    ADO: 'AIR DO',
    SFJ: 'STARFLYER',
    SNA: 'Solaseed Air',
    UAL: 'UNITED',
    DAL: 'DELTA',
    SIA: 'SINGAPORE',
    BAW: 'BRITISH AIRWAYS',
    AFR: 'AIR FRANCE',
    KAL: 'KOREAN AIR',
  };
  const titleText = titleMap[airline.code] || airline.name;

  // CylinderGeometry + rotateX(PI/2):
  //   Y=0 が後方(+Z)、Y=512 が前方(-Z)
  //   X=128 が右側面(+X)、X=384 が左側面(-X)
  // 左右両側面を描画するヘルパー
  const drawSide = (centerX, isRightSide) => {
    const bellyDir = isRightSide ? -1 : 1; // 下面(腹)側へのX方向
    const roofDir = -bellyDir;             // 上面(背中)側へのX方向

    // チートライン（窓の下側を走る航空会社カラー帯）
    ctx.fillStyle = primaryCol;
    ctx.fillRect(centerX + bellyDir * 14 - 4, 10, 8, 492);
    ctx.fillStyle = accentCol;
    ctx.fillRect(centerX + bellyDir * 21 - 2, 10, 4, 492);

    // 客室窓の列（前後方向 Y=36..476 に等間隔でクッキリ描画）
    for (let y = 38; y <= 474; y += 13) {
      // 主翼上やドア位置を少し空けてリアルな窓配置に
      if ((y > 54 && y < 74) || (y > 438 && y < 458)) continue;
      const wx = centerX + roofDir * 2;
      // 窓枠
      ctx.fillStyle = isBlackBody ? '#475569' : '#94a3b8';
      ctx.fillRect(wx - 6, y - 4, 12, 8);
      // 黒いガラス＋わずかな室内光
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(wx - 4.5, y - 3, 9, 6);
      ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
      ctx.fillRect(wx - 2.5, y - 2, 5, 4);
    }

    // 前後乗降ドア枠
    [64, 448].forEach((dy) => {
      ctx.strokeStyle = isBlackBody ? '#94a3b8' : '#64748b';
      ctx.lineWidth = 2;
      ctx.strokeRect(centerX - 10, dy - 9, 24, 18);
    });

    // 胴体前方側面の航空会社ロゴ文字（窓の上側：左右どちらから見ても正立して読める向き）
    ctx.save();
    ctx.translate(centerX + roofDir * 26, 335);
    ctx.rotate(isRightSide ? Math.PI / 2 : -Math.PI / 2);
    ctx.fillStyle = isBlackBody ? '#f8fafc' : primaryCol;
    ctx.font = titleText.length > 10 ? 'bold 21px sans-serif' : 'italic bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(titleText, 0, 0);
    ctx.restore();
  };

  drawSide(128, true);  // 右側面
  drawSide(384, false); // 左側面

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  fuselageTexCache.set(key, tex);
  return tex;
}

// 航空灯火のグロー（光のにじみ）スプライト用テクスチャ
function createGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.65)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// グラデーションスカイドーム
function createSkyDome(topColor, horizonColor) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      topColor: { value: new THREE.Color(topColor) },
      horizonColor: { value: new THREE.Color(horizonColor) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        float t = pow(max(h, 0.0), 0.55);
        gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 20), mat);
  return { mesh, mat };
}

export class AirportScene {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.5, 2400);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    container.appendChild(this.renderer.domElement);

    this.cameraMode = 'OVERVIEW'; // OVERVIEW | TOWER | FOLLOW
    this.viewLayout = 'SINGLE';   // SINGLE | MULTI (メイン + 34L監視 + 34R監視)
    this.camRwyA = new THREE.PerspectiveCamera(42, 16 / 9, 1, 1800);
    this.camRwyC = new THREE.PerspectiveCamera(42, 16 / 9, 1, 1800);
    this.orbit = {
      theta: 0.48,
      phi: 0.78,
      radius: 275,
      target: new THREE.Vector3(0, 0, 5),
    };
    this.towerLook = { yaw: 0, pitch: -0.26 };
    this.isDragging = false;
    this.dragDist = 0;
    this.lastPointer = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster();
    this.onAircraftClick = null;

    this.radarDish = null;
    this.rabbitLightsNorth = [];
    this.rabbitLightsSouth = [];
    this.nightLights = [];
    this.aircraftMeshes = new Map();
    this.gltfLoader = new GLTFLoader();
    this.customAircraftTemplate = null; // 外部 .glb モデルが読み込まれた場合のテンプレート
    this.smokeParticles = [];
    this.wakeVisuals = { A: [], C: [] };
    this.gateTugs = new Map();
    this.gateServices = new Map();
    this.gseVehicles = [];
    this.roadCars = [];
    this.ships = [];
    this.flowDir = 'NORTH';
    this.elapsed = 0;

    // 選択リング
    const ringGeo = new THREE.RingGeometry(4.4, 5.4, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
    });
    this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this._setupLightsAndSky();
    this._setupPostProcessing();
    this._buildEnvironment();
    this._buildRunwaysAndTaxiways();
    this._buildHanedaTerminalsAndTower();
    this._buildGatesAndGroundEquipment();
    this._buildHangarsAndAmbientVehicles();
    this._buildRoadsAndTokyoBayShips();
    this._buildRunwayLighting();
    this._buildWakeVisualizers();
    this._bindCameraInput();
    this.setTimeMode('DUSK');
    // 同フォルダに aircraft.glb が置かれていれば起動時に自動読み込み（無ければ内蔵モデルを使用）
    this._tryAutoLoadLocalGLB();

    window.addEventListener('resize', () => this.resize());
  }

  _tryAutoLoadLocalGLB() {
    fetch('./aircraft.glb', { method: 'HEAD' })
      .then((res) => {
        if (res.ok) this.loadCustomAircraftGLB('./aircraft.glb');
      })
      .catch(() => {
        // ローカル .glb 未配置時は静かにフォールバック
      });
  }

  /**
   * 外部 .glb (glTF) 旅客機モデルを読み込み、全機体を自動スケーリング＆差し替え
   * @param {string} url - ObjectURL または相対パス
   * @param {number} [yawOffsetDeg=0] - モデルの機首向き補正（度）
   * @returns {Promise<void>}
   */
  loadCustomAircraftGLB(url, yawOffsetDeg = 0) {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          const root = gltf.scene;
          // バウンディングボックスから自動で全長 11.4 units に正規化＆接地(Y=0)
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxHoriz = Math.max(size.x, size.z, 0.001);
          const normScale = 11.4 / maxHoriz;

          const wrapper = new THREE.Group();
          root.scale.setScalar(normScale);
          root.position.set(-center.x * normScale, -box.min.y * normScale, -center.z * normScale);
          root.rotation.y = (yawOffsetDeg * Math.PI) / 180;
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          wrapper.add(root);
          this.customAircraftTemplate = wrapper;

          // 現在表示中の機体メッシュを一度クリアして次フレームで .glb 版へ差し替え
          for (const [id, mesh] of this.aircraftMeshes.entries()) {
            this.scene.remove(mesh);
            this.aircraftMeshes.delete(id);
          }
          resolve();
        },
        undefined,
        (err) => reject(err)
      );
    });
  }

  clearCustomAircraftGLB() {
    this.customAircraftTemplate = null;
    for (const [id, mesh] of this.aircraftMeshes.entries()) {
      this.scene.remove(mesh);
      this.aircraftMeshes.delete(id);
    }
  }

  _setupLightsAndSky() {
    // 物理ベース大気散乱スカイ（Three.js Sky シェーダー）
    this.physSky = new Sky();
    this.physSky.scale.setScalar(3200);
    this.scene.add(this.physSky);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.fog = new THREE.FogExp2(TIME_MODES.DUSK.fogColor, TIME_MODES.DUSK.fogDensity);

    this.ambientLight = new THREE.AmbientLight(TIME_MODES.DUSK.ambientColor, TIME_MODES.DUSK.ambientIntensity);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0x9ec5ff, 0x1b2230, 0.55);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(TIME_MODES.DUSK.sunColor, TIME_MODES.DUSK.sunIntensity);
    this.sunLight.position.set(-200, 150, -110);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 650;
    const d = 240;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
  }

  // 光学ブルーム（UnrealBloomPass）ポストプロセッシング構築
  _setupPostProcessing() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.42, 0.55, 0.78);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
  }

  _buildEnvironment() {
    // 東京湾の広大な海面（揺らぐ波バンプマップ付きで夕日・空を反射）
    const waterGeo = new THREE.PlaneGeometry(3600, 3600);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterBump = createWaterBumpTexture();
    this.waterMat = new THREE.MeshStandardMaterial({
      color: TIME_MODES.DUSK.waterColor,
      bumpMap: this.waterBump,
      bumpScale: 0.48,
      roughness: 0.2,
      metalness: 0.7,
    });
    const water = new THREE.Mesh(waterGeo, this.waterMat);
    water.position.y = -1.6;
    this.scene.add(water);

    // 1. 本物の羽田空港の多角形人工島（B滑走路・西側T3＆整備エリアまで余裕を持って収める輪郭）
    const groundTex = createHanedaGroundTexture();
    const islandShape = new THREE.Shape();
    // Shapeの(x, y)は rotateX(-PI/2) 後に (x, -y) -> Z = -y になる
    islandShape.moveTo(-185, -165); // 南西（多摩川河口・国際線T3南側）
    islandShape.lineTo(-195,  175); // 西〜北西（T3＆整備格納庫＆B滑走路04端）
    islandShape.lineTo(-140,  225); // 北西
    islandShape.lineTo(  65,  265); // 北（B滑走路22端）
    islandShape.lineTo( 142,  195); // 北東（C滑走路北端）
    islandShape.lineTo( 142, -195); // 南東（C滑走路南端・東京湾側）
    islandShape.lineTo( -65, -210); // 南（貨物・燃料タンクエリア）
    islandShape.closePath();

    const islandGeo = new THREE.ExtrudeGeometry(islandShape, { depth: 2.0, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.6, bevelSegments: 2 });
    islandGeo.rotateX(-Math.PI / 2);
    const islandMesh = new THREE.Mesh(
      islandGeo,
      new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.94, metalness: 0.04 })
    );
    islandMesh.position.y = -2.32;
    islandMesh.receiveShadow = true;
    this.scene.add(islandMesh);

    // 護岸コンクリート縁取り（羽田の防波堤）
    const wallGeo = new THREE.ExtrudeGeometry(islandShape, { depth: 1.5, bevelEnabled: false });
    wallGeo.rotateX(-Math.PI / 2);
    const wallMesh = new THREE.Mesh(
      wallGeo,
      new THREE.MeshStandardMaterial({ color: 0x525a66, roughness: 0.9 })
    );
    wallMesh.scale.set(1.012, 1, 1.012);
    wallMesh.position.y = -1.85;
    this.scene.add(wallMesh);

    // 2. 羽田名物：B滑走路 (04/22・北側斜め横断) & 海上桟橋の D滑走路 (05/23・南東沖)
    this._buildHanedaExtraRunwaysAndFacilities();

    // 3. 遠景の東京湾・川崎/お台場方面の対岸シルエット＆シティライト
    const cityGeo = new THREE.BufferGeometry();
    const cityPos = [];
    for (let i = 0; i < 420; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 540 + Math.random() * 340;
      cityPos.push(Math.cos(angle) * dist, 1 + Math.random() * 18, Math.sin(angle) * dist);
    }
    cityGeo.setAttribute('position', new THREE.Float32BufferAttribute(cityPos, 3));
    this.cityLights = new THREE.Points(
      cityGeo,
      new THREE.PointsMaterial({ color: 0xffd28a, size: 2.6, transparent: true, opacity: 0.82 })
    );
    this.scene.add(this.cityLights);
  }

  // Googleマップの羽田空港(RJTT)に忠実な B滑走路(04/22)・D滑走路(05/23ツイン桟橋＆誘導路網)・T3・燃料タンクファーム
  _buildHanedaExtraRunwaysAndFacilities() {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.82 });
    const apronLightMat = new THREE.MeshStandardMaterial({ color: 0x5c626b, roughness: 0.88 });
    const taxiMat = new THREE.MeshStandardMaterial({ color: 0x2c313a, roughness: 0.9 });
    const whiteTankMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.15 });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    // 任意の2点間を滑らかに繋ぐ誘導路・桟橋ビルダー
    // ※地上誘導路は必ず PlaneGeometry (y = 0.025)、黄色ラインは y = 0.038 に統一し、
    //   滑走路本体 (y = 0.065) への物理的なかぶり・突き出しを100%防止する
    const buildTaxiSegment = (x1, z1, x2, z2, yElev = 0.025, withPiers = false, width = 8.0) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 1) return;
      const angle = Math.atan2(dx, dz);
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;

      if (withPiers) {
        const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.9, len), taxiMat);
        deck.position.set(mx, -0.42, mz); // 上面が y = +0.03 で滑走路(0.065)より下
        deck.rotation.y = angle;
        deck.receiveShadow = true;
        this.scene.add(deck);

        const steps = Math.max(2, Math.floor(len / 14));
        for (let i = 1; i < steps; i++) {
          const t = i / steps;
          const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.8, 3.6, 8), concreteMat);
          pier.position.set(x1 + dx * t, -1.6, z1 + dz * t);
          this.scene.add(pier);
        }
      } else {
        const deck = new THREE.Mesh(new THREE.PlaneGeometry(width, len), taxiMat);
        deck.rotation.order = 'YXZ';
        deck.rotation.x = -Math.PI / 2;
        deck.rotation.y = angle;
        deck.position.set(mx, yElev, mz);
        deck.receiveShadow = true;
        this.scene.add(deck);
      }

      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.4, len), yellowMat);
      line.rotation.order = 'YXZ';
      line.rotation.x = -Math.PI / 2;
      line.rotation.y = angle;
      line.position.set(mx, 0.038, mz);
      this.scene.add(line);
    };

    // --- 1. B滑走路 (04/22)：RUNWAYS.B の厳密座標（A/C滑走路北端Z=-150より北へ完全分離） ---
    const rwB = RUNWAYS.B;
    const rwyBShoulder = new THREE.Mesh(
      new THREE.PlaneGeometry(rwB.width + 6, rwB.length + 12),
      new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.92 })
    );
    rwyBShoulder.rotation.order = 'YXZ';
    rwyBShoulder.rotation.x = -Math.PI / 2;
    rwyBShoulder.rotation.y = rwB.heading;
    rwyBShoulder.position.set(rwB.centerX, 0.048, rwB.centerZ);
    rwyBShoulder.receiveShadow = true;
    this.scene.add(rwyBShoulder);

    const rwyBTex = createRunwayTexture('22 ', '04 ');
    const rwyB = new THREE.Mesh(
      new THREE.PlaneGeometry(rwB.width, rwB.length),
      new THREE.MeshStandardMaterial({ map: rwyBTex, roughness: 0.84 })
    );
    rwyB.rotation.order = 'YXZ';
    rwyB.rotation.x = -Math.PI / 2;
    rwyB.rotation.y = rwB.heading;
    rwyB.position.set(rwB.centerX, 0.065, rwB.centerZ);
    rwyB.receiveShadow = true;
    this.scene.add(rwyB);

    // B滑走路の南側平行誘導路（B滑走路から垂直南へ19 units離した完全非干渉ルート）
    const bTaxOffX = 6, bTaxOffZ = 18;
    buildTaxiSegment(rwB.startX + bTaxOffX, rwB.startZ + bTaxOffZ, rwB.endX + bTaxOffX, rwB.endZ + bTaxOffZ, 0.025, false, 7.5);
    // B滑走路と平行誘導路を結ぶ接続誘導路（滑走路南縁でピタッと停止）
    [0.08, 0.35, 0.65, 0.92].forEach((t) => {
      const rx = rwB.startX + (rwB.endX - rwB.startX) * t;
      const rz = rwB.startZ + (rwB.endZ - rwB.startZ) * t;
      buildTaxiSegment(rx + bTaxOffX * 0.4, rz + bTaxOffZ * 0.4, rx + bTaxOffX, rz + bTaxOffZ, 0.025, false, 6.5);
    });
    // A側平行誘導路(-65, -130) & C側平行誘導路(65, -130) から B滑走路平行誘導路への滑らかな連絡路
    buildTaxiSegment(-65, -130, -65, -185, 0.025, false, 8.0);
    buildTaxiSegment(65, -130, 48, -224, 0.025, false, 8.0);
    buildTaxiSegment(54, -130, 12, -211.5, 0.025, false, 7.0);

    // --- 2. D滑走路 (05/23)：Googleマップどおりの「ツイン海上連絡桟橋 ＋ 南西ブーツ型誘導路網 ＋ 北東桟橋」 ---
    const rwD = RUNWAYS.D;
    const dGroup = new THREE.Group();
    dGroup.position.set(rwD.centerX, 0, rwD.centerZ);
    dGroup.rotation.y = rwD.heading; // -Z方向が北東 (05 離陸方向)、+Zが南西 (05 入口側)

    // 南西側のブーツ型埋立エリア（幅広の誘導路エプロン付き）＋北東側の海上桟橋エリア
    const dShape = new THREE.Shape();
    dShape.moveTo(-26, -116); // 南西側（連絡桟橋側へ張り出した幅広エプロン）
    dShape.lineTo(18, -116);
    dShape.lineTo(18, 116);   // 北東端 (23側)
    dShape.lineTo(-16, 116);
    dShape.lineTo(-16, -20);  // 桟橋から埋立へ広がるくびれ
    dShape.lineTo(-26, -34);
    dShape.closePath();

    const dIslandGeo = new THREE.ExtrudeGeometry(dShape, { depth: 1.8, bevelEnabled: false });
    dIslandGeo.rotateX(-Math.PI / 2);
    const dIsland = new THREE.Mesh(
      dIslandGeo,
      new THREE.MeshStandardMaterial({ color: 0x4b535e, roughness: 0.88 })
    );
    dIsland.position.y = -1.8;
    dIsland.receiveShadow = true;
    dGroup.add(dIsland);

    // D滑走路本体 (05/23)
    const rwyDTex = createRunwayTexture('05 ', '23 ');
    const rwyD = new THREE.Mesh(
      new THREE.PlaneGeometry(rwD.width, rwD.length),
      new THREE.MeshStandardMaterial({ map: rwyDTex, roughness: 0.84 })
    );
    rwyD.rotation.x = -Math.PI / 2;
    rwyD.position.set(2, 0.065, 0);
    rwyD.receiveShadow = true;
    dGroup.add(rwyD);

    // D滑走路南西側の平行誘導路＆斜め交差誘導路網（滑走路西縁 X=-4.8 でピタッと停止）
    const addLocalDLink = (x1, z1, x2, z2, w = 6.0) => {
      const ldx = x2 - x1, ldz = z2 - z1;
      const ll = Math.hypot(ldx, ldz);
      const la = Math.atan2(ldx, ldz);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, ll), taxiMat);
      m.rotation.order = 'YXZ';
      m.rotation.x = -Math.PI / 2;
      m.rotation.y = la;
      m.position.set((x1 + x2) / 2, 0.025, (z1 + z2) / 2);
      const yl = new THREE.Mesh(new THREE.PlaneGeometry(0.38, ll), yellowMat);
      yl.rotation.order = 'YXZ';
      yl.rotation.x = -Math.PI / 2;
      yl.rotation.y = la;
      yl.position.set((x1 + x2) / 2, 0.038, (z1 + z2) / 2);
      dGroup.add(m, yl);
    };
    addLocalDLink(-17, 102, -17, 25, 7.0);   // 南西側平行誘導路
    addLocalDLink(-17, 102, -4.8, 102, 6.5); // 05 端入口
    addLocalDLink(-17, 74,  -4.8, 63,  6.0); // 斜め高速入口1
    addLocalDLink(-17, 46,  -4.8, 35,  6.0); // 斜め高速入口2
    addLocalDLink(-17, 88,  -4.8, 77,  5.5); // X字クロスリンク

    // D滑走路北東側の海上桟橋橋脚（海面から支える支柱群）
    for (let dz = -108; dz <= 10; dz += 16) {
      [-13, 0, 13].forEach((dx) => {
        const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 3.0, 6), concreteMat);
        pile.position.set(dx, -2.3, dz);
        dGroup.add(pile);
      });
    }
    this.scene.add(dGroup);

    // 本島南東角 (65, 130) → 護岸 (52, 195) → D滑走路南西端へ「2本並列ツイン海上連絡桟橋」で直結！
    buildTaxiSegment(65, 130, 52, 195, 0.036, false, 8.5);
    buildTaxiSegment(77, 130, 65, 192, 0.036, false, 7.5);
    // ツイン海上桟橋（行き・帰りの2本並列橋＋橋脚）
    buildTaxiSegment(52, 195, rwD.holdX, rwD.holdZ, 0.05, true, 8.0);
    buildTaxiSegment(65, 192, rwD.holdX + 14, rwD.holdZ - 4, 0.05, true, 7.5);
    buildTaxiSegment(rwD.holdX, rwD.holdZ, rwD.startX, rwD.startZ, 0.05, false, 8.5);

    // --- 3. 沖止めオープンスポット舗装エリア（GoogleマップのC滑走路西側・北側整備地区の明るいコンクリート面）---
    [
      { x: 35, z: -108, w: 38, d: 38 }, // T2北側オープンスポット
      { x: 35, z: 108,  w: 38, d: 36 }, // T2南側オープンスポット
      { x: -35, z: 108, w: 38, d: 36 }, // T1南側オープンスポット
      { x: -120, z: -90, w: 36, d: 65 }, // T3北側貨物・整備エプロン
    ].forEach((p) => {
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d), apronLightMat);
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(p.x, 0.024, p.z);
      pad.receiveShadow = true;
      this.scene.add(pad);
    });

    // --- 4. 国際線 第3ターミナル (T3) & 西側整備地区：西側平行誘導路(-124、北端はB滑走路平行誘導路-165へ直結) ＋ A滑走路西縁(-102.5)でピタッと止まる連絡誘導路 ---
    buildTaxiSegment(-124, -165, -124, 92, 0.025, false, 8.0);
    // A滑走路西縁 (X=-102) 〜 T3平行誘導路 (X=-124) の厳密トリミング接続（滑走路本体には1ミリもかぶらない！）
    [-102, -42, 42, 72].forEach((tz) => {
      buildTaxiSegment(-102.5, tz, -124, tz, 0.025, false, 7.5);
      // 西側滑走路手前停止線（Holding Short Bar）
      const westHold = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 7.5), yellowMat);
      westHold.rotation.x = -Math.PI / 2;
      westHold.position.set(-107, 0.042, tz);
      this.scene.add(westHold);
    });
    const t3Apron = new THREE.Mesh(
      new THREE.PlaneGeometry(52, 118),
      new THREE.MeshStandardMaterial({ color: 0x3f4652, roughness: 0.88 })
    );
    t3Apron.rotation.x = -Math.PI / 2;
    t3Apron.position.set(-148, 0.03, 15);
    this.scene.add(t3Apron);

    const t3Main = new THREE.Mesh(
      new THREE.BoxGeometry(16, 11, 78),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.55, metalness: 0.25 })
    );
    t3Main.position.set(-164, 5.5, 15);
    t3Main.castShadow = true;
    this.scene.add(t3Main);

    const t3Glass = new THREE.Mesh(
      new THREE.BoxGeometry(16.4, 5.2, 72),
      new THREE.MeshStandardMaterial({
        map: createTerminalFacadeTexture(false),
        emissiveMap: createTerminalFacadeTexture(false),
        emissive: 0x7dd3fc,
        emissiveIntensity: 0.45,
        roughness: 0.2,
        metalness: 0.7,
      })
    );
    t3Glass.position.set(-164, 5.8, 15);
    this.scene.add(t3Glass);

    const t3Sign = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 4.4),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('TERMINAL 3 INTL', '#0f172a', '#e2e8f0', 340, 64, 30),
        side: THREE.DoubleSide,
      })
    );
    t3Sign.rotation.x = -Math.PI / 2;
    t3Sign.rotation.z = -Math.PI / 2;
    t3Sign.position.set(-164, 11.15, 15);
    this.scene.add(t3Sign);

    // T3 ボーディングブリッジ（4基）
    for (let i = -1; i <= 2; i++) {
      const pbb = new THREE.Mesh(new THREE.BoxGeometry(11, 2.0, 2.0), whiteTankMat);
      pbb.position.set(-151, 3.2, 15 + i * 20 - 10);
      this.scene.add(pbb);
    }

    // --- 南端の白い航空燃料タンクファーム（コンクリート防油堤＋ドーム屋根＋外周階段＋銀色送油配管網＋ポンプ建屋）---
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.3, metalness: 0.78 });
    const bundWallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.88 });
    const hazardYellow = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    // 周囲を囲むコンクリート防油堤（ダイク）
    const bundBaseX = -38;
    const bundBaseZ = 186;
    const bundW = 54;
    const bundD = 30;
    const bundFloor = new THREE.Mesh(new THREE.PlaneGeometry(bundW, bundD), new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.9 }));
    bundFloor.rotation.x = -Math.PI / 2;
    bundFloor.position.set(bundBaseX, 0.04, bundBaseZ);
    this.scene.add(bundFloor);
    [
      [bundW, 1.4, 0.7, bundBaseX, 0.7, bundBaseZ - bundD / 2],
      [bundW, 1.4, 0.7, bundBaseX, 0.7, bundBaseZ + bundD / 2],
      [0.7, 1.4, bundD, bundBaseX - bundW / 2, 0.7, bundBaseZ],
      [0.7, 1.4, bundD, bundBaseX + bundW / 2, 0.7, bundBaseZ],
    ].forEach(([w, h, d, x, y, z]) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bundWallMat);
      wall.position.set(x, y, z);
      this.scene.add(wall);
    });

    // ドーム屋根＆屋上手すり＆階段付き燃料タンク8基
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        const tx = -55 + col * 11.5;
        const tz = 180 + row * 12;
        const tGrp = new THREE.Group();
        tGrp.position.set(tx, 0, tz);

        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.1, 5.2, 20), whiteTankMat);
        cyl.position.y = 2.6;
        cyl.castShadow = true;
        // 緩やかなドーム屋根
        const dome = new THREE.Mesh(new THREE.SphereGeometry(4.1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.32), whiteTankMat);
        dome.scale.set(1, 0.45, 1);
        dome.position.y = 3.55;
        // 屋上リング手すり
        const rail = new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.08, 6, 20), pipeMat);
        rail.rotation.x = Math.PI / 2;
        rail.position.y = 5.55;
        // 側面外周階段（斜めステップ）
        const stair = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.8, 0.6), pipeMat);
        stair.position.set(4.15, 2.7, 0);
        stair.rotation.x = 0.42;
        // 安全警戒バンド
        const band = new THREE.Mesh(new THREE.CylinderGeometry(4.14, 4.14, 0.25, 20), hazardYellow);
        band.position.y = 4.5;

        tGrp.add(cyl, dome, rail, stair, band);
        this.scene.add(tGrp);
      }
      // 各列を貫く銀色の送油パイプライン
      const mainPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 44, 8), pipeMat);
      mainPipe.rotation.z = Math.PI / 2;
      mainPipe.position.set(-38, 1.2, 180 + row * 12 + 4.8);
      this.scene.add(mainPipe);
    }
    // 縦の連絡パイプ＆ポンプ建屋
    const crossPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 24, 8), pipeMat);
    crossPipe.rotation.x = Math.PI / 2;
    crossPipe.position.set(-14, 1.2, 186);
    const pumpHouse = new THREE.Mesh(new THREE.BoxGeometry(6.5, 3.2, 8.5), concreteMat);
    pumpHouse.position.set(-12, 1.6, 186);
    this.scene.add(crossPipe, pumpHouse);
  }

  _buildRunwaysAndTaxiways() {
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.92 });
    const taxiMat = new THREE.MeshStandardMaterial({ color: 0x333842, roughness: 0.9 });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    // A滑走路 (34L/16R) & C滑走路 (34R/16L) — 滑走路本体は最上位レイヤー y = 0.065
    [RUNWAYS.A, RUNWAYS.C].forEach((rw) => {
      const tex = createRunwayTexture(rw.northName, rw.southName);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(rw.width, rw.length),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0.08 })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(rw.x, 0.065, 0);
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      const shoulder = new THREE.Mesh(
        new THREE.PlaneGeometry(rw.width + 6, rw.length + 14),
        shoulderMat
      );
      shoulder.rotation.x = -Math.PI / 2;
      shoulder.position.set(rw.x, 0.048, 0);
      shoulder.receiveShadow = true;
      this.scene.add(shoulder);

      // 二重平行誘導路（y = 0.025、黄色ライン y = 0.038 で滑走路より必ず下）
      const innerOffset = rw.id === 'A' ? 11 : -11;
      [rw.taxiX, rw.taxiX + innerOffset].forEach((tx, tIdx) => {
        const pTaxi = new THREE.Mesh(new THREE.PlaneGeometry(tIdx === 0 ? 9.0 : 6.8, 304), taxiMat);
        pTaxi.rotation.x = -Math.PI / 2;
        pTaxi.position.set(tx, 0.025, 0);
        pTaxi.receiveShadow = true;
        this.scene.add(pTaxi);

        const pLine = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 300), yellowMat);
        pLine.rotation.x = -Math.PI / 2;
        pLine.position.set(tx, 0.038, 0);
        this.scene.add(pLine);
      });

      // 滑走路端(rw.x ± 7.5)〜平行誘導路(rw.taxiX)を厳密トリミング接続（滑走路本体には一切侵入しない）
      const inwardDir = rw.id === 'A' ? 1 : -1;
      const edgeX = rw.x + inwardDir * 7.5;
      const connSpan = Math.abs(rw.taxiX - edgeX);
      const connMidX = (edgeX + rw.taxiX) / 2;
      [-130, -102, -42, 42, 102, 130].forEach((z) => {
        const conn = new THREE.Mesh(new THREE.PlaneGeometry(connSpan, 7.5), taxiMat);
        conn.rotation.x = -Math.PI / 2;
        conn.position.set(connMidX, 0.025, z);
        conn.receiveShadow = true;
        this.scene.add(conn);

        const line = new THREE.Mesh(new THREE.PlaneGeometry(connSpan, 0.38), yellowMat);
        line.rotation.x = -Math.PI / 2;
        line.position.set(connMidX, 0.038, z);
        this.scene.add(line);

        if (Math.abs(z) === 130) {
          const holdBar = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 7.5), yellowMat);
          holdBar.rotation.x = -Math.PI / 2;
          holdBar.position.set(rw.holdX + (rw.id === 'A' ? -4.5 : 4.5), 0.042, z);
          this.scene.add(holdBar);
        }
      });

      // 斜め30°高速離脱誘導路（ハイスピードイグジット）も滑走路端(edgeX)でピタッと止める
      [
        { z1: -20, z2: -58 },
        { z1: -68, z2: -106 },
        { z1: 20,  z2: 58 },
        { z1: 68,  z2: 106 },
      ].forEach(({ z1, z2 }) => {
        const x1 = edgeX;
        const x2 = rw.taxiX;
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        const ang = Math.atan2(dx, dz);
        const hsDeck = new THREE.Mesh(new THREE.PlaneGeometry(6.5, len), taxiMat);
        hsDeck.rotation.order = 'YXZ';
        hsDeck.rotation.x = -Math.PI / 2;
        hsDeck.rotation.y = ang;
        hsDeck.position.set((x1 + x2) / 2, 0.025, (z1 + z2) / 2);
        const hsLine = new THREE.Mesh(new THREE.PlaneGeometry(0.36, len), yellowMat);
        hsLine.rotation.order = 'YXZ';
        hsLine.rotation.x = -Math.PI / 2;
        hsLine.rotation.y = ang;
        hsLine.position.set((x1 + x2) / 2, 0.038, (z1 + z2) / 2);
        this.scene.add(hsDeck, hsLine);
      });
    });

    // 視認性抜群の3D滑走路識別プレートを各滑走路端の上空へ配置
    const addRwyMarker = (label, x, y, z, col) => {
      const sp = createRunwayMarkerSprite(label, col);
      sp.position.set(x, y, z);
      this.scene.add(sp);
    };
    addRwyMarker('RWY 34L', -95, 13,  160, '#38bdf8');
    addRwyMarker('RWY 16R', -95, 13, -160, '#38bdf8');
    addRwyMarker('RWY 34R',  95, 13,  160, '#38bdf8');
    addRwyMarker('RWY 16L',  95, 13, -160, '#38bdf8');
    addRwyMarker('RWY 05 (D)', RUNWAYS.D.startX, 13, RUNWAYS.D.startZ + 12, '#facc15');
    addRwyMarker('RWY 22 (B)', RUNWAYS.B.startX + 6, 13, RUNWAYS.B.startZ - 10, '#34d399');

    // 南北連絡誘導路（A側 X=-65 と C側 X=+65 を結ぶ）
    [-130, 130].forEach((z) => {
      const crossTaxi = new THREE.Mesh(new THREE.PlaneGeometry(130, 9.5), taxiMat);
      crossTaxi.rotation.x = -Math.PI / 2;
      crossTaxi.position.set(0, 0.03, z);
      crossTaxi.receiveShadow = true;
      this.scene.add(crossTaxi);

      const crossLine = new THREE.Mesh(new THREE.PlaneGeometry(130, 0.45), yellowMat);
      crossLine.rotation.x = -Math.PI / 2;
      crossLine.position.set(0, 0.038, z);
      this.scene.add(crossLine);
    });

    // 中央エプロン（コンクリートパネル目地テクスチャ付き）
    const apronTex = createConcreteApronTexture();
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(122, 190),
      new THREE.MeshStandardMaterial({ map: apronTex, roughness: 0.86, metalness: 0.05 })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(0, 0.022, 0);
    apron.receiveShadow = true;
    this.scene.add(apron);
  }

  // 本物の羽田空港シルエット（T1半円アトリウム＆水平ルーバー / T2大曲線アーチ屋根 / 新管制塔レドーム付き）
  _buildHanedaTerminalsAndTower() {
    const wallLightMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.58, metalness: 0.18 });
    const aluRoofMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.36, metalness: 0.55 });
    const darkRoofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.82 });
    const louverMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.25 });
    const warmFacadeTex = createTerminalFacadeTexture(true);
    const coolFacadeTex = createTerminalFacadeTexture(false);
    const warmGlassMat = new THREE.MeshStandardMaterial({
      map: warmFacadeTex,
      emissiveMap: warmFacadeTex,
      emissive: 0xffd28a,
      emissiveIntensity: 0.55,
      roughness: 0.16,
      metalness: 0.78,
    });
    const coolGlassMat = new THREE.MeshStandardMaterial({
      map: coolFacadeTex,
      emissiveMap: coolFacadeTex,
      emissive: 0x8fd3ff,
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.82,
    });

    // ===== 第1ターミナル（T1・西側・JAL側）：3段水平ルーバー庇＋中央半円ガラスアトリウム =====
    const t1Group = new THREE.Group();
    t1Group.position.set(-20, 0, 0);

    // 本体コア＋ガラスカーテンウォール
    const t1Core = new THREE.Mesh(new THREE.BoxGeometry(14.8, 10.6, 134), wallLightMat);
    t1Core.position.y = 5.3;
    t1Core.castShadow = true;
    t1Core.receiveShadow = true;
    const t1Glass = new THREE.Mesh(new THREE.BoxGeometry(15.4, 7.6, 130), warmGlassMat);
    t1Glass.position.y = 5.4;
    t1Group.add(t1Core, t1Glass);

    // 羽田T1特有の3段に張り出した白い水平ルーバー庇（単調な箱感を完全に払拭）
    [3.2, 6.4, 9.6].forEach((ly) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.38, 136), louverMat);
      fin.position.y = ly;
      fin.castShadow = true;
      t1Group.add(fin);
    });
    // 控えめなJAL側えんじアクセント帯
    const t1Band = new THREE.Mesh(
      new THREE.BoxGeometry(16.0, 0.42, 135),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.45 })
    );
    t1Band.position.y = 10.2;
    t1Group.add(t1Band);

    // 中央の半円形ガラスアトリウム（羽田T1マーケットプレイス）
    const t1Atrium = new THREE.Mesh(new THREE.CylinderGeometry(13.5, 13.5, 13.6, 24), warmGlassMat);
    t1Atrium.scale.set(0.76, 1, 1.15);
    t1Atrium.position.set(-1.5, 6.8, 0);
    t1Atrium.castShadow = true;
    const t1AtriumRoof = new THREE.Mesh(new THREE.CylinderGeometry(14.2, 14.2, 0.7, 24), aluRoofMat);
    t1AtriumRoof.scale.set(0.78, 1, 1.18);
    t1AtriumRoof.position.set(-1.5, 13.8, 0);
    t1Group.add(t1Atrium, t1AtriumRoof);

    // 屋上展望デッキ＆空調プラント
    [-42, 42].forEach((z) => {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(11, 1.4, 24), darkRoofMat);
      deck.position.set(0, 11.3, z);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.25, 25), aluRoofMat);
      canopy.position.set(0, 12.6, z);
      t1Group.add(deck, canopy);
    });

    const t1Sign = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 4.0),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('TERMINAL 1', '#1e293b', '#e2e8f0', 320, 64, 34),
        side: THREE.DoubleSide,
      })
    );
    t1Sign.rotation.x = -Math.PI / 2;
    t1Sign.rotation.z = Math.PI / 2;
    t1Sign.position.set(-1.5, 14.22, 0);
    t1Group.add(t1Sign);
    this.scene.add(t1Group);

    // ===== 第2ターミナル（T2・東側・ANA側）：羽田T2の象徴・波打つ大曲線シルバーアーチ屋根 =====
    const t2Group = new THREE.Group();
    t2Group.position.set(20, 0, 0);

    const t2Core = new THREE.Mesh(new THREE.BoxGeometry(14.5, 9.8, 134), wallLightMat);
    t2Core.position.y = 4.9;
    t2Core.castShadow = true;
    t2Core.receiveShadow = true;
    const t2Glass = new THREE.Mesh(new THREE.BoxGeometry(15.6, 8.0, 130), coolGlassMat);
    t2Glass.position.y = 5.0;
    t2Group.add(t2Core, t2Glass);

    // 羽田T2名物の曲線ウィングルーフ（断面カーブをZ軸方向へ押し出した流線型大屋根）
    const roofProfile = new THREE.Shape();
    roofProfile.moveTo(-9.5, 0);
    roofProfile.quadraticCurveTo(-2.5, 3.6, 2.0, 3.2);
    roofProfile.quadraticCurveTo(7.5, 2.6, 10.6, 0.9);
    roofProfile.lineTo(10.6, 0.2);
    roofProfile.quadraticCurveTo(6.5, 1.8, 1.5, 2.3);
    roofProfile.quadraticCurveTo(-3.0, 2.6, -9.5, -0.5);
    roofProfile.closePath();

    const t2ArchGeo = new THREE.ExtrudeGeometry(roofProfile, { depth: 138, bevelEnabled: false });
    t2ArchGeo.translate(0, 0, -69);
    const t2ArchRoof = new THREE.Mesh(t2ArchGeo, aluRoofMat);
    t2ArchRoof.position.y = 9.8;
    t2ArchRoof.castShadow = true;
    t2Group.add(t2ArchRoof);

    // 曲線屋根を支える白いリブアーチフレーム（8本）
    for (let z = -56; z <= 56; z += 16) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.45, 0.55), louverMat);
      rib.position.set(0.6, 9.6, z);
      t2Group.add(rib);
    }

    // T2 中央展望テラス＆ANAネイビーアクセント帯
    const t2Band = new THREE.Mesh(
      new THREE.BoxGeometry(16.2, 0.42, 135),
      new THREE.MeshStandardMaterial({ color: 0x075985, roughness: 0.45 })
    );
    t2Band.position.y = 9.2;
    t2Group.add(t2Band);

    const t2Sign = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 4.0),
      new THREE.MeshBasicMaterial({
        map: createSignTexture('TERMINAL 2', '#1e293b', '#e2e8f0', 320, 64, 34),
        side: THREE.DoubleSide,
      })
    );
    t2Sign.rotation.x = -Math.PI / 2;
    t2Sign.rotation.z = -Math.PI / 2;
    t2Sign.position.set(0, 13.15, 0);
    t2Group.add(t2Sign);
    this.scene.add(t2Group);

    // 中央の多層立体駐車場＆ガラス連絡スカイウェイ（T1とT2の間）
    const parkingMat = new THREE.MeshStandardMaterial({ color: 0x566375, roughness: 0.8 });
    [-34, 34].forEach((z) => {
      const pDeck = new THREE.Mesh(new THREE.BoxGeometry(16, 6.2, 38), parkingMat);
      pDeck.position.set(0, 3.1, z);
      pDeck.castShadow = true;
      pDeck.receiveShadow = true;
      this.scene.add(pDeck);
      // 立体駐車場の階層スリット表現
      [2.0, 4.0].forEach((py) => {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(16.3, 0.55, 37.5), darkRoofMat);
        slit.position.set(0, py, z);
        this.scene.add(slit);
      });
    });
    const skyway = new THREE.Mesh(new THREE.BoxGeometry(24, 2.4, 9), coolGlassMat);
    skyway.position.set(0, 5.8, 0);
    const skywayRoof = new THREE.Mesh(new THREE.BoxGeometry(24.5, 0.35, 9.6), aluRoofMat);
    skywayRoof.position.set(0, 7.1, 0);
    this.scene.add(skyway, skywayRoof);

    // ===== 羽田 新管制塔（実物の優雅なシルエット：縦リブシャフト＋キャットウォーク＋傾斜ガラス展望室＋白レドーム）=====
    const towerGroup = new THREE.Group();
    towerGroup.position.set(0, 0, -88);

    const towerWhite = new THREE.MeshStandardMaterial({ color: 0xe8edf5, roughness: 0.38, metalness: 0.15 });
    // 下部基壇（運用棟）
    const baseBld = new THREE.Mesh(new THREE.BoxGeometry(11, 3.8, 9), wallLightMat);
    baseBld.position.y = 1.9;
    towerGroup.add(baseBld);

    // スリムな縦リブ付きメインシャフト
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.8, 17.5, 16), towerWhite);
    shaft.position.y = 10.6;
    shaft.castShadow = true;
    towerGroup.add(shaft);
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 16.5, 0.65), aluRoofMat);
      fin.position.set(Math.cos(ang) * 2.4, 10.6, Math.sin(ang) * 2.4);
      fin.rotation.y = -ang;
      towerGroup.add(fin);
    }

    // 展望室下のフレア張り出し＆外周キャットウォーク手すり
    const flare = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 2.3, 2.6, 12), towerWhite);
    flare.position.y = 20.1;
    const catwalk = new THREE.Mesh(new THREE.CylinderGeometry(6.3, 6.1, 0.35, 12), aluRoofMat);
    catwalk.position.y = 21.5;
    towerGroup.add(flare, catwalk);

    // 逆テーパー（上側が広い）全面傾斜ガラスの12角形展望室キャブ ＋ 12本の窓サッシ柱（マリオン）＆外周手すり
    const cabGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(6.1, 5.1, 3.1, 12),
      new THREE.MeshStandardMaterial({
        color: 0x162e4a,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.42,
        roughness: 0.08,
        metalness: 0.92,
      })
    );
    cabGlass.position.y = 23.1;
    towerGroup.add(cabGlass);

    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI * 2) / 12;
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.3, 0.22), darkRoofMat);
      mullion.position.set(Math.cos(ang) * 5.65, 23.1, Math.sin(ang) * 5.65);
      mullion.rotation.y = -ang;
      mullion.rotation.z = -0.28;
      towerGroup.add(mullion);
    }
    const guardRail = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.09, 6, 24), towerWhite);
    guardRail.rotation.x = Math.PI / 2;
    guardRail.position.y = 22.15;
    towerGroup.add(guardRail);

    // 大きく張り出した薄型フラット大庇ルーフ
    const cabRoof = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 6.8, 0.85, 12), towerWhite);
    cabRoof.position.y = 25.0;
    const roofRim = new THREE.Mesh(new THREE.CylinderGeometry(6.9, 6.9, 0.25, 12), darkRoofMat);
    roofRim.position.y = 24.65;
    towerGroup.add(cabRoof, roofRim);

    // 屋上の白い球形レーダードーム（レドーム）＋回転ASDEレーダー
    const radome = new THREE.Mesh(new THREE.SphereGeometry(1.45, 14, 12), towerWhite);
    radome.position.set(-1.6, 26.3, 0.5);
    towerGroup.add(radome);

    const radarGroup = new THREE.Group();
    radarGroup.position.set(1.5, 26.4, -0.4);
    const radarPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 1.2, 8), aluRoofMat);
    radarPedestal.position.y = -0.5;
    const radarBar = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.55, 0.5),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.45 })
    );
    radarGroup.add(radarPedestal, radarBar);
    towerGroup.add(radarGroup);
    this.radarDish = radarGroup;

    // 避雷針アンテナ＆赤い航空障害灯
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 2.8, 6), aluRoofMat);
    mast.position.set(0, 26.8, 0);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2222 })
    );
    beacon.position.set(0, 28.3, 0);
    towerGroup.add(mast, beacon);

    this.scene.add(towerGroup);
  }

  // ゲート（ボーディングブリッジ・タラップ・トーイングカー・スポット番号・エプロン照明）
  _buildGatesAndGroundEquipment() {
    const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.55 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5, metalness: 0.5 });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const redLineMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const tugBodyMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 });
    const stairMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });

    GATES.filter((g) => g.kind === 'PAX' && g.terminal !== 'T3').forEach((g) => {
      const sign = g.terminal === 'T1' ? -1 : 1; // T1は西(-X)へ伸びる、T2は東(+X)へ伸びる
      const termEdgeX = sign * 28;

      // 1. 駐機リードインライン（誘導路 -> スポット）
      const leadLine = new THREE.Mesh(new THREE.PlaneGeometry(24, 0.45), yellowLineMat);
      leadLine.rotation.x = -Math.PI / 2;
      leadLine.position.set(sign * 54, 0.06, g.z);
      this.scene.add(leadLine);

      // 停止バー（T字）
      const stopBar = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 6.0), yellowLineMat);
      stopBar.rotation.x = -Math.PI / 2;
      stopBar.position.set(sign * 42.5, 0.065, g.z);
      this.scene.add(stopBar);

      // 安全境界ライン（赤枠）
      const borderTop = new THREE.Mesh(new THREE.PlaneGeometry(18, 0.25), redLineMat);
      borderTop.rotation.x = -Math.PI / 2;
      borderTop.position.set(sign * 47, 0.055, g.z - 12);
      const borderBot = borderTop.clone();
      borderBot.position.z = g.z + 12;
      this.scene.add(borderTop, borderBot);

      // スポット番号地面ペイント
      const numText = g.id.replace('G', '');
      const spotSign = new THREE.Mesh(
        new THREE.PlaneGeometry(5.5, 3.8),
        new THREE.MeshBasicMaterial({
          map: createSignTexture(numText, '#1e293b', '#facc15', 128, 96, 62),
        })
      );
      spotSign.rotation.x = -Math.PI / 2;
      spotSign.rotation.z = sign === -1 ? -Math.PI / 2 : Math.PI / 2;
      spotSign.position.set(sign * 36.5, 0.07, g.z);
      this.scene.add(spotSign);

      // 2. ボーディングブリッジ（PBB：搭乗橋＋支柱＋可動先端）
      const pbbGroup = new THREE.Group();
      const rotunda = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 4.6, 10), bridgeMat);
      rotunda.position.set(termEdgeX + sign * 1.5, 2.3, g.z - 5.2);
      pbbGroup.add(rotunda);

      const tunnel = new THREE.Mesh(new THREE.BoxGeometry(11.5, 2.1, 2.1), bridgeMat);
      tunnel.position.set(termEdgeX + sign * 7.2, 3.3, g.z - 4.2);
      tunnel.rotation.y = sign * -0.18;
      tunnel.castShadow = true;
      pbbGroup.add(tunnel);

      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 3.0, 8), metalMat);
      leg.position.set(termEdgeX + sign * 11.2, 1.5, g.z - 3.3);
      pbbGroup.add(leg);

      // 搭乗口ジャバラ（黒）
      const hood = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 2.2, 2.2),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 })
      );
      hood.position.set(termEdgeX + sign * 13.0, 3.3, g.z - 2.9);
      pbbGroup.add(hood);
      this.scene.add(pbbGroup);

      // 3. タラップ車（可動式搭乗階段：機体後方ドア側に配置）
      const stairGroup = new THREE.Group();
      stairGroup.position.set(sign * 52, 0, g.z + 7.5);
      const stairBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.8, 1.6), metalMat);
      stairBase.position.y = 0.4;
      const stairRamp = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.6, 1.3), stairMat);
      stairRamp.position.set(-sign * 0.2, 1.6, 0);
      stairRamp.rotation.z = sign * 0.48;
      stairGroup.add(stairBase, stairRamp);
      this.scene.add(stairGroup);

      // 4. トーイングトラクター（プッシュバック時に実際に機首に接続して動く牽引車＋トーバー）
      const tug = new THREE.Group();
      const homePos = new THREE.Vector3(sign * 39.2, 0, g.z + 5.2);
      const homeRot = sign === -1 ? -Math.PI / 2 : Math.PI / 2;
      tug.position.copy(homePos);
      tug.rotation.y = homeRot;

      const tugBody = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 3.2), tugBodyMat);
      tugBody.position.y = 0.62;
      tugBody.castShadow = true;
      const tugCab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.72, 1.3), stairMat);
      tugCab.position.set(0, 1.35, -0.35);
      // トーバー（連結棒）
      const towBar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.4, 6), metalMat);
      towBar.rotation.x = Math.PI / 2;
      towBar.position.set(0, 0.45, 2.5);
      // 黄色警告回転灯
      const tugBeacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
      );
      tugBeacon.position.set(0, 1.85, -0.35);
      tug.add(tugBody, tugCab, towBar, tugBeacon);
      this.scene.add(tug);
      this.gateTugs.set(g.id, { group: tug, homePos, homeRot, beacon: tugBeacon, towBar });
      this._addGateServiceVehicles(g);

      // 5. エプロン高ポール投光器（夜間に駐機場を明るく演出）
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 15, 6), metalMat);
      pole.position.set(sign * 30.5, 7.5, g.z + 15);
      this.scene.add(pole);

      const lampHead = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 0.5, 2.2),
        new THREE.MeshBasicMaterial({ color: 0xfff3c4 })
      );
      lampHead.position.set(sign * 31.2, 15.1, g.z + 15);
      this.scene.add(lampHead);
      this.nightLights.push(lampHead);
    });

    // T3 国際線ゲート (G105〜G107) のリードインライン・スポット番号・牽引車
    GATES.filter((g) => g.terminal === 'T3').forEach((g) => {
      const lead = new THREE.Mesh(new THREE.PlaneGeometry(16, 0.45), yellowLineMat);
      lead.rotation.x = -Math.PI / 2;
      lead.position.set(-131, 0.06, g.z);
      this.scene.add(lead);

      const spotSign = new THREE.Mesh(
        new THREE.PlaneGeometry(5.5, 3.6),
        new THREE.MeshBasicMaterial({
          map: createSignTexture(g.id.replace('G', ''), '#0f172a', '#38bdf8', 128, 96, 56),
        })
      );
      spotSign.rotation.x = -Math.PI / 2;
      spotSign.rotation.z = Math.PI / 2;
      spotSign.position.set(-146, 0.07, g.z);
      this.scene.add(spotSign);

      const tug = new THREE.Group();
      const homePos = new THREE.Vector3(-143, 0, g.z + 5.2);
      const homeRot = Math.PI / 2;
      tug.position.copy(homePos);
      tug.rotation.y = homeRot;
      const tugBody = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 3.2), tugBodyMat);
      tugBody.position.y = 0.62;
      const tugCab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.72, 1.3), stairMat);
      tugCab.position.set(0, 1.35, -0.35);
      const towBar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.4, 6), metalMat);
      towBar.rotation.x = Math.PI / 2;
      towBar.position.set(0, 0.45, 2.5);
      const tugBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      tugBeacon.position.set(0, 1.85, -0.35);
      tug.add(tugBody, tugCab, towBar, tugBeacon);
      this.scene.add(tug);
      this.gateTugs.set(g.id, { group: tug, homePos, homeRot, beacon: tugBeacon, towBar });
      this._addGateServiceVehicles(g);
    });

    // 整備格納庫 (M1/M2: 西側T3北) & 貨物エプロン (C1: 南側) の専用舗装・リードインライン
    const apronPadMat = new THREE.MeshStandardMaterial({ color: 0x3b414c, roughness: 0.88 });
    GATES.filter((g) => g.kind !== 'PAX').forEach((g) => {
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(28, 22), apronPadMat);
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(g.x, 0.015, g.z);
      pad.receiveShadow = true;
      this.scene.add(pad);

      if (g.kind === 'MAINT') {
        // 西側平行誘導路(X=-124)から東→西へ格納庫前(X=-140)へ伸びる黄色誘導ライン
        const lineLen = Math.abs(g.x - g.taxiX);
        const lead = new THREE.Mesh(new THREE.PlaneGeometry(lineLen, 0.42), yellowLineMat);
        lead.rotation.x = -Math.PI / 2;
        lead.position.set((g.x + g.taxiX) / 2, 0.038, g.z);
        this.scene.add(lead);
      } else {
        const lineLen = Math.abs(g.z - g.crossZ);
        const lead = new THREE.Mesh(new THREE.PlaneGeometry(0.42, lineLen), yellowLineMat);
        lead.rotation.x = -Math.PI / 2;
        lead.position.set(g.x, 0.038, (g.z + g.crossZ) / 2);
        this.scene.add(lead);
      }

      const spotText = g.id;
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(5.5, 3.6),
        new THREE.MeshBasicMaterial({
          map: createSignTexture(spotText, '#1e293b', g.kind === 'CARGO' ? '#38bdf8' : '#f59e0b', 128, 96, 56),
        })
      );
      sign.rotation.x = -Math.PI / 2;
      sign.position.set(g.x, 0.04, g.z + (g.kind === 'CARGO' ? 8 : -7));
      this.scene.add(sign);
    });
  }

  // 高ディテールなケータリングトラック（シザーリフト付き）＆燃料給油車を各ゲートへ配置
  _addGateServiceVehicles(g) {
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.9 });
    const whiteBoxMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.4, metalness: 0.65 });
    const tankSilverMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.22, metalness: 0.78 });
    const redHazardMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.15, metalness: 0.85 });

    const serviceGroup = new THREE.Group();
    const isRightFacing = g.parkedHeading < 0;
    const dirSign = isRightFacing ? 1 : -1;

    // 1. ハイリフト・ケータリングトラック（バンパー・ライト・油圧シザーアーム・アコーディオン搭乗フード付き）
    const cat = new THREE.Group();
    cat.position.set(g.x - dirSign * 1.5, 0, g.z + 4.8);
    cat.rotation.y = isRightFacing ? 0 : Math.PI;
    const cChassis = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.36, 4.7), metalMat);
    cChassis.position.y = 0.48;
    const cBumper = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.28, 0.25), tireMat);
    cBumper.position.set(0, 0.44, -2.38);
    const cCab = new THREE.Mesh(new THREE.BoxGeometry(1.68, 1.32, 1.35), whiteBoxMat);
    cCab.position.set(0, 1.24, -1.62);
    const cWin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.56, 0.08), glassMat);
    cWin.position.set(0, 1.44, -2.3);
    const cLightL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), new THREE.MeshBasicMaterial({ color: 0xfff8dc }));
    cLightL.position.set(-0.56, 0.72, -2.32);
    const cLightR = cLightL.clone();
    cLightR.position.x = 0.56;
    // 油圧シザーリフト（両側2組のクロスアーム＋中央油圧シリンダー）
    [-0.62, 0.62].forEach((sx) => {
      const armA = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 0.14), metalMat);
      armA.position.set(sx, 1.35, 0.55);
      armA.rotation.x = 0.52;
      const armB = armA.clone();
      armB.rotation.x = -0.52;
      cat.add(armA, armB);
    });
    const hydroCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.9, 8), tankSilverMat);
    hydroCyl.position.set(0, 1.35, 0.55);
    // リフトアップした冷凍コンテナ荷台＋前部アコーディオン搭乗フード
    const cBox = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.65, 3.65), whiteBoxMat);
    cBox.position.set(0, 2.72, 0.3);
    const cHood = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.45, 0.95), tireMat);
    cHood.position.set(0, 2.72, -1.95);
    const cStripe = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.2, 3.67), new THREE.MeshBasicMaterial({ color: 0x0284c7 }));
    cStripe.position.set(0, 2.72, 0.3);
    cat.add(cChassis, cBumper, cCab, cWin, cLightL, cLightR, hydroCyl, cBox, cHood, cStripe);

    // 2. 燃料給油車（楕円メタリックタンク＋上部マンホール蓋＋給油ホース＋バンパー＆回転灯）
    const fuel = new THREE.Group();
    fuel.position.set(g.x + dirSign * 0.8, 0, g.z - 5.2);
    fuel.rotation.y = isRightFacing ? Math.PI / 2 : -Math.PI / 2;
    const fChassis = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.35, 5.2), metalMat);
    fChassis.position.y = 0.48;
    const fCab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.32, 1.45), whiteBoxMat);
    fCab.position.set(0, 1.24, -1.95);
    const fWin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.52, 0.08), glassMat);
    fWin.position.set(0, 1.44, -2.68);
    // 楕円断面メタリック燃料タンク＋前後ドームキャップ
    const fTank = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 3.7, 16), tankSilverMat);
    fTank.rotation.x = Math.PI / 2;
    fTank.scale.set(1.08, 1.0, 0.82);
    fTank.position.set(0, 1.35, 0.8);
    const fBand = new THREE.Mesh(new THREE.CylinderGeometry(0.91, 0.91, 0.42, 16), redHazardMat);
    fBand.rotation.x = Math.PI / 2;
    fBand.scale.set(1.08, 1.0, 0.82);
    fBand.position.set(0, 1.35, 0.8);
    // タンク上部のマンホール蓋2基
    [-0.1, 1.6].forEach((mz) => {
      const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.16, 10), metalMat);
      hatch.position.set(0, 2.12, mz);
      fuel.add(hatch);
    });
    // 主翼下へ伸びる給油ホース
    const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), tireMat);
    hose.rotation.z = 0.65;
    hose.position.set(dirSign * 1.1, 1.1, 0.4);
    const fBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    fBeacon.position.set(0, 2.02, -1.95);
    fuel.add(fChassis, fCab, fWin, fTank, fBand, hose, fBeacon);

    const whGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.18, 8);
    whGeo.rotateZ(Math.PI / 2);
    [cat, fuel].forEach((veh) => {
      [-0.85, 0.85].forEach((wx) => {
        [-1.5, 1.4].forEach((wz) => {
          const wh = new THREE.Mesh(whGeo, tireMat);
          wh.position.set(wx, 0.26, wz);
          veh.add(wh);
        });
      });
    });

    serviceGroup.add(cat, fuel);
    serviceGroup.visible = false;
    this.scene.add(serviceGroup);
    this.gateServices.set(g.id, { group: serviceGroup, beacon: fBeacon });
  }

  // 大型整備格納庫・消防署・巡回する空港車両(GSE)・東京湾の貨物船＆対岸シルエット
  _buildHangarsAndAmbientVehicles() {
    const hangarWall = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75, metalness: 0.25 });
    const hangarDoor = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.4 });

    // リアルな大型整備格納庫（波形アーチ屋根＋半開き多段スライド扉＋内部整備照明＋鉄骨柱＋屋上換気塔）
    const addHangar = (x, z, w, h, d, signText, accentHex, rotY = 0) => {
      const grp = new THREE.Group();
      grp.position.set(x, 0, z);

      // 側面・背面外壁（暗い内部が見えるように前面は半開き構造）
      const sideW = 1.2;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(w, h, sideW), hangarWall);
      backWall.position.set(0, h / 2, -d / 2);
      const leftWall = new THREE.Mesh(new THREE.BoxGeometry(sideW, h, d), hangarWall);
      leftWall.position.set(-w / 2, h / 2, 0);
      const rightWall = leftWall.clone();
      rightWall.position.x = w / 2;

      // 格納庫内部の暗い床＆天井の整備照明パネル（扉の隙間から中が見える！）
      const innerFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(w - 2, d - 2),
        new THREE.MeshStandardMaterial({ color: 0x252c36, roughness: 0.85 })
      );
      innerFloor.rotation.x = -Math.PI / 2;
      innerFloor.position.y = 0.08;
      const innerGlow = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.65, d * 0.5),
        new THREE.MeshBasicMaterial({ color: 0xfff3c4, side: THREE.DoubleSide })
      );
      innerGlow.rotation.x = Math.PI / 2;
      innerGlow.position.set(0, h - 1.2, 0);

      // 半開きの多段スライド式ハンガードア（左右に開いて中央に整備開口部）
      [-1, 1].forEach((side) => {
        for (let p = 0; p < 2; p++) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(w * 0.19, h * 0.78, 0.45), hangarDoor);
          panel.position.set(side * (w * 0.39 - p * w * 0.16), h * 0.39, d / 2 - p * 0.35);
          grp.add(panel);
        }
      });
      // 上部ファシア梁（格納庫の巨大な桁＋航空会社カラー帯）
      const headerBeam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, h * 0.24, 1.4), hangarWall);
      headerBeam.position.set(0, h * 0.88, d / 2);
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.8, 1.0, d + 0.8),
        new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.45 })
      );
      stripe.position.y = h - 0.8;

      // 緩やかなアーチ屋根＋屋上換気ベンチレーター
      const roofArch = new THREE.Mesh(
        new THREE.CylinderGeometry(w * 0.56, w * 0.56, d + 1.2, 16, 1, false, -Math.PI * 0.28, Math.PI * 0.56),
        new THREE.MeshStandardMaterial({ color: 0x7c8a9e, roughness: 0.55, metalness: 0.35 })
      );
      roofArch.rotation.x = Math.PI / 2;
      roofArch.scale.set(1, 1, 0.35);
      roofArch.position.set(0, h - w * 0.13, 0);
      roofArch.castShadow = true;

      const roofSign = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.62, 4.8),
        new THREE.MeshBasicMaterial({
          map: createSignTexture(signText, '#1e293b', '#e2e8f0', 256, 64, 30),
          side: THREE.DoubleSide,
        })
      );
      roofSign.rotation.x = -Math.PI / 2;
      roofSign.position.set(0, h + 2.35, 0);

      // 外壁の垂直鉄骨柱リブ
      for (let rz = -d / 2 + 4; rz <= d / 2 - 4; rz += 6) {
        const ribL = new THREE.Mesh(new THREE.BoxGeometry(0.45, h, 0.45), hangarDoor);
        ribL.position.set(-w / 2 - 0.6, h / 2, rz);
        const ribR = ribL.clone();
        ribR.position.x = w / 2 + 0.6;
        grp.add(ribL, ribR);
      }

      grp.add(backWall, leftWall, rightWall, innerFloor, innerGlow, headerBeam, stripe, roofArch, roofSign);
      if (rotY) grp.rotation.y = rotY;
      this.scene.add(grp);
    };

    // 実物の羽田と同じく、JAL/ANA大型整備格納庫は「A滑走路西側・T3北の整備地区」へ配置（RWY16/B滑走路と完全非干渉！）
    addHangar(-168, -72,  32, 13, 24, 'JAL MAINT', 0x991b1b, Math.PI / 2);
    addHangar(-168, -108, 32, 13, 24, 'ANA MAINT', 0x075985, Math.PI / 2);
    addHangar(0, 168, 42, 12, 24, 'CARGO / OPS', 0x475569, 0);

    // 空港内を巡回する地上車両（GSE：フォローミーカー、燃料タンカー、バゲージ列車）
    const createGSE = (type, pathPoints, speed) => {
      const grp = new THREE.Group();
      if (type === 'PATROL') {
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(1.7, 0.9, 3.4),
          new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 })
        );
        body.position.y = 0.55;
        const cab = new THREE.Mesh(
          new THREE.BoxGeometry(1.5, 0.65, 1.6),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3 })
        );
        cab.position.set(0, 1.25, -0.1);
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 6, 6),
          new THREE.MeshBasicMaterial({ color: 0xf59e0b })
        );
        beacon.position.set(0, 1.75, -0.1);
        grp.add(body, cab, beacon);
        grp.userData.beacon = beacon;
      } else if (type === 'FUEL') {
        const cab = new THREE.Mesh(
          new THREE.BoxGeometry(2.0, 1.5, 1.8),
          new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 })
        );
        cab.position.set(0, 0.85, -2.0);
        const tank = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9, 0.9, 4.4, 10),
          new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.35, metalness: 0.4 })
        );
        tank.rotation.x = Math.PI / 2;
        tank.position.set(0, 1.2, 1.0);
        grp.add(cab, tank);
      } else {
        // バゲージカート列車（牽引車＋荷物台車2両）
        const tractor = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 0.9, 2.0),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.5 })
        );
        tractor.position.set(0, 0.5, -2.2);
        const cart1 = new THREE.Mesh(
          new THREE.BoxGeometry(1.3, 1.0, 1.9),
          new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6 })
        );
        cart1.position.set(0, 0.55, 0.2);
        const cart2 = cart1.clone();
        cart2.position.z = 2.5;
        grp.add(tractor, cart1, cart2);
      }
      grp.position.set(pathPoints[0].x, 0, pathPoints[0].z);
      this.scene.add(grp);
      this.gseVehicles.push({ group: grp, path: pathPoints, idx: 0, speed });
    };

    // T1/T2エプロン＆サービスロードを巡回する車両
    createGSE('PATROL', [
      { x: -57, z: -120 }, { x: -57, z: 120 }, { x: -33, z: 120 }, { x: -33, z: -120 },
    ], 11);
    createGSE('PATROL', [
      { x: 57, z: 120 }, { x: 57, z: -120 }, { x: 33, z: -120 }, { x: 33, z: 120 },
    ], 11);
    createGSE('FUEL', [
      { x: -34, z: -60 }, { x: -34, z: 60 }, { x: -54, z: 60 }, { x: -54, z: -60 },
    ], 6.5);
    createGSE('BAGGAGE', [
      { x: 34, z: 62 }, { x: 34, z: -62 }, { x: 54, z: -62 }, { x: 54, z: 62 },
    ], 7.0);
  }

  // 羽田の本物の道路構造（地下トンネルポータル・多摩川対岸の陸地・斜張橋）＆東京湾の船舶
  _buildRoadsAndTokyoBayShips() {
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x262b34, roughness: 0.9 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 });
    const darkHoleMat = new THREE.MeshBasicMaterial({ color: 0x05070c });
    const whiteLineMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5 });

    // 地下トンネルポータル（入口・出口）を生成するヘルパー
    const buildTunnelPortal = (x, z, rotY = 0) => {
      const p = new THREE.Group();
      p.position.set(x, 0, z);
      p.rotation.y = rotY;
      const arch = new THREE.Mesh(new THREE.BoxGeometry(10.5, 4.2, 4.0), concreteMat);
      arch.position.y = 2.1;
      const hole = new THREE.Mesh(new THREE.BoxGeometry(7.8, 3.0, 4.3), darkHoleMat);
      hole.position.y = 1.5;
      const signGreen = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.55, 0.2),
        new THREE.MeshBasicMaterial({ color: 0x22c55e })
      );
      signGreen.position.set(0, 3.6, 2.08);
      p.add(arch, hole, signGreen);
      this.scene.add(p);
    };

    // 1. 中央ターミナルアクセス道路（T1とT2の間 Z = -62 ～ +62 のみ地上、両端は地下トンネルへ！）
    //    ※南北連絡誘導路 (Z = ±130) の下を地下通過するため一切かぶらないリアルな羽田構造
    const centerRoad = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 124), roadMat);
    centerRoad.rotation.x = -Math.PI / 2;
    centerRoad.position.set(0, 0.055, 0);
    this.scene.add(centerRoad);

    for (let z = -54; z <= 54; z += 12) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 4.5), whiteLineMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(0, 0.075, z);
      this.scene.add(dash);
    }
    buildTunnelPortal(0, -63, 0);
    buildTunnelPortal(0, 63, Math.PI);

    // 2. 道路を走る車列（中央トンネル区間：T1とT2の間 Z = -60 ～ +60、両端トンネルで自然に出入り）
    //    ※周辺の川崎・多摩川・橋・D滑走路は実寸1:1の羽田衛星写真にそのまま映っているため、偽物の陸地箱は置かない
    const carColors = [0xf8fafc, 0x94a3b8, 0x334155, 0x1d4ed8, 0xd97706, 0xb91c1c, 0x0f766e];
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });

    const spawnRoadCar = (axis, laneCoord, yBase, minPos, maxPos, dir, speed, isBus) => {
      const grp = new THREE.Group();
      const len = isBus ? 5.2 : 2.6;
      const h = isBus ? 1.55 : 0.72;
      const w = isBus ? 1.45 : 1.15;
      const col = isBus ? 0xea580c : carColors[Math.floor(Math.random() * carColors.length)];
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.9 });
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.15, metalness: 0.8 });

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, len),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.25 })
      );
      body.position.y = h / 2 + 0.28;
      grp.add(body);

      if (!isBus) {
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.5, len * 0.52), glassMat);
        cabin.position.set(0, h + 0.42, -dir * 0.12);
        grp.add(cabin);
      } else {
        const busWin = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.55, len * 0.86), glassMat);
        busWin.position.set(0, h * 0.68 + 0.28, 0);
        grp.add(busWin);
      }

      const wheelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.18, 8);
      wheelGeo.rotateZ(Math.PI / 2);
      [-w / 2, w / 2].forEach((wx) => {
        [-len * 0.32, len * 0.32].forEach((wz) => {
          const wh = new THREE.Mesh(wheelGeo, tireMat);
          wh.position.set(wx, 0.26, wz);
          grp.add(wh);
        });
      });

      const hl = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.2, 0.12), headMat);
      hl.position.set(0, 0.55, dir > 0 ? len / 2 + 0.04 : -len / 2 - 0.04);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.2, 0.12), tailMat);
      tl.position.set(0, 0.55, dir > 0 ? -len / 2 - 0.04 : len / 2 + 0.04);
      grp.add(hl, tl);

      const startPos = minPos + Math.random() * (maxPos - minPos);
      grp.position.set(laneCoord, yBase, startPos);
      this.scene.add(grp);
      this.roadCars.push({ group: grp, axis, minPos, maxPos, dir, speed });
    };

    for (let i = 0; i < 4; i++) {
      spawnRoadCar('Z', -1.8, 0.1, -60, 60, 1, 11 + Math.random() * 4, i < 2);
      spawnRoadCar('Z', 1.8, 0.1, -60, 60, -1, 11 + Math.random() * 4, i < 2);
    }

    // 4. 東京湾の多彩な船舶往来（尖った船首バウ＋煙突＋厳密な海上航路で上陸バグ完全防止）
    const hullDark = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.25 });
    const hullRed = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.7 });
    const bridgeWinMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    const wakeMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.3, side: THREE.DoubleSide });
    // 落ち着いたリアル海運コンテナ色
    const containerCols = [0x991b1b, 0x1e40af, 0x166534, 0x9a3412, 0x475569, 0x115e59];

    // 尖った船首（バウ）を持つ本物の船体メッシュ生成
    const makeShipHull = (width, height, length, mat) => {
      const hw = width / 2;
      const hl = length / 2;
      const shape = new THREE.Shape();
      shape.moveTo(0, hl + width * 0.65); // 尖った船首 (-Zが進行方向になるよう後で回転)
      shape.lineTo(hw, hl * 0.55);
      shape.lineTo(hw, -hl);
      shape.lineTo(-hw, -hl);
      shape.lineTo(-hw, hl * 0.55);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2); // Yが上、-Zが船首になる！
      return new THREE.Mesh(geo, mat);
    };

    const createVessel = (kind, axis, laneCoord, minPos, maxPos, dir, speed) => {
      const ship = new THREE.Group();
      let len = 36;

      if (kind === 'CONTAINER') {
        len = 42;
        const hull = makeShipHull(8.4, 3.2, len, hullDark);
        hull.position.y = -0.3;
        const redStripe = makeShipHull(8.6, 1.0, len - 1, hullRed);
        redStripe.position.y = -1.0;
        ship.add(hull, redStripe);

        for (let cz = -12; cz <= 8; cz += 5.4) {
          for (let cx = -2.1; cx <= 2.1; cx += 4.2) {
            const stackH = 1 + Math.floor(Math.random() * 2);
            for (let sy = 0; sy < stackH; sy++) {
              const cMesh = new THREE.Mesh(
                new THREE.BoxGeometry(3.4, 2.0, 4.6),
                new THREE.MeshStandardMaterial({
                  color: containerCols[Math.floor(Math.random() * containerCols.length)],
                  roughness: 0.65,
                })
              );
              cMesh.position.set(cx, 3.8 + sy * 2.05, cz);
              ship.add(cMesh);
            }
          }
        }
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(7.0, 6.4, 5.0), whiteMat);
        bridge.position.set(0, 5.6, 15);
        const bWin = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.9, 1.2), bridgeWinMat);
        bWin.position.set(0, 7.6, 13.0);
        const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 3.6, 8), hullRed);
        funnel.position.set(0, 9.8, 16.2);
        ship.add(bridge, bWin, funnel);
      } else if (kind === 'LNG') {
        len = 40;
        const hull = makeShipHull(9.2, 3.0, len, hullDark);
        hull.position.y = -0.2;
        ship.add(hull);
        const tankMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, metalness: 0.3 });
        [-11, -3.5, 4, 11.5].forEach((tz) => {
          const sphere = new THREE.Mesh(new THREE.SphereGeometry(3.2, 14, 12), tankMat);
          sphere.position.set(0, 3.6, tz - 2);
          ship.add(sphere);
        });
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(6.8, 5.8, 4.4), whiteMat);
        bridge.position.set(0, 5.2, 15.5);
        const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.0, 3.0, 8), hullDark);
        funnel.position.set(0, 9.0, 16.5);
        ship.add(bridge, funnel);
      } else if (kind === 'FERRY') {
        len = 28;
        const hull = makeShipHull(6.4, 2.4, len, whiteMat);
        hull.position.y = -0.2;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.0, 18), whiteMat);
        cabin.position.set(0, 3.5, 1);
        const win = new THREE.Mesh(
          new THREE.BoxGeometry(5.8, 0.9, 16),
          new THREE.MeshBasicMaterial({ color: 0xfef08a })
        );
        win.position.set(0, 3.8, 1);
        const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 2.5, 8), hullRed);
        funnel.position.set(0, 5.8, 5);
        ship.add(hull, cabin, win, funnel);
      } else {
        len = 13;
        const hull = makeShipHull(4.0, 1.6, len, hullRed);
        hull.position.y = -0.2;
        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 4.0), whiteMat);
        cab.position.set(0, 2.3, 0);
        ship.add(hull, cab);
      }

      const wakePlane = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.24, len * 1.1), wakeMat);
      wakePlane.rotation.x = -Math.PI / 2;
      wakePlane.position.set(0, 0.08, len * 1.02);
      ship.add(wakePlane);

      const mastLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.45, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      mastLight.position.set(0, kind === 'TUG' ? 4.2 : 11.2, len * 0.28);
      ship.add(mastLight);

      const startPos = minPos + Math.random() * (maxPos - minPos);
      // モデルの船首は -Z 方向
      if (axis === 'Z') {
        ship.position.set(laneCoord, -1.15, startPos);
        ship.rotation.y = dir < 0 ? 0 : Math.PI;
      } else {
        ship.position.set(startPos, -1.15, laneCoord);
        ship.rotation.y = dir < 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      this.scene.add(ship);
      this.ships.push({ group: ship, axis, minPos, maxPos, dir, speed });
    };

    // 羽田の人工島・D滑走路から完全に離れた厳密な海上レーン（上陸不可能！）
    createVessel('CONTAINER', 'Z', 295, -440, 440, -1, 3.6);
    createVessel('LNG',       'Z', 355, -440, 440,  1, 2.9);
    createVessel('FERRY',     'Z', 245, -440, 120,  1, 4.8);
    createVessel('TUG',       'Z', -235, -360, 360, -1, 5.2);
    createVessel('CONTAINER', 'Z', 405, -440, 440, -1, 3.2);
    createVessel('LNG',       'X', -325, -240, 420,  1, 2.8);
    createVessel('FERRY',     'X',  365, -260, 420, -1, 4.5);
  }

  _buildRunwayLighting() {
    const glowTex = createGlowTexture();

    const addDot = (x, y, z, color, size = 2.6) => {
      const mat = new THREE.SpriteMaterial({
        map: glowTex,
        color,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.set(x, y, z);
      sp.scale.set(size, size, 1);
      this.scene.add(sp);
      this.nightLights.push(sp);
      return sp;
    };

    const makeRabbitSprite = (x, y, z) => {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          color: 0xffffff,
          transparent: true,
          opacity: 1.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.position.set(x, y, z);
      sp.scale.set(5.2, 5.2, 1);
      this.scene.add(sp);
      return sp;
    };

    [RUNWAYS.A, RUNWAYS.C].forEach((rw) => {
      // 滑走路エッジライト（グロー付き）
      for (let z = -rw.halfLength; z <= rw.halfLength; z += 18) {
        const col = Math.abs(z) > rw.halfLength - 45 ? 0xffc83d : 0xf8fafc;
        addDot(rw.x - rw.width / 2 - 1.1, 0.5, z, col, 2.5);
        addDot(rw.x + rw.width / 2 + 1.1, 0.5, z, col, 2.5);
      }

      // 末端灯（緑・赤グロー）
      for (let dx = -6; dx <= 6; dx += 3) {
        addDot(rw.x + dx, 0.5, rw.halfLength + 0.5, 0x22c55e, 2.8);
        addDot(rw.x + dx, 0.5, -rw.halfLength - 0.5, 0xef4444, 2.8);
      }

      // PAPI（進入角指示灯）
      const papiCols = [0xffffff, 0xffffff, 0xff2a2a, 0xff2a2a];
      papiCols.forEach((col, i) => {
        const sideSign = rw.id === 'A' ? -1 : 1;
        addDot(rw.x + sideSign * (rw.width / 2 + 4.5 + i * 1.9), 0.6, 118, col, 3.0);
        addDot(rw.x + sideSign * (rw.width / 2 + 4.5 + i * 1.9), 0.6, -118, col, 3.0);
      });

      // 誘導路ブルーライト
      for (let z = -140; z <= 140; z += 22) {
        addDot(rw.taxiX - 4.8, 0.4, z, 0x3b82f6, 2.0);
        addDot(rw.taxiX + 4.8, 0.4, z, 0x3b82f6, 2.0);
      }

      // 進入灯＋閃光シーケンスライト（ラビットライト）
      const northChain = [];
      const southChain = [];
      for (let i = 1; i <= 9; i++) {
        const off = rw.halfLength + i * 15;
        addDot(rw.x - 3.5, 0.6, off, 0xffeedd, 2.8);
        addDot(rw.x + 3.5, 0.6, off, 0xffeedd, 2.8);
        northChain.push(makeRabbitSprite(rw.x, 0.85, off));

        addDot(rw.x - 3.5, 0.6, -off, 0xffeedd, 2.8);
        addDot(rw.x + 3.5, 0.6, -off, 0xffeedd, 2.8);
        southChain.push(makeRabbitSprite(rw.x, 0.85, -off));
      }
      this.rabbitLightsNorth.push(northChain);
      this.rabbitLightsSouth.push(southChain);
    });
  }

  _buildWakeVisualizers() {
    const ringGeo = new THREE.TorusGeometry(2.5, 0.22, 8, 18);
    [RUNWAYS.A, RUNWAYS.C].forEach((rw) => {
      for (let i = 0; i < 12; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0 });
        const left = new THREE.Mesh(ringGeo, mat);
        const right = new THREE.Mesh(ringGeo, mat.clone());
        const z = -110 + i * 20;
        left.position.set(rw.x - 4.0, 2.4, z);
        right.position.set(rw.x + 4.0, 2.4, z);
        this.scene.add(left, right);
        this.wakeVisuals[rw.id].push({ left, right, phase: i * 0.6 });
      }
    });
  }

  // 精密3D旅客機メッシュ生成（外部 .glb 読み込み時はそれをクローン使用、未配置時は内蔵流線型モデル）
  createAircraftMesh(ac) {
    const group = new THREE.Group();
    const s = ac.classSpec.scale;

    if (this.customAircraftTemplate) {
      const modelClone = this.customAircraftTemplate.clone(true);
      group.add(modelClone);

      const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const strobeL = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), strobeMat);
      strobeL.position.set(-6.0, 1.5, 0.8);
      const strobeR = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), strobeMat);
      strobeR.position.set(6.0, 1.5, 0.8);
      const coneGeo = new THREE.ConeGeometry(1.5, 14, 10, 1, true);
      coneGeo.rotateX(Math.PI / 2);
      const landingBeam = new THREE.Mesh(
        coneGeo,
        new THREE.MeshBasicMaterial({
          color: 0xfff8dc,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      landingBeam.position.set(0, 0.95, -12.0);
      group.add(strobeL, strobeR, landingBeam);

      group.scale.setScalar(s);
      group.userData = { aircraftId: ac.id, strobeL, strobeR, landingBeam, gearGroup: null, propellers: [], strobePhase: Math.random() * Math.PI * 2 };
      group.traverse((child) => {
        if (child.isMesh) child.userData.aircraftId = ac.id;
      });
      this.scene.add(group);
      this.aircraftMeshes.set(ac.id, group);
      return group;
    }

    const isBlackBody = ac.airline.code === 'SFJ';
    const isProp = ac.model === 'DH8D' || ac.model === 'ATR72';
    const isQuad = ac.model === 'B748' || ac.model === 'A380';
    const isRearJet = ac.model === 'CRJ7';
    const propellers = [];

    const fuseTex = createFuselageTexture(ac.airline, isBlackBody);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: isBlackBody ? 0x181b22 : 0xf4f7fb,
      roughness: 0.22,
      metalness: 0.28,
    });
    const fuseSideMat = new THREE.MeshStandardMaterial({
      map: fuseTex,
      roughness: 0.24,
      metalness: 0.26,
    });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xd1d9e4, roughness: 0.32, metalness: 0.36 });
    const tailMat = new THREE.MeshStandardMaterial({
      color: ac.airline.code === 'JAL' ? 0xf8fafc : ac.airline.tail,
      roughness: 0.3,
      metalness: 0.2,
    });
    const tailLogoMat = new THREE.MeshBasicMaterial({
      map: getAirlineTailTexture(ac.airline.code),
      side: THREE.DoubleSide,
    });
    const accentMat = new THREE.MeshStandardMaterial({ color: ac.airline.primary, roughness: 0.32 });
    const engineMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.38, metalness: 0.65 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1322, roughness: 0.08, metalness: 0.92 });

    // 1. LatheGeometry による実機比率の流線型胴体（全長 11.4・細長く優美なノーズ＆テール曲線）
    const profilePts = [
      new THREE.Vector2(0.0,  -5.65), // ノーズ先端
      new THREE.Vector2(0.24, -5.35),
      new THREE.Vector2(0.46, -4.85),
      new THREE.Vector2(0.62, -4.10), // コクピット付近
      new THREE.Vector2(0.68, -3.10), // キャビン前端
      new THREE.Vector2(0.69,  0.00), // 中央
      new THREE.Vector2(0.68,  2.40), // キャビン後端
      new THREE.Vector2(0.56,  3.65),
      new THREE.Vector2(0.36,  4.65),
      new THREE.Vector2(0.16,  5.40),
      new THREE.Vector2(0.05,  5.75), // APU排気口
    ];
    const fuseGeo = new THREE.LatheGeometry(profilePts, 24);
    fuseGeo.rotateX(Math.PI / 2); // Latheの+Y軸を+Z(後方)へ、-Yを-Z(ノーズ前方)へ
    const fuselage = new THREE.Mesh(fuseGeo, bodyMat);
    fuselage.position.y = 1.28;
    fuselage.castShadow = true;
    group.add(fuselage);

    // 客室窓＆胴体側面エアラインロゴ帯（UV方向を正確に一致させ、左右どちらからも正立して見える）
    const cabinSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.705, 0.705, 6.2, 24, 1, true), fuseSideMat);
    cabinSleeve.rotation.x = Math.PI / 2;
    cabinSleeve.position.set(0, 1.28, -0.35);
    group.add(cabinSleeve);

    // 2. 曲面6枚構成のリアルなコクピット風防ウィンドウ（V字カーブ）
    [-0.32, 0.32].forEach((side) => {
      const paneFront = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.08), glassMat);
      paneFront.position.set(side * 0.56, 1.56, -4.55);
      paneFront.rotation.y = side > 0 ? -0.38 : 0.38;
      paneFront.rotation.x = -0.32;
      const paneSide = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.19, 0.38), glassMat);
      paneSide.position.set(side * 1.15, 1.56, -4.28);
      paneSide.rotation.y = side > 0 ? -0.18 : 0.18;
      group.add(paneFront, paneSide);
    });

    // 3. 胴体上部ディテール（衛星Wi-Fiレドーム＆VHFブレードアンテナ2本＋翼胴フェアリング）
    const wifiDome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), bodyMat);
    wifiDome.scale.set(0.75, 0.42, 2.3);
    wifiDome.position.set(0, 1.97, 0.8);
    const ant1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.22), bodyMat);
    ant1.position.set(0, 2.06, -1.8);
    const ant2 = ant1.clone();
    ant2.position.set(0, 2.02, 2.2);
    const bellyFairing = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 10), bodyMat);
    bellyFairing.scale.set(1.06, 0.65, 2.8);
    bellyFairing.position.set(0, 0.96, 0.1);
    group.add(wifiDome, ant1, ant2, bellyFairing);

    // 4発ジャンボ (B748/A380) の2階建てアッパーデッキ造形
    if (isQuad) {
      const upperLen = ac.model === 'A380' ? 6.6 : 3.4;
      const upperZ = ac.model === 'A380' ? -0.4 : -2.1;
      const upperDeck = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, upperLen, 14), bodyMat);
      upperDeck.rotation.x = Math.PI / 2;
      upperDeck.position.set(0, 1.88, upperZ);
      const upperNose = new THREE.Mesh(new THREE.SphereGeometry(0.52, 12, 10), bodyMat);
      upperNose.scale.set(1, 0.88, 1.5);
      upperNose.position.set(0, 1.86, upperZ - upperLen / 2);
      group.add(upperDeck, upperNose);
    }

    // 4. 着陸脚（ノーズギア＋メインギア・ダブルタイヤ仕様、離昇後に自動格納）
    const gearGroup = new THREE.Group();
    const strutMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.9 });
    const addGear = (gx, gz, dual = false) => {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.88, 6), strutMat);
      strut.position.set(gx, 0.44, gz);
      gearGroup.add(strut);
      const offsets = dual ? [-0.14, 0.14] : [0];
      offsets.forEach((ox) => {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 8), tireMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(gx + ox, 0.22, gz);
        gearGroup.add(wheel);
      });
    };
    addGear(0, -3.7, false);
    addGear(-1.35, 0.35, true);
    addGear(1.35, 0.35, true);
    group.add(gearGroup);

    // 5. 3D立体テーパー主翼 ＋ 実機上反角 (5.5°) ＋ ブレンデッドウイングレット
    const wingY = isProp ? 1.86 : 1.02;
    const dihedral = isProp ? 0.02 : 0.095; // 約5.5度の上反角
    const wingShape = new THREE.Shape();
    if (isProp) {
      wingShape.moveTo(0, -0.75);
      wingShape.lineTo(6.2, -0.35);
      wingShape.lineTo(6.2, 0.42);
      wingShape.lineTo(0, 0.65);
    } else {
      wingShape.moveTo(0, -1.45);
      wingShape.lineTo(6.3, 1.55);
      wingShape.lineTo(6.3, 2.25);
      wingShape.lineTo(2.4, 1.25);
      wingShape.lineTo(0, 1.15);
    }
    wingShape.closePath();

    const makeWingSide = (sideSign) => {
      const wGrp = new THREE.Group();
      wGrp.position.set(sideSign * 0.45, wingY, -0.35);
      wGrp.rotation.z = sideSign * dihedral;

      const wGeo = new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.16,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2,
      });
      wGeo.rotateX(Math.PI / 2);
      const wMesh = new THREE.Mesh(wGeo, wingMat);
      if (sideSign < 0) wMesh.scale.x = -1;
      wMesh.castShadow = true;
      wGrp.add(wMesh);

      if (!isProp) {
        // 滑らかに反り上がるブレンデッドウイングレット
        const wlet = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.05, 0.68), tailMat);
        wlet.position.set(sideSign * 6.38, 0.42, 1.9);
        wlet.rotation.z = sideSign * -0.28;
        wlet.rotation.x = 0.18;
        wGrp.add(wlet);

        // 主翼下のフラップトラックフェアリング（3本ずつ）
        const flapGeo = new THREE.ConeGeometry(0.1, 1.15, 6);
        flapGeo.rotateX(Math.PI / 2);
        [1.7, 3.2, 4.7].forEach((fx) => {
          const pod = new THREE.Mesh(flapGeo, bodyMat);
          pod.position.set(sideSign * fx, -0.14, fx * 0.35 + 0.4);
          wGrp.add(pod);
        });
      }
      return wGrp;
    };
    group.add(makeWingSide(1), makeWingSide(-1));

    // 6. 後退角付き水平尾翼（プロペラ機・CRJ7はT字尾翼）
    const hShape = new THREE.Shape();
    hShape.moveTo(0, -0.55);
    hShape.lineTo(2.3, 0.45);
    hShape.lineTo(2.3, 0.92);
    hShape.lineTo(0, 0.55);
    hShape.closePath();
    const hGeo = new THREE.ExtrudeGeometry(hShape, { depth: 0.09, bevelEnabled: false });
    hGeo.rotateX(Math.PI / 2);
    const hY = isProp || isRearJet ? 3.85 : 1.48;
    const hZ = isProp || isRearJet ? 5.15 : 4.75;
    const hRight = new THREE.Mesh(hGeo, wingMat);
    hRight.position.set(0.12, hY, hZ);
    hRight.rotation.z = 0.08;
    const hLeft = hRight.clone();
    hLeft.scale.x = -1;
    hLeft.position.x = -0.12;
    hLeft.rotation.z = -0.08;
    group.add(hRight, hLeft);

    // 7. 垂直尾翼（付け根のドーサルフィン付き優美な後退シルエット＋航空会社ロゴ）
    const vStabShape = new THREE.Shape();
    vStabShape.moveTo(-0.9, 0);    // 前方ドーサルフィン付け根
    vStabShape.lineTo(2.2, 0);
    vStabShape.lineTo(2.95, 2.75); // 尾翼頂点後端
    vStabShape.lineTo(1.95, 2.75); // 尾翼頂点前端
    vStabShape.lineTo(0.2, 0.55);
    vStabShape.closePath();
    const vStabGeo = new THREE.ExtrudeGeometry(vStabShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    vStabGeo.rotateY(-Math.PI / 2);
    const vStab = new THREE.Mesh(vStabGeo, tailMat);
    vStab.position.set(0.08, 1.42, 3.25);
    vStab.castShadow = true;
    group.add(vStab);

    // 8. 流線型パイロン懸架のターボファンエンジン / プロペラエンジン
    const makeTurbofan = (px, py, pz, scale = 1.0) => {
      const eng = new THREE.Group();
      eng.position.set(px, py, pz);
      eng.scale.setScalar(scale);

      // パイロン（主翼へ繋ぐ支柱）
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 1.5), wingMat);
      pylon.position.set(0, 0.42, 0.45);
      const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.41, 1.9, 16), bodyMat);
      nacelle.rotation.x = Math.PI / 2;
      const inletRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.46, 0.06, 8, 18),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.12, metalness: 0.94 })
      );
      inletRing.position.z = -0.94;
      const fanCore = new THREE.Mesh(
        new THREE.CircleGeometry(0.41, 14),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.85 })
      );
      fanCore.rotation.y = Math.PI;
      fanCore.position.z = -0.92;
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.25, 8), bodyMat);
      spinner.rotation.x = -Math.PI / 2;
      spinner.position.z = -0.98;
      const exhaust = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.72, 12), engineMat);
      exhaust.rotation.x = Math.PI / 2;
      exhaust.position.z = 1.15;
      eng.add(pylon, nacelle, inletRing, fanCore, spinner, exhaust);
      return eng;
    };

    if (isProp) {
      [-2.35, 2.35].forEach((px) => {
        const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 2.4, 12), bodyMat);
        nac.rotation.x = Math.PI / 2;
        nac.position.set(px, 1.72, -0.7);
        const propHub = new THREE.Group();
        propHub.position.set(px, 1.72, -1.96);
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 8), engineMat);
        sp.rotation.x = -Math.PI / 2;
        const bladeMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
        const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.13, 0.05), bladeMat);
        const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.13, 2.35, 0.05), bladeMat);
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(1.18, 16),
          new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.2, side: THREE.DoubleSide })
        );
        propHub.add(sp, b1, b2, disc);
        group.add(nac, propHub);
        propellers.push(propHub);
      });
    } else if (isQuad) {
      group.add(
        makeTurbofan(-2.25, 0.85, -0.55, 0.94),
        makeTurbofan(2.25, 0.85, -0.55, 0.94),
        makeTurbofan(-4.25, 1.02, 0.45, 0.88),
        makeTurbofan(4.25, 1.02, 0.45, 0.88)
      );
    } else if (isRearJet) {
      group.add(makeTurbofan(-1.05, 1.65, 3.1, 0.78), makeTurbofan(1.05, 1.65, 3.1, 0.78));
    } else {
      group.add(makeTurbofan(-2.45, 0.86, -0.4, 1.02), makeTurbofan(2.45, 0.86, -0.4, 1.02));
    }

    // 9. ナビゲーションライト（左赤・右緑）・ストロボ・着陸灯
    const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
    navRed.position.set(-6.75, wingY + 0.65, 1.55);
    const navGreen = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), new THREE.MeshBasicMaterial({ color: 0x22ff44 }));
    navGreen.position.set(6.75, wingY + 0.65, 1.55);
    group.add(navRed, navGreen);

    const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const strobeL = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), strobeMat);
    strobeL.position.set(-6.8, wingY + 0.72, 1.75);
    const strobeR = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), strobeMat);
    strobeR.position.set(6.8, wingY + 0.72, 1.75);
    group.add(strobeL, strobeR);

    const coneGeo = new THREE.ConeGeometry(1.5, 14, 10, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    const landingBeam = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfff8dc,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    landingBeam.position.set(0, 0.95, -12.2);
    group.add(landingBeam);

    group.scale.setScalar(s);
    group.userData = { aircraftId: ac.id, strobeL, strobeR, landingBeam, gearGroup, propellers, strobePhase: Math.random() * Math.PI * 2 };
    group.traverse((child) => {
      if (child.isMesh) child.userData.aircraftId = ac.id;
    });

    this.scene.add(group);
    this.aircraftMeshes.set(ac.id, group);
    return group;
  }

  removeAircraftMesh(id) {
    const mesh = this.aircraftMeshes.get(id);
    if (mesh) {
      this.scene.remove(mesh);
      this.aircraftMeshes.delete(id);
    }
  }

  spawnTouchdownSmoke(x, z) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.72 });
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.75 + Math.random() * 0.6, 6, 6), mat.clone());
      p.position.set(x + (Math.random() - 0.5) * 3.0, 0.6, z + (Math.random() - 0.5) * 2.5);
      this.scene.add(p);
      this.smokeParticles.push({
        mesh: p,
        vx: (Math.random() - 0.5) * 3.5,
        vy: 1.5 + Math.random() * 1.8,
        vz: (Math.random() - 0.5) * 3.5,
        age: 0,
        maxAge: 1.4 + Math.random() * 0.6,
      });
    }
  }

  setTimeMode(modeKey) {
    const cfg = TIME_MODES[modeKey] || TIME_MODES.DUSK;

    // 物理ベース Sky シェーダーの太陽高度・大気散乱を更新
    const uniforms = this.physSky.material.uniforms;
    let elevation = 3.2;
    let azimuth = -125;
    if (modeKey === 'DAY') {
      elevation = 36;
      azimuth = -140;
      uniforms['turbidity'].value = 4.5;
      uniforms['rayleigh'].value = 1.6;
      uniforms['mieCoefficient'].value = 0.004;
      uniforms['mieDirectionalG'].value = 0.78;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.14;
        this.bloomPass.threshold = 0.92;
      }
      this.renderer.toneMappingExposure = 1.02;
    } else if (modeKey === 'NIGHT') {
      elevation = -4.5;
      azimuth = -120;
      uniforms['turbidity'].value = 2.0;
      uniforms['rayleigh'].value = 0.25;
      uniforms['mieCoefficient'].value = 0.002;
      uniforms['mieDirectionalG'].value = 0.85;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.58;
        this.bloomPass.threshold = 0.65;
      }
      this.renderer.toneMappingExposure = 1.15;
    } else {
      // DUSK（夕暮れ：最もフォトリアルなゴールデンアワー）
      elevation = 2.8;
      azimuth = -118;
      uniforms['turbidity'].value = 9.0;
      uniforms['rayleigh'].value = 2.8;
      uniforms['mieCoefficient'].value = 0.008;
      uniforms['mieDirectionalG'].value = 0.86;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.42;
        this.bloomPass.threshold = 0.75;
      }
      this.renderer.toneMappingExposure = 1.08;
    }

    const phi = THREE.MathUtils.degToRad(90 - elevation);
    const theta = THREE.MathUtils.degToRad(azimuth);
    const sunPos = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    uniforms['sunPosition'].value.copy(sunPos);
    this.sunLight.position.copy(sunPos).multiplyScalar(320);
    if (this.sunLight.position.y < 18) this.sunLight.position.y = 26;

    // 物理スカイから環境反射（IBL）をリアルタイム再生成
    if (this.pmremGenerator) {
      if (this.scene.environment) this.scene.environment.dispose();
      const skyScene = new THREE.Scene();
      const envSky = this.physSky.clone();
      skyScene.add(envSky);
      this.scene.environment = this.pmremGenerator.fromScene(skyScene, 0.03).texture;
    }

    this.scene.fog.color.setHex(cfg.fogColor);
    this.scene.fog.density = cfg.fogDensity;
    this.sunLight.color.setHex(cfg.sunColor);
    this.sunLight.intensity = cfg.sunIntensity;
    this.ambientLight.color.setHex(cfg.ambientColor);
    this.ambientLight.intensity = cfg.ambientIntensity;
    if (this.waterMat && cfg.waterColor) {
      this.waterMat.color.setHex(cfg.waterColor);
    }
    this.cityLights.visible = cfg.lightsOn;
    this.nightLights.forEach((l) => {
      l.visible = cfg.lightsOn;
    });
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    if (mode === 'OVERVIEW') {
      this.orbit.theta = 0.48;
      this.orbit.phi = 0.78;
      this.orbit.radius = 275;
      this.orbit.target.set(0, 0, 5);
    } else if (mode === 'TOWER') {
      this.towerLook.yaw = 0;
      this.towerLook.pitch = -0.26;
    }
  }

  setFlowDirection(dir) {
    this.flowDir = dir; // NORTH | SOUTH
  }

  _bindCameraInput() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.dragDist = 0;
      this.lastPointer.x = e.clientX;
      this.lastPointer.y = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.dragDist += Math.abs(dx) + Math.abs(dy);
      this.lastPointer.x = e.clientX;
      this.lastPointer.y = e.clientY;

      if (this.cameraMode === 'OVERVIEW') {
        this.orbit.theta -= dx * 0.0055;
        this.orbit.phi = Math.max(0.2, Math.min(1.42, this.orbit.phi - dy * 0.0055));
      } else if (this.cameraMode === 'TOWER') {
        this.towerLook.yaw -= dx * 0.0045;
        this.towerLook.pitch = Math.max(-0.85, Math.min(0.25, this.towerLook.pitch - dy * 0.0035));
      }
    });

    window.addEventListener('pointerup', (e) => {
      const wasClick = this.isDragging && this.dragDist < 7;
      this.isDragging = false;
      if (wasClick && e.target === el && this.onAircraftClick) {
        this._pickAircraftAt(e.clientX, e.clientY);
      }
    });

    el.addEventListener(
      'wheel',
      (e) => {
        if (this.cameraMode !== 'OVERVIEW') return;
        e.preventDefault();
        this.orbit.radius = Math.max(95, Math.min(720, this.orbit.radius + e.deltaY * 0.2));
      },
      { passive: false }
    );
  }

  setViewLayout(layout) {
    this.viewLayout = layout; // SINGLE | MULTI
  }

  // メインビューポートの矩形（CSSピクセル基準）を取得
  getMainViewportRect() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (this.viewLayout === 'MULTI') {
      const mainH = Math.floor(h * 0.64);
      return { x: 0, y: 0, width: w, height: mainH };
    }
    return { x: 0, y: 0, width: w, height: h };
  }

  // 3D空間上の飛行機本体をクリックして選択
  _pickAircraftAt(clientX, clientY) {
    const vp = this.getMainViewportRect();
    const rect = this.renderer.domElement.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    if (ly > vp.height) return; // 下部サブモニター領域外

    const mouse = new THREE.Vector2(
      (lx / vp.width) * 2 - 1,
      -(ly / vp.height) * 2 + 1
    );
    this.raycaster.setFromCamera(mouse, this.camera);
    const meshes = Array.from(this.aircraftMeshes.values());
    const hits = this.raycaster.intersectObjects(meshes, true);
    if (hits.length > 0) {
      const id = hits[0].object.userData.aircraftId;
      if (id) this.onAircraftClick(id);
    }
  }

  projectToScreen(pos) {
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const toPos = pos.clone().sub(this.camera.position);
    if (camDir.dot(toPos) <= 0.1) {
      return { x: -9999, y: -9999, visible: false };
    }

    const v = pos.clone().project(this.camera);
    const vp = this.getMainViewportRect();
    const visible = v.z >= -1 && v.z <= 1 && v.x >= -1.05 && v.x <= 1.05 && v.y >= -1.05 && v.y <= 1.05;
    return {
      x: (v.x * 0.5 + 0.5) * vp.width,
      y: (-v.y * 0.5 + 0.5) * vp.height,
      visible,
    };
  }

  update(dt, aircraftList, selectedId, wakeMap) {
    this.elapsed += dt;

    if (this.radarDish) {
      this.radarDish.rotation.y += dt * 1.9;
    }

    // 閃光進入灯（ラビットライト）
    const activeChains = this.flowDir === 'NORTH' ? this.rabbitLightsNorth : this.rabbitLightsSouth;
    const inactiveChains = this.flowDir === 'NORTH' ? this.rabbitLightsSouth : this.rabbitLightsNorth;
    const litIdx = 8 - Math.floor((this.elapsed * 13) % 9);
    activeChains.forEach((chain) => chain.forEach((m, i) => (m.visible = i === litIdx)));
    inactiveChains.forEach((chain) => chain.forEach((m) => (m.visible = false)));

    // A・C滑走路それぞれの後方乱気流を可視化
    ['A', 'C'].forEach((rwId) => {
      const ws = wakeMap[rwId];
      const opacity = ws && ws.remaining > 0 ? Math.min(0.62, (ws.remaining / 28) * 0.62) : 0;
      const col = ws && ws.classKey === 'HEAVY' ? 0xf97316 : 0xfacc15;
      this.wakeVisuals[rwId].forEach((pair) => {
        pair.left.visible = opacity > 0.02;
        pair.right.visible = opacity > 0.02;
        if (opacity > 0.02) {
          const pulse = 0.75 + 0.25 * Math.sin(this.elapsed * 3.5 + pair.phase);
          pair.left.material.opacity = opacity * pulse;
          pair.right.material.opacity = opacity * pulse;
          pair.left.material.color.setHex(col);
          pair.right.material.color.setHex(col);
          pair.left.rotation.z = this.elapsed * 2.2 + pair.phase;
          pair.right.rotation.z = -this.elapsed * 2.2 - pair.phase;
        }
      });
    });

    // 機体同期
    let selectedAc = null;
    aircraftList.forEach((ac) => {
      let mesh = this.aircraftMeshes.get(ac.id);
      if (!mesh) mesh = this.createAircraftMesh(ac);

      mesh.position.set(ac.x, ac.y, ac.z);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = ac.heading;
      mesh.rotation.x = ac.pitch;
      mesh.rotation.z = ac.roll;

      const strobeOn =
        ac.state !== 'AT_GATE' && Math.sin(this.elapsed * 7.5 + mesh.userData.strobePhase) > 0.86;
      mesh.userData.strobeL.visible = strobeOn;
      mesh.userData.strobeR.visible = strobeOn;

      const beamOn =
        ac.state === 'APPROACH' ||
        ac.state === 'FINAL' ||
        ac.state === 'FLARE' ||
        ac.state === 'TAKEOFF_ROLL' ||
        ac.state === 'CLIMB' ||
        ac.state === 'GO_AROUND';
      mesh.userData.landingBeam.visible = beamOn;
      // 離昇・ゴーアラウンドで高度が上がったらランディングギアを格納
      if (mesh.userData.gearGroup) {
        mesh.userData.gearGroup.visible = !(ac.y > 10 && (ac.state === 'CLIMB' || ac.state === 'GO_AROUND'));
      }
      if (mesh.userData.propellers && mesh.userData.propellers.length > 0 && ac.state !== 'AT_GATE') {
        mesh.userData.propellers.forEach((p) => {
          p.rotation.z += dt * 36;
        });
      }

      if (ac.id === selectedId) selectedAc = ac;
    });

    if (selectedAc) {
      this.selectionRing.visible = true;
      this.selectionRing.position.set(selectedAc.x, Math.max(0.25, selectedAc.y), selectedAc.z);
      this.selectionRing.material.color.setHex(selectedAc.emergency ? 0xef4444 : 0x38bdf8);
    } else {
      this.selectionRing.visible = false;
    }

    // タイヤスモーク
    for (let i = this.smokeParticles.length - 1; i >= 0; i--) {
      const p = this.smokeParticles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.mesh);
        this.smokeParticles.splice(i, 1);
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.addScalar(dt * 1.4);
      p.mesh.material.opacity = 0.72 * (1 - p.age / p.maxAge);
    }

    // カメラ更新
    if (this.cameraMode === 'TOWER') {
      // 管制塔の展望室前面（高さ28・屋根やガラスに干渉しない自然な位置）から360度見渡す
      const towerPos = new THREE.Vector3(0, 29, -76);
      this.camera.position.lerp(towerPos, 0.18);
      const lookDist = 120;
      const lx = towerPos.x + Math.sin(this.towerLook.yaw) * Math.cos(this.towerLook.pitch) * lookDist;
      const ly = towerPos.y + Math.sin(this.towerLook.pitch) * lookDist;
      const lz = towerPos.z + Math.cos(this.towerLook.yaw) * Math.cos(this.towerLook.pitch) * lookDist;
      this.camera.lookAt(lx, ly, lz);
    } else if (this.cameraMode === 'FOLLOW' && selectedAc) {
      const desired = new THREE.Vector3(selectedAc.x + 28, selectedAc.y + 18, selectedAc.z + 28);
      this.camera.position.lerp(desired, 0.08);
      this.camera.lookAt(selectedAc.x, selectedAc.y + 1.5, selectedAc.z);
    } else {
      const { theta, phi, radius, target } = this.orbit;
      this.camera.position.set(
        target.x + radius * Math.sin(phi) * Math.sin(theta),
        Math.max(15, target.y + radius * Math.cos(phi)),
        target.z + radius * Math.sin(phi) * Math.cos(theta)
      );
      this.camera.lookAt(target);
    }

    // プッシュバック牽引車（トーイングトラクター）を機首に連動させる
    const activePushbacks = new Map();
    aircraftList.forEach((ac) => {
      if (ac.state === 'PUSHBACK' && ac.pushbackGateId) {
        activePushbacks.set(ac.pushbackGateId, ac);
      }
    });
    for (const [gateId, tugObj] of this.gateTugs.entries()) {
      const pbAc = activePushbacks.get(gateId);
      if (pbAc) {
        // 機体のノーズ（前方 -Z ローカル座標）の先に牽引車を連結配置
        const noseOffset = 5.4 * pbAc.classSpec.scale;
        const nx = pbAc.x - Math.sin(pbAc.heading) * noseOffset;
        const nz = pbAc.z - Math.cos(pbAc.heading) * noseOffset;
        tugObj.group.position.lerp(new THREE.Vector3(nx, 0, nz), Math.min(1, dt * 8));
        tugObj.group.rotation.y = pbAc.heading;
        tugObj.beacon.visible = Math.sin(this.elapsed * 14) > 0;
        tugObj.towBar.visible = true;
      } else {
        tugObj.group.position.lerp(tugObj.homePos, Math.min(1, dt * 2.5));
        tugObj.group.rotation.y = tugObj.homeRot;
        tugObj.beacon.visible = false;
        tugObj.towBar.visible = false;
      }
    }

    // ゲート駐機中・折り返し準備中の機体にケータリング車＆給油車を横付け表示
    const parkedGateIds = new Set();
    aircraftList.forEach((ac) => {
      if ((ac.state === 'PARKED_DONE' || ac.state === 'AT_GATE') && ac.gateId) {
        parkedGateIds.add(ac.gateId);
      }
    });
    for (const [gateId, srv] of this.gateServices.entries()) {
      const active = parkedGateIds.has(gateId);
      srv.group.visible = active;
      if (active) {
        srv.beacon.visible = Math.sin(this.elapsed * 10) > 0;
      }
    }

    // 空港巡回車両（GSE）の移動更新
    this.gseVehicles.forEach((v) => {
      const target = v.path[v.idx];
      const dx = target.x - v.group.position.x;
      const dz = target.z - v.group.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.5) {
        v.idx = (v.idx + 1) % v.path.length;
      } else {
        const step = Math.min(dist, v.speed * dt);
        v.group.position.x += (dx / dist) * step;
        v.group.position.z += (dz / dist) * step;
        v.group.rotation.y = Math.atan2(-dx, -dz);
      }
      if (v.group.userData.beacon) {
        v.group.userData.beacon.visible = Math.sin(this.elapsed * 12 + v.idx) > 0;
      }
    });

    // 周辺道路（中央トンネル間 & 多摩川斜張橋）の車列移動
    this.roadCars.forEach((c) => {
      if (c.axis === 'Z') {
        c.group.position.z += c.dir * c.speed * dt;
        if (c.dir > 0 && c.group.position.z > c.maxPos) c.group.position.z = c.minPos;
        if (c.dir < 0 && c.group.position.z < c.minPos) c.group.position.z = c.maxPos;
      } else {
        c.group.position.x += c.dir * c.speed * dt;
        if (c.dir > 0 && c.group.position.x > c.maxPos) c.group.position.x = c.minPos;
        if (c.dir < 0 && c.group.position.x < c.minPos) c.group.position.x = c.maxPos;
      }
    });

    // 東京湾の水面の波をゆっくり揺らす
    if (this.waterBump) {
      this.waterBump.offset.x = (this.waterBump.offset.x + dt * 0.015) % 1;
      this.waterBump.offset.y = (this.waterBump.offset.y + dt * 0.01) % 1;
    }

    // 東京湾の多彩な船舶の往来（厳密な直線航路ループで空港上陸を100%防止）
    this.ships.forEach((s) => {
      if (s.axis === 'Z') {
        s.group.position.z += s.dir * s.speed * dt;
        if (s.dir > 0 && s.group.position.z > s.maxPos) s.group.position.z = s.minPos;
        if (s.dir < 0 && s.group.position.z < s.minPos) s.group.position.z = s.maxPos;
      } else {
        s.group.position.x += s.dir * s.speed * dt;
        if (s.dir > 0 && s.group.position.x > s.maxPos) s.group.position.x = s.minPos;
        if (s.dir < 0 && s.group.position.x < s.minPos) s.group.position.x = s.maxPos;
      }
    });

    // レンダリング（1画面 or 3画面マルチモニター）
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    if (this.viewLayout === 'MULTI') {
      const mainH = Math.floor(h * 0.64);
      const subH = h - mainH;
      const halfW = Math.floor(w / 2);

      this.renderer.setScissorTest(true);

      // 1. 上部メインビュー（自由操作カメラ）
      this.camera.aspect = w / mainH;
      this.camera.updateProjectionMatrix();
      this.renderer.setViewport(0, subH, w, mainH);
      this.renderer.setScissor(0, subH, w, mainH);
      this.renderer.render(this.scene, this.camera);

      // 2. 下部左：A滑走路 (34L / 16R) 専用監視カメラ
      const dirSign = this.flowDir === 'NORTH' ? 1 : -1;
      this.camRwyA.aspect = halfW / subH;
      this.camRwyA.updateProjectionMatrix();
      this.camRwyA.position.set(-148, 42, dirSign * 175);
      this.camRwyA.lookAt(-90, 4, dirSign * -10);
      this.renderer.setViewport(0, 0, halfW, subH);
      this.renderer.setScissor(0, 0, halfW, subH);
      this.renderer.render(this.scene, this.camRwyA);

      // 3. 下部右：C滑走路 (34R / 16L) 専用監視カメラ
      this.camRwyC.aspect = (w - halfW) / subH;
      this.camRwyC.updateProjectionMatrix();
      this.camRwyC.position.set(148, 42, dirSign * 175);
      this.camRwyC.lookAt(90, 4, dirSign * -10);
      this.renderer.setViewport(halfW, 0, w - halfW, subH);
      this.renderer.setScissor(halfW, 0, w - halfW, subH);
      this.renderer.render(this.scene, this.camRwyC);

      this.renderer.setScissorTest(false);
    } else {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setViewport(0, 0, w, h);
      if (this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
  }
}
