import * as THREE from 'three';
import { AIRLINES } from './config.js?v=24';
import { ATCRadio } from './audio.js?v=24';
import { AirportScene } from './scene.js?v=24';
import { ATCSimulation } from './simulation.js?v=24';

// DOM 参照
const viewport = document.getElementById('viewport');
const tagLayer = document.getElementById('tag-layer');
const btnRwyChange = document.getElementById('btn-rwy-change');
const hudRunway = document.getElementById('hud-runway');
const hudWind = document.getElementById('hud-wind');
const hudTailwind = document.getElementById('hud-tailwind');
const wakeBar = document.getElementById('wake-bar');
const hudWakeText = document.getElementById('hud-wake-text');
const hudHandled = document.getElementById('hud-handled');
const hudScore = document.getElementById('hud-score');
const hudSafety = document.getElementById('hud-safety');

const cmdTarget = document.getElementById('cmd-target');
const cmdInfo = document.getElementById('cmd-info');
const cmdButtons = document.getElementById('cmd-buttons');
const flightStripsEl = document.getElementById('flight-strips');
const stripCountEl = document.getElementById('strip-count');
const radioLogEl = document.getElementById('radio-log');
const toastContainer = document.getElementById('toast-container');

const startOverlay = document.getElementById('start-overlay');
const gameoverOverlay = document.getElementById('gameover-overlay');
const resScore = document.getElementById('res-score');
const resHandled = document.getElementById('res-handled');
const multiviewOverlay = document.getElementById('multiview-overlay');
const subcamLeftLabel = document.getElementById('subcam-left-label');
const subcamRightLabel = document.getElementById('subcam-right-label');
const fidsPanel = document.getElementById('fids-panel');
const fidsDepBody = document.getElementById('fids-dep-body');
const fidsArrBody = document.getElementById('fids-arr-body');
const fidsTimeDep = document.getElementById('fids-time-dep');
const fidsTimeArr = document.getElementById('fids-time-arr');
const radarPanel = document.getElementById('radar-panel');
const radarCanvas = document.getElementById('radar-canvas');
const radarCtx = radarCanvas ? radarCanvas.getContext('2d') : null;
const statsOverlay = document.getElementById('stats-overlay');
const statTotalArr = document.getElementById('stat-total-arr');
const statTotalDep = document.getElementById('stat-total-dep');
const statActive = document.getElementById('stat-active');
const statsAirlineGrid = document.getElementById('stats-airline-grid');

// 無線ログ追加
function appendRadioLog(msg) {
  const div = document.createElement('div');
  div.className = `radio-entry ${msg.role}`;
  const timeStr = new Date().toTimeString().slice(0, 8);
  div.innerHTML = `<span class="sender">[${timeStr}] ${msg.sender}:</span><span>${msg.text}</span>${
    msg.jp ? `<span class="jp">${msg.jp}</span>` : ''
  }`;
  radioLogEl.appendChild(div);
  while (radioLogEl.children.length > 40) {
    radioLogEl.removeChild(radioLogEl.firstChild);
  }
  radioLogEl.scrollTop = radioLogEl.scrollHeight;
}

// トースト通知
function showToast(text, level = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${level}`;
  el.textContent = text;
  toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.3s';
    setTimeout(() => el.remove(), 320);
  }, 3400);
}

// インスタンス初期化
const radio = new ATCRadio(appendRadioLog);
const scene = new AirportScene(viewport);
const sim = new ATCSimulation(radio, scene, {
  onToast: showToast,
  onGameOver: (score, handled) => {
    resScore.textContent = score;
    resHandled.textContent = handled;
    gameoverOverlay.classList.remove('hidden');
  },
});

// 3D画面の飛行機本体クリックで選択
scene.onAircraftClick = (id) => selectAircraft(id);

// 航空会社ロゴバッジHTML生成
function renderAirlineBadge(code) {
  const label = code === 'SKY' ? 'SKY★' : code === 'JAL' ? '●JAL' : code;
  return `<span class="airline-logo ${code}">${label}</span>`;
}

// 機体選択
function selectAircraft(id) {
  sim.selectedId = id;
  renderCommandPanel();
  renderFlightStrips();
}

// 機体の役割カテゴリ判定（ゲート待機 / 離陸待ち / 着陸進入 / ゲート誘導待ち / 移動中）
function getAircraftRole(ac) {
  if (ac.emergency) return 'EMG';
  if (ac.state === 'AT_GATE') return 'GATE';
  if (ac.state === 'TAXI_HOLD' || ac.state === 'LINEUP_WAIT') return 'HOLD';
  if (ac.state === 'VACATED_WAIT') return 'SPOT';
  if (ac.type === 'ARR' && (ac.state === 'APPROACH' || ac.state === 'FINAL' || ac.state === 'FLARE' || ac.state === 'GO_AROUND')) {
    return 'LAND';
  }
  return 'TAXI';
}

function needsPlayerAction(ac) {
  if (ac.state === 'AT_GATE' || ac.state === 'TAXI_HOLD' || ac.state === 'LINEUP_WAIT' || ac.state === 'VACATED_WAIT') {
    return true;
  }
  if (ac.type === 'ARR' && (ac.state === 'APPROACH' || ac.state === 'FINAL') && !ac.clearedToLand) {
    return true;
  }
  return false;
}

// 状態ラベル変換（日本語ベースで一目でわかるように）
function getStateLabel(ac) {
  switch (ac.state) {
    case 'APPROACH':
      return ac.clearedToLand ? `着陸許可済 ${ac.runwayName}` : `着陸進入 ${ac.runwayName}`;
    case 'FINAL':
      return ac.clearedToLand ? `ファイナル ${ac.runwayName}` : `着陸許可待ち!`;
    case 'FLARE':
      return '接地直前';
    case 'ROLLOUT':
      return '減速中';
    case 'TAXI_EXIT':
      return '滑走路離脱中';
    case 'VACATED_WAIT':
      return ac.mission === 'CARGO'
        ? '貨物エリア誘導待ち!'
        : ac.mission === 'MAINT'
        ? '整備格納庫誘導待ち!'
        : 'ゲート誘導待ち!';
    case 'TAXI_TO_GATE':
      return `スポット移動 → ${ac.gateId || ''}`;
    case 'PARKED_DONE':
      return `折り返し準備中 (${ac.gateId})`;
    case 'GO_AROUND':
      return 'ゴーアラウンド';
    case 'AT_GATE':
      return `ゲート待機 (G${ac.gateId ? ac.gateId.replace('G', '') : ''})`;
    case 'PUSHBACK':
      return 'プッシュバック中';
    case 'TAXI_OUT':
      return `誘導路走行 → ${ac.runwayName}`;
    case 'TAXI_HOLD':
      return `離陸待ち (${ac.runwayName})`;
    case 'LINING_UP':
      return `滑走路進入中`;
    case 'LINEUP_WAIT':
      return `滑走路待機 (${ac.runwayName})`;
    case 'TAKEOFF_ROLL':
      return '離陸滑走中';
    case 'ABORT_ROLL':
      return '離陸中止';
    case 'CLIMB':
      return '上昇・離陸完了';
    default:
      return ac.state;
  }
}

// 管制コマンドパネル描画（状態が変わった時のみDOM再構築してクリック抜けを防止）
let currentCommands = [];
let lastCmdSignature = '';
function renderCommandPanel(force = false) {
  const ac = sim.aircraft.find((a) => a.id === sim.selectedId);
  const freeGate =
    ac && ac.state === 'VACATED_WAIT'
      ? sim.findFreeGate(ac.mission === 'CARGO' ? 'CARGO' : ac.airline.terminal, ac.mission || 'PAX')
      : null;
  const sig = ac
    ? `${ac.id}|${ac.state}|${ac.runwayId}|${ac.clearedToLand}|${ac.slowed}|${ac.clearedTakeoff}|${ac.emergency}|${sim.flowDir}|${freeGate ? freeGate.id : ''}`
    : 'NONE';
  if (!force && sig === lastCmdSignature) return;
  lastCmdSignature = sig;

  cmdButtons.innerHTML = '';
  currentCommands = [];

  if (!ac) {
    cmdTarget.textContent = '機体を選択してください';
    cmdInfo.textContent = '3D画面の機体タグ、または下のフライトストリップをクリックして管制指示を出します。';
    return;
  }

  cmdTarget.textContent = `${ac.callsign} [${ac.classSpec.code}] ${ac.model}`;
  const typeText = ac.type === 'ARR' ? '着陸機 (ARRIVAL)' : '出発機 (DEPARTURE)';
  const emgText = ac.emergency ? ' • 🚨 MAYDAY 緊急優先' : '';
  cmdInfo.textContent = `${typeText} / 状態: ${getStateLabel(ac)}${emgText}`;

  const addCmd = (label, cls, disabled, fn) => {
    const keyNum = currentCommands.length + 1;
    const btn = document.createElement('button');
    btn.className = `cmd-btn ${cls}`;
    btn.disabled = disabled;
    btn.innerHTML = `<span>${label}</span><span class="kbd">${keyNum}</span>`;
    btn.addEventListener('click', () => {
      fn();
      renderCommandPanel(true);
      renderFlightStrips();
    });
    cmdButtons.appendChild(btn);
    currentCommands.push({ disabled, fn });
  };

  if (ac.type === 'ARR') {
    if (ac.state === 'VACATED_WAIT') {
      const gLabel = freeGate ? `${freeGate.label}` : '空き待ち';
      addCmd(`TAXI TO GATE（${gLabel}へ誘導）`, 'good', !freeGate, () => sim.commandTaxiToGate(ac.id));
    } else {
      const canInteract = ac.state === 'APPROACH' || ac.state === 'FINAL';
      const otherRwId = ac.runwayId === 'A' ? 'C' : 'A';
      const otherRwName = sim.getRunwayName(otherRwId);
      addCmd(`CLEARED TO LAND ${ac.runwayName}（着陸許可）`, 'good', !canInteract || ac.clearedToLand, () =>
        sim.commandClearLand(ac.id)
      );
      addCmd(`SIDESTEP → ${otherRwName}（滑走路変更）`, 'warn', !canInteract, () =>
        sim.commandSidestepRunway(ac.id, otherRwId)
      );
      addCmd('REDUCE SPEED（減速調整）', '', !canInteract || ac.slowed, () =>
        sim.commandReduceSpeed(ac.id)
      );
      addCmd('GO AROUND（着陸復行）', 'danger', !canInteract && ac.state !== 'FLARE', () =>
        sim.commandGoAround(ac.id, false)
      );
    }
  } else {
    if (ac.state === 'AT_GATE') {
      const rwyC = sim.getRunwayName('C');
      const rwyA = sim.getRunwayName('A');
      addCmd(`PUSHBACK → RWY 05 (D滑走路・海上離陸)`, 'good', false, () =>
        sim.commandPushbackAndTaxi(ac.id, 'D')
      );
      addCmd(`PUSHBACK → RWY 22 (B滑走路・北側離陸)`, '', false, () =>
        sim.commandPushbackAndTaxi(ac.id, 'B')
      );
      addCmd(`PUSHBACK → RWY ${rwyC} (C滑走路)`, '', false, () =>
        sim.commandPushbackAndTaxi(ac.id, 'C')
      );
      addCmd(`PUSHBACK → RWY ${rwyA} (A滑走路)`, '', false, () =>
        sim.commandPushbackAndTaxi(ac.id, 'A')
      );
    } else {
      const otherRwId = ac.runwayId === 'A' ? 'C' : 'A';
      const otherRwName = sim.getRunwayName(otherRwId);
      addCmd(`LINE UP & WAIT ${ac.runwayName}（進入待機）`, 'warn', ac.state !== 'TAXI_HOLD', () =>
        sim.commandLineUpWait(ac.id)
      );
      addCmd(
        `CLEARED FOR TAKEOFF ${ac.runwayName}（離陸許可）`,
        'good',
        ac.state !== 'TAXI_HOLD' && ac.state !== 'LINEUP_WAIT' && ac.state !== 'LINING_UP',
        () => sim.commandClearTakeoff(ac.id)
      );
      addCmd(
        `REROUTE → ${otherRwName}（滑走路変更）`,
        '',
        ac.state !== 'TAXI_OUT' && ac.state !== 'TAXI_HOLD',
        () => sim.commandSwitchDepartureRunway(ac.id, otherRwId)
      );
      addCmd(
        'CANCEL TAKEOFF（離陸中止）',
        'danger',
        ac.state !== 'TAKEOFF_ROLL' && ac.state !== 'LINEUP_WAIT' && ac.state !== 'LINING_UP',
        () => sim.commandCancelTakeoff(ac.id)
      );
    }
  }
}

// フライトストリップ一覧描画（既存DOMを再利用＋ワンクリック指示ボタン対応）
const stripElements = new Map();
flightStripsEl.addEventListener('click', (e) => {
  const quickBtn = e.target.closest('.quick-btn');
  if (quickBtn) {
    e.stopPropagation();
    const id = Number(quickBtn.dataset.id);
    const action = quickBtn.dataset.action;
    const rw = quickBtn.dataset.rw;
    if (action === 'pushback') sim.commandPushbackAndTaxi(id, rw || 'C');
    else if (action === 'takeoff') sim.commandClearTakeoff(id);
    else if (action === 'land') sim.commandClearLand(id);
    else if (action === 'gate') sim.commandTaxiToGate(id);
    selectAircraft(id);
    renderCommandPanel(true);
    renderFlightStrips();
    return;
  }
  const strip = e.target.closest('.strip');
  if (!strip) return;
  const id = Number(strip.dataset.id);
  if (id) selectAircraft(id);
});

function renderFlightStrips() {
  stripCountEl.textContent = String(sim.aircraft.length);

  // 緊急機 → 指示待ち（着陸→離陸→ゲート誘導→ゲート待機） → 移動中 の順でソート
  const sorted = [...sim.aircraft].sort((a, b) => {
    if (a.emergency !== b.emergency) return a.emergency ? -1 : 1;
    const actA = needsPlayerAction(a) ? 0 : 1;
    const actB = needsPlayerAction(b) ? 0 : 1;
    if (actA !== actB) return actA - actB;
    return a.id - b.id;
  });

  const activeIds = new Set();
  sorted.forEach((ac, idx) => {
    activeIds.add(ac.id);
    let div = stripElements.get(ac.id);
    if (!div) {
      div = document.createElement('div');
      div.dataset.id = String(ac.id);
      div.innerHTML = `
        <div class="strip-row">
          <span class="strip-callsign"></span>
          <span class="strip-status"></span>
        </div>
        <div class="strip-row strip-meta">
          <span class="strip-model"></span>
          <span class="strip-alt"></span>
        </div>
        <div class="strip-quick"></div>
      `;
      stripElements.set(ac.id, div);
      flightStripsEl.appendChild(div);
    }

    const role = getAircraftRole(ac);
    div.className = `strip role-${role}${ac.id === sim.selectedId ? ' selected' : ''}`;

    let statusCls = '';
    if (
      ac.clearedToLand ||
      ac.state === 'TAKEOFF_ROLL' ||
      ac.state === 'CLIMB' ||
      ac.state === 'PARKED_DONE'
    ) {
      statusCls = 'cleared';
    } else if (needsPlayerAction(ac)) {
      statusCls = 'warn';
    }

    div.querySelector('.strip-callsign').innerHTML = `${ac.emergency ? '🚨 ' : ''}${renderAirlineBadge(
      ac.airline.code
    )} <span>${ac.callsign}</span>`;
    const stEl = div.querySelector('.strip-status');
    stEl.className = `strip-status ${statusCls}`;
    stEl.textContent = getStateLabel(ac);
    div.querySelector('.strip-model').textContent = `${ac.model} (${ac.classSpec.label})`;
    const eta = sim.getArrivalEtaSeconds(ac);
    div.querySelector('.strip-alt').textContent =
      eta !== null ? `ETA ${eta}s • ${ac.altitudeFt}ft` : ac.altitudeFt > 0 ? `${ac.altitudeFt}ft` : 'GND';

    // ワンクリック・クイックアクションボタン（変化時のみ更新）
    const quickWrap = div.querySelector('.strip-quick');
    let quickKey = 'NONE';
    let quickHtml = '';
    if (ac.state === 'AT_GATE') {
      const recRw = 'D';
      const recName = sim.getRunwayName(recRw);
      quickKey = `PB_${recRw}_${recName}`;
      quickHtml = `<button class="quick-btn gate" data-id="${ac.id}" data-action="pushback" data-rw="${recRw}">プッシュバック → ${recName} (海上)</button>`;
    } else if (ac.state === 'TAXI_HOLD' || ac.state === 'LINEUP_WAIT') {
      quickKey = `TO_${ac.runwayName}`;
      quickHtml = `<button class="quick-btn hold" data-id="${ac.id}" data-action="takeoff">離陸許可 (${ac.runwayName})</button>`;
    } else if ((ac.state === 'APPROACH' || ac.state === 'FINAL') && !ac.clearedToLand) {
      quickKey = `LD_${ac.runwayName}`;
      quickHtml = `<button class="quick-btn land" data-id="${ac.id}" data-action="land">着陸許可 (${ac.runwayName})</button>`;
    } else if (ac.state === 'VACATED_WAIT') {
      const mLabel =
        ac.mission === 'CARGO' ? 'CARGOへ誘導' : ac.mission === 'MAINT' ? '整備格納庫へ誘導' : '空きゲートへ誘導';
      quickKey = `GT_${ac.mission || 'PAX'}`;
      quickHtml = `<button class="quick-btn spot" data-id="${ac.id}" data-action="gate">${mLabel}</button>`;
    }
    if (quickWrap.dataset.qkey !== quickKey) {
      quickWrap.dataset.qkey = quickKey;
      quickWrap.innerHTML = quickHtml;
      quickWrap.style.display = quickHtml ? 'flex' : 'none';
    }

    if (flightStripsEl.children[idx] !== div) {
      flightStripsEl.insertBefore(div, flightStripsEl.children[idx] || null);
    }
  });

  for (const [id, el] of stripElements.entries()) {
    if (!activeIds.has(id)) {
      el.remove();
      stripElements.delete(id);
    }
  }
}

// 3D空間上の機体タグ同期
const tagElements = new Map();
function syncAircraftTags() {
  const activeIds = new Set();

  sim.aircraft.forEach((ac) => {
    activeIds.add(ac.id);
    let el = tagElements.get(ac.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'ac-tag';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        selectAircraft(ac.id);
      });
      tagLayer.appendChild(el);
      tagElements.set(ac.id, el);
    }

    const pos = new THREE.Vector3(ac.x, ac.y + 4.8, ac.z);
    const proj = scene.projectToScreen(pos);

    if (!proj.visible) {
      el.style.display = 'none';
      return;
    }

    el.style.display = 'block';
    el.style.left = `${proj.x}px`;
    el.style.top = `${proj.y}px`;

    const role = getAircraftRole(ac);
    const actCls = needsPlayerAction(ac) ? ' needs-action' : '';
    el.className = `ac-tag role-${role}${actCls}${ac.id === sim.selectedId ? ' selected' : ''}${
      ac.emergency ? ' emergency' : ''
    }`;
    el.innerHTML = `
      <div class="tag-top">
        ${renderAirlineBadge(ac.airline.code)}
        <span class="tag-type ${role}">${role}</span>
        <span>${ac.callsign}</span>
        <span>(${ac.classSpec.code})</span>
      </div>
      <div class="tag-sub">${getStateLabel(ac)} ${ac.altitudeFt > 0 ? `• ${ac.altitudeFt}ft` : ''}</div>
    `;
  });

  for (const [id, el] of tagElements.entries()) {
    if (!activeIds.has(id)) {
      el.remove();
      tagElements.delete(id);
    }
  }
}

// 上部 HUD 更新
function updateHUD() {
  hudRunway.textContent = `${sim.getRunwayName('A')} / ${sim.getRunwayName('C')}`;
  if (btnRwyChange) {
    btnRwyChange.textContent = sim.runwayChangePending ? '⏳ 切替予約中...' : 'RWY CHANGE';
    btnRwyChange.classList.toggle('btn-auto-on', sim.runwayChangePending);
  }
  const wH = String(Math.round(sim.windHeading)).padStart(3, '0');
  const wS = Math.round(sim.windSpeed);
  hudWind.textContent = `${wH}° / ${wS}kt`;

  const tw = sim.getTailwindKnots();
  if (tw > 10) {
    hudTailwind.textContent = `TAILWIND +${Math.round(tw)}kt!`;
    hudTailwind.className = 'tailwind-pill warn';
  } else if (tw > 3) {
    hudTailwind.textContent = `TAIL +${Math.round(tw)}kt`;
    hudTailwind.className = 'tailwind-pill';
  } else {
    hudTailwind.textContent = `HEADWIND ${Math.round(-tw)}kt`;
    hudTailwind.className = 'tailwind-pill';
  }

  // 後方乱気流ゲージ（A/C滑走路のうち強い方を表示）
  const wakeA = sim.wake.A;
  const wakeC = sim.wake.C;
  const topWake = wakeA.remaining >= wakeC.remaining ? { rw: sim.getRunwayName('A'), w: wakeA } : { rw: sim.getRunwayName('C'), w: wakeC };
  if (topWake.w.remaining > 0 && topWake.w.maxDuration > 0) {
    const pct = Math.min(100, (topWake.w.remaining / topWake.w.maxDuration) * 100);
    wakeBar.style.width = `${pct}%`;
    hudWakeText.textContent = `${topWake.rw}: ${topWake.w.classKey} (${Math.ceil(topWake.w.remaining)}s)`;
  } else {
    wakeBar.style.width = '0%';
    hudWakeText.textContent = 'CLEAR';
  }

  hudHandled.textContent = String(sim.handledCount);
  hudScore.textContent = String(sim.score);
  hudSafety.textContent = `${sim.safety}%`;
  hudSafety.className = `value ${sim.safety >= 70 ? 'good' : sim.safety >= 35 ? 'warn' : 'danger'}`;

  subcamLeftLabel.textContent = `CAM 1 • RWY ${sim.getRunwayName('A')} / T1`;
  subcamRightLabel.textContent = `CAM 2 • RWY ${sim.getRunwayName('C')} / T2`;

  // FIDS（出発・到着案内ボード）が開いている時だけ描画更新
  if (!fidsPanel.classList.contains('hidden')) {
    const jst = `JST ${new Date().toTimeString().slice(0, 5)}`;
    fidsTimeDep.textContent = jst;
    fidsTimeArr.textContent = jst;

    const deps = sim.aircraft.filter((a) => a.type === 'DEP');
    const arrs = sim.aircraft.filter((a) => a.type === 'ARR');

    const renderRows = (list) =>
      list
        .map((a) => {
          const term = a.airline.terminal || 'T1';
          const g = a.gateId ? a.gateId.replace('G', '') : '--';
          return `<tr>
            <td>${renderAirlineBadge(a.airline.code)} <strong>${a.callsign}</strong></td>
            <td>${a.iataFlight || a.callsign}</td>
            <td class="sched">${a.schedTime || '--:--'}</td>
            <td>${a.dest ? `${a.dest.en} <small style="color:#94a3b8">${a.dest.jp}</small>` : 'Tokyo'}</td>
            <td class="term-${term}">${term}</td>
            <td>${g}</td>
            <td><span class="fids-status-pill">${getStateLabel(a)}</span></td>
          </tr>`;
        })
        .join('');

    // FIDS ARRIVALS に事前到着予定便（先読みスケジュール）を追加表示
    const upcomingRows = (sim.upcomingArrivals || [])
      .map((u) => {
        const term = u.airline.terminal || 'T1';
        const rwyName = sim.getRunwayName(u.runwayId);
        const sec = Math.ceil(u.etaStartSec);
        return `<tr style="opacity:0.86">
          <td>${renderAirlineBadge(u.airline.code)} <strong>${u.callsign}</strong></td>
          <td>${u.iataFlight || u.callsign}</td>
          <td class="sched">${u.schedTime || '--:--'}</td>
          <td>${u.dest ? `${u.dest.en} <small style="color:#94a3b8">${u.dest.jp}</small>` : 'Tokyo'}</td>
          <td class="term-${term}">${term}</td>
          <td>--</td>
          <td><span class="fids-status-pill upcoming">予定 ${rwyName} (${sec}s後進入)</span></td>
        </tr>`;
      })
      .join('');

    fidsDepBody.innerHTML =
      renderRows(deps) || '<tr><td colspan="7" style="color:#64748b;text-align:center;">NO ACTIVE FLIGHTS</td></tr>';
    fidsArrBody.innerHTML =
      renderRows(arrs) + upcomingRows ||
      '<tr><td colspan="7" style="color:#64748b;text-align:center;">NO ACTIVE FLIGHTS</td></tr>';
  }

  // 統計ダッシュボードが開いている時だけ更新
  if (statsOverlay && !statsOverlay.classList.contains('hidden')) {
    renderStatsDashboard();
  }
}

function renderStatsDashboard() {
  statTotalArr.textContent = String(sim.stats.totalArr);
  statTotalDep.textContent = String(sim.stats.totalDep);
  statActive.textContent = String(sim.aircraft.length);

  // 現在空港にいる機体も含めた各エアライン別の合計を算出
  const rows = AIRLINES.map((al) => {
    const rec = sim.stats.byAirline[al.code] || { arr: 0, dep: 0 };
    const activeCnt = sim.aircraft.filter((a) => a.airline.code === al.code).length;
    return {
      al,
      arr: rec.arr,
      dep: rec.dep,
      activeCnt,
      total: rec.arr + rec.dep + activeCnt,
    };
  }).sort((a, b) => b.total - a.total);

  const maxTotal = Math.max(1, ...rows.map((r) => r.total));
  statsAirlineGrid.innerHTML = rows
    .map((r) => {
      const pct = Math.round((r.total / maxTotal) * 100);
      return `<div class="stat-row">
        ${renderAirlineBadge(r.al.code)}
        <span style="min-width:44px;color:#94a3b8;font-size:10px;">${r.al.terminal}</span>
        <div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${pct}%"></div></div>
        <span class="stat-nums">着:${r.arr} 離:${r.dep} (現:${r.activeCnt})</span>
      </div>`;
    })
    .join('');
}

// ===== UI イベントバインド =====
document.getElementById('btn-start').addEventListener('click', () => {
  startOverlay.classList.add('hidden');
  sim.start();
  renderFlightStrips();
  renderCommandPanel();
});

document.getElementById('btn-restart').addEventListener('click', () => {
  gameoverOverlay.classList.add('hidden');
  sim.start();
  renderFlightStrips();
  renderCommandPanel();
});

document.getElementById('btn-rwy-change').addEventListener('click', () => {
  if (!sim.running) return;
  sim.commandRunwayChange();
  renderFlightStrips();
  renderCommandPanel();
});

let muted = false;
const btnMute = document.getElementById('btn-mute');
btnMute.addEventListener('click', () => {
  muted = !muted;
  radio.setMuted(muted);
  btnMute.textContent = muted ? '🔇 ミュート' : '🔊 無線ON';
});

const btnPause = document.getElementById('btn-pause');
btnPause.addEventListener('click', () => {
  if (!sim.running) return;
  sim.paused = !sim.paused;
  btnPause.textContent = sim.paused ? '▶' : '⏸';
});

document.getElementById('chk-jp').addEventListener('change', (e) => {
  document.body.classList.toggle('hide-jp', !e.target.checked);
});

// カメラ切替
document.querySelectorAll('#cam-switcher button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#cam-switcher button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    scene.setCameraMode(btn.dataset.cam);
  });
});

// マルチビュー（1画面 / 3画面）切替
document.querySelectorAll('#layout-switcher button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#layout-switcher button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const isMulti = btn.dataset.layout === 'MULTI';
    scene.setViewLayout(btn.dataset.layout);
    multiviewOverlay.classList.toggle('hidden', !isMulti);
    document.body.classList.toggle('multi-view', isMulti);
  });
});

// 統計ダッシュボード開閉 & 交通量切替
document.getElementById('btn-stats').addEventListener('click', () => {
  statsOverlay.classList.toggle('hidden');
  if (!statsOverlay.classList.contains('hidden')) renderStatsDashboard();
});
document.getElementById('btn-stats-close').addEventListener('click', () => {
  statsOverlay.classList.add('hidden');
});
document.querySelectorAll('#traffic-switcher button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#traffic-switcher button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    sim.trafficLevel = btn.dataset.traffic || 'NORMAL';
    showToast(`交通量を「${btn.textContent}」に変更しました`, 'info');
  });
});

// 無料 GLTFLoader (.glb) 3Dモデル読み込みモーダル制御
const modelOverlay = document.getElementById('model-overlay');
const glbStatus = document.getElementById('glb-status');
const inpGlbFile = document.getElementById('inp-glb-file');
let lastGlbObjectUrl = null;
let currentGlbYaw = 0;

document.getElementById('btn-model').addEventListener('click', () => {
  modelOverlay.classList.toggle('hidden');
});
document.getElementById('btn-model-close').addEventListener('click', () => {
  modelOverlay.classList.add('hidden');
});
document.getElementById('btn-model-reset').addEventListener('click', () => {
  scene.clearCustomAircraftGLB();
  lastGlbObjectUrl = null;
  glbStatus.textContent = '現在：内蔵の流線型プロシージャルモデルを使用中';
  showToast('内蔵の旅客機モデルへ戻しました', 'info');
});
inpGlbFile.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  if (lastGlbObjectUrl) URL.revokeObjectURL(lastGlbObjectUrl);
  lastGlbObjectUrl = URL.createObjectURL(file);
  glbStatus.textContent = `読み込み中: ${file.name} ...`;
  try {
    await scene.loadCustomAircraftGLB(lastGlbObjectUrl, currentGlbYaw);
    glbStatus.textContent = `適用中: ${file.name}（向き補正 ${currentGlbYaw}°）`;
    showToast(`3Dモデル「${file.name}」を全機体へ適用しました！`, 'success');
  } catch (err) {
    glbStatus.textContent = `読み込みエラー: ${err.message || err}`;
    showToast('3Dモデルの読み込みに失敗しました（.glb形式を推奨）', 'danger');
  }
});
document.querySelectorAll('#glb-yaw-switcher button').forEach((btn) => {
  btn.addEventListener('click', async () => {
    document.querySelectorAll('#glb-yaw-switcher button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentGlbYaw = Number(btn.dataset.yaw) || 0;
    if (lastGlbObjectUrl) {
      await scene.loadCustomAircraftGLB(lastGlbObjectUrl, currentGlbYaw);
      glbStatus.textContent = `適用中（向き補正 ${currentGlbYaw}°）`;
    }
  });
});

// 羽田 FIDS 案内ボード表示切替（高さを自動同期して無線ログ・サイドパネルとの重なりを完全防止）
const syncFidsHeight = () => {
  const h = fidsPanel.classList.contains('hidden') ? 0 : fidsPanel.offsetHeight + 10;
  document.documentElement.style.setProperty('--fids-h', `${h}px`);
};

document.getElementById('btn-fids').addEventListener('click', () => {
  fidsPanel.classList.toggle('hidden');
  updateHUD();
  requestAnimationFrame(syncFidsHeight);
});

// 自動管制モード (AUTO ATC) ON/OFF
const btnAuto = document.getElementById('btn-auto');
btnAuto.addEventListener('click', () => {
  sim.autoAtc = !sim.autoAtc;
  btnAuto.textContent = sim.autoAtc ? '🤖 AUTO: ON' : '🤖 AUTO: OFF';
  btnAuto.classList.toggle('btn-auto-on', sim.autoAtc);
  showToast(
    sim.autoAtc
      ? '🤖 自動管制モード ON（AIが離発着・ゲート運用を自動でさばきます）'
      : '🎮 手動管制モードへ戻しました',
    sim.autoAtc ? 'success' : 'info'
  );
});

// 時間帯切替
document.querySelectorAll('#time-switcher button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#time-switcher button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    scene.setTimeMode(btn.dataset.time);
  });
});

// ゲーム進行速度切替 (0.5x / 1.0x)
document.querySelectorAll('#speed-switcher button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#speed-switcher button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    sim.simSpeed = Number(btn.dataset.speed) || 1.0;
  });
});

// キーボードショートカット (1, 2, 3 / Tabで次の要指示機体を選択)
window.addEventListener('keydown', (e) => {
  if (!sim.running || sim.paused) return;
  if (e.key === 'Tab') {
    e.preventDefault();
    const candidates = sim.aircraft.filter((a) => needsPlayerAction(a));
    if (candidates.length > 0) {
      const curIdx = candidates.findIndex((a) => a.id === sim.selectedId);
      const next = candidates[(curIdx + 1) % candidates.length];
      selectAircraft(next.id);
    }
    return;
  }
  const idx = Number(e.key) - 1;
  if (idx >= 0 && idx < currentCommands.length && !currentCommands[idx].disabled) {
    currentCommands[idx].fn();
    renderCommandPanel(true);
    renderFlightStrips();
  }
});

// ヘッダー高さの変化を監視してサイドパネル・トースト位置を自動調整
const topBarEl = document.getElementById('top-bar');
const syncTopBarHeight = () => {
  document.documentElement.style.setProperty('--topbar-h', `${topBarEl.offsetHeight}px`);
};
if ('ResizeObserver' in window) {
  new ResizeObserver(syncTopBarHeight).observe(topBarEl);
  new ResizeObserver(syncFidsHeight).observe(fidsPanel);
}
window.addEventListener('resize', () => {
  syncTopBarHeight();
  syncFidsHeight();
});
syncTopBarHeight();
syncFidsHeight();

// 2D アプローチレーダー・フライトマップ描画（着陸ETA＆全機位置をリアルタイム表示）
const RADAR_WORLD_RANGE = 520; // ±520 units (約10.4km四方を表示)
let radarHitPoints = [];

function renderRadarMap(nowMs) {
  if (!radarCtx || radarPanel.classList.contains('collapsed')) return;
  const w = radarCanvas.width;
  const h = radarCanvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const scale = Math.min(w, h) / (RADAR_WORLD_RANGE * 2);

  const toMap = (wx, wz) => ({
    x: cx + wx * scale,
    y: cy + wz * scale,
  });

  // 背景
  radarCtx.fillStyle = '#040c16';
  radarCtx.fillRect(0, 0, w, h);

  // 距離レンジリング (2NM / 4NM / 6NM)
  radarCtx.strokeStyle = 'rgba(34, 197, 94, 0.2)';
  radarCtx.lineWidth = 1;
  [140, 280, 420].forEach((rWorld, idx) => {
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, rWorld * scale, 0, Math.PI * 2);
    radarCtx.stroke();
    radarCtx.fillStyle = 'rgba(74, 222, 128, 0.45)';
    radarCtx.font = '8px monospace';
    radarCtx.fillText(`${(idx + 1) * 2}NM`, cx + 3, cy - rWorld * scale + 9);
  });

  // 回転レーダースイープ線
  const sweepAngle = ((nowMs / 1000) * 1.1) % (Math.PI * 2);
  radarCtx.strokeStyle = 'rgba(74, 222, 128, 0.35)';
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy);
  radarCtx.lineTo(cx + Math.cos(sweepAngle) * w, cy + Math.sin(sweepAngle) * h);
  radarCtx.stroke();

  // ILS アプローチ進入ライン（破線）
  const dir = sim.getFlowSign(); // NORTH(-1): +Zから進入, SOUTH(+1): -Zから進入
  const appStartZ = -dir * 480;
  const appEndZ = -dir * 150;
  radarCtx.save();
  radarCtx.setLineDash([3, 3]);
  radarCtx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  [-95, 95].forEach((rx) => {
    const p1 = toMap(rx, appStartZ);
    const p2 = toMap(rx, appEndZ);
    radarCtx.beginPath();
    radarCtx.moveTo(p1.x, p1.y);
    radarCtx.lineTo(p2.x, p2.y);
    radarCtx.stroke();
  });
  radarCtx.restore();

  // 滑走路シルエット (A: 34L/16R, C: 34R/16L, B: 04/22, D: 05/23)
  radarCtx.strokeStyle = '#94a3b8';
  radarCtx.lineWidth = 3;
  [
    [-95, -150, -95, 150],   // A
    [95, -150, 95, 150],     // C
    [-162, -172, 42, -242],  // B (04/22 完全分離配置)
    [45, 258, 245, 192],     // D (05/23)
  ].forEach(([x1, z1, x2, z2]) => {
    const p1 = toMap(x1, z1);
    const p2 = toMap(x2, z2);
    radarCtx.beginPath();
    radarCtx.moveTo(p1.x, p1.y);
    radarCtx.lineTo(p2.x, p2.y);
    radarCtx.stroke();
  });

  // 滑走路ラベル
  radarCtx.fillStyle = '#cbd5e1';
  radarCtx.font = 'bold 9px monospace';
  const rwyA = sim.getRunwayName('A');
  const rwyC = sim.getRunwayName('C');
  const pA = toMap(-95, -dir * 175);
  const pC = toMap(95, -dir * 175);
  const pD = toMap(45, 275);
  radarCtx.fillText(rwyA, pA.x - 10, pA.y + 3);
  radarCtx.fillText(rwyC, pC.x - 10, pC.y + 3);
  radarCtx.fillText('05', pD.x - 6, pD.y + 3);

  // 機体プロット（クリック選択用に座標を記録）
  radarHitPoints = [];
  sim.aircraft.forEach((ac) => {
    const pt = toMap(ac.x, ac.z);
    radarHitPoints.push({ id: ac.id, x: pt.x, y: pt.y });

    const isSelected = ac.id === sim.selectedId;
    const color = ac.emergency
      ? '#ef4444'
      : ac.type === 'ARR'
      ? '#38bdf8'
      : ac.state === 'TAXI_HOLD' || ac.state === 'LINEUP_WAIT'
      ? '#fb923c'
      : ac.state === 'AT_GATE'
      ? '#c084fc'
      : '#facc15';

    // 選択枠
    if (isSelected) {
      radarCtx.strokeStyle = '#ffffff';
      radarCtx.lineWidth = 1.5;
      radarCtx.strokeRect(pt.x - 6, pt.y - 6, 12, 12);
    }

    // 機体ドット
    radarCtx.fillStyle = color;
    radarCtx.beginPath();
    radarCtx.arc(pt.x, pt.y, ac.type === 'ARR' ? 3.5 : 2.8, 0, Math.PI * 2);
    radarCtx.fill();

    // コールサイン＆着陸ETA
    const eta = sim.getArrivalEtaSeconds(ac);
    radarCtx.fillStyle = color;
    radarCtx.font = 'bold 8.5px monospace';
    const label = eta !== null ? `${ac.callsign} ${eta}s` : ac.callsign;
    radarCtx.fillText(label, pt.x + 5, pt.y + 3);
  });
}

// レーダーマップ上の機体クリックで選択
if (radarCanvas) {
  radarCanvas.addEventListener('click', (e) => {
    const rect = radarCanvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * radarCanvas.width;
    const my = ((e.clientY - rect.top) / rect.height) * radarCanvas.height;
    let best = null;
    let bestDist = 18;
    radarHitPoints.forEach((p) => {
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    });
    if (best) selectAircraft(best.id);
  });
}

const btnRadarToggle = document.getElementById('btn-radar-toggle');
if (btnRadarToggle) {
  btnRadarToggle.addEventListener('click', () => {
    const collapsed = radarPanel.classList.toggle('collapsed');
    btnRadarToggle.textContent = collapsed ? '+' : '−';
  });
}

const btnRadarSize = document.getElementById('btn-radar-size');
if (btnRadarSize) {
  btnRadarSize.addEventListener('click', () => {
    const expanded = radarPanel.classList.toggle('expanded');
    radarCanvas.width = expanded ? 420 : 300;
    radarCanvas.height = expanded ? 420 : 300;
    btnRadarSize.textContent = expanded ? '⤡' : '⤢';
  });
}

// ===== メインアニメーションループ =====
let lastTime = performance.now();
let uiSyncAccum = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  sim.update(dt);
  scene.update(dt, sim.aircraft, sim.selectedId, sim.wake);
  syncAircraftTags();
  renderRadarMap(now);

  uiSyncAccum += dt;
  if (uiSyncAccum >= 0.2) {
    uiSyncAccum = 0;
    updateHUD();
    renderFlightStrips();
    renderCommandPanel();
  }
}

requestAnimationFrame(animate);
