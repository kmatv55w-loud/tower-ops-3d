import {
  AIRLINES,
  AIRCRAFT_CLASSES,
  DESTINATIONS,
  DESTINATIONS_INTL,
  RUNWAYS,
  GATES,
  TRAFFIC_LEVELS,
  pickWeightedAirline,
  isWakeDangerous,
} from './config.js?v=24';
import { speakNumber, speakRunway, speakWind } from './audio.js?v=24';

let nextId = 1;

function randomChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function lerpAngle(a, b, t) {
  const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

export class ATCSimulation {
  constructor(radio, scene, callbacks) {
    this.radio = radio;
    this.scene = scene;
    this.cb = callbacks || {};
    this.reset();
  }

  reset() {
    if (this.aircraft) {
      this.aircraft.forEach((ac) => this.scene.removeAircraftMesh(ac.id));
    }
    this.aircraft = [];
    this.selectedId = null;

    this.running = false;
    this.paused = false;
    this.gameOver = false;
    this.simTime = 0;

    this.score = 0;
    this.handledCount = 0;
    this.safety = 100;

    // 運用方向: NORTH (34L & 34R) | SOUTH (16R & 16L)
    this.flowDir = 'NORTH';
    this.runwayChangePending = false;
    this.scene.setFlowDirection('NORTH');

    // 風情報（北風340度前後でスタート）
    this.windHeading = 335;
    this.windSpeed = 10;
    this.targetWindHeading = 335;
    this.targetWindSpeed = 10;
    this.nextWindShiftTime = 90;

    // 滑走路ごとの後方乱気流 (A / B / C / D)
    this.wake = {
      A: { remaining: 0, maxDuration: 0, classKey: null, sourceCallsign: '' },
      B: { remaining: 0, maxDuration: 0, classKey: null, sourceCallsign: '' },
      C: { remaining: 0, maxDuration: 0, classKey: null, sourceCallsign: '' },
      D: { remaining: 0, maxDuration: 0, classKey: null, sourceCallsign: '' },
    };

    // ゲート占有管理 (gateId -> aircraftId | null)
    this.gateOccupancy = {};
    GATES.forEach((g) => (this.gateOccupancy[g.id] = null));

    // ゆったりペースのスポーンタイマー & FIDS先読み到着予定便キュー & 統計
    this.simSpeed = 1.0;
    this.trafficLevel = 'NORMAL'; // LOW | NORMAL | HIGH
    this.autoAtc = false;
    this.autoAtcTimer = 0;
    this.lastArrivalRw = 'C';
    this.upcomingArrivals = [];
    this.nextEmergencyTime = 190;

    this.stats = {
      totalArr: 0,
      totalDep: 0,
      byAirline: {},
      byClass: { HEAVY: 0, MEDIUM: 0, LIGHT: 0 },
    };
    AIRLINES.forEach((a) => {
      this.stats.byAirline[a.code] = { arr: 0, dep: 0 };
    });
  }

  start() {
    this.reset();
    this.running = true;
    this.radio.initAudio();
    this.radio.startAmbientRadio();

    const rwyA = this.getRunwayName('A');
    const rwyC = this.getRunwayName('C');
    this.radio.transmit({
      role: 'SYSTEM',
      sender: 'TOKYO ATIS',
      text: `Haneda Tower information Bravo. Runways ${rwyA} and ${rwyC} in use. Wind ${String(Math.round(this.windHeading)).padStart(3, '0')} at ${Math.round(this.windSpeed)} knots.`,
      spoken: `Haneda Tower information Bravo. Runways ${speakRunway(rwyA)} and ${speakRunway(rwyC)} in use. ${speakWind(this.windHeading, this.windSpeed)} knots.`,
      jp: `羽田タワーATIS：使用滑走路 ${rwyA}(A) / ${rwyC}(C)、風向 ${Math.round(this.windHeading)}° / ${Math.round(this.windSpeed)}kt。管制を開始します。`,
    });

    // 開幕はT1(国内)・T2(国内)・T3(国際線海外エアライン)に1機ずつ＋遠方からの着陸機1機
    this.spawnDepartureAtGate('T2');
    this.spawnDepartureAtGate('T1');
    this.spawnDepartureAtGate('T3');
    this._seedUpcomingArrivals();
    this.spawnArrival(false, 'A');
  }

  // FIDSに事前表示する「到着予定便」を常に2便先読み保持する
  _createUpcomingArrivalItem(delaySec) {
    const idInfo = this._createFlightIdentity();
    // 国際線(T3)はA滑走路(34L/16R)を優先割り当てしてT3へ直接離脱できるようにする
    let rwId;
    if (idInfo.airline.terminal === 'T3') {
      rwId = 'A';
    } else {
      rwId = this.lastArrivalRw === 'A' ? 'C' : 'A';
      this.lastArrivalRw = rwId;
    }
    return {
      ...idInfo,
      runwayId: rwId,
      etaStartSec: delaySec,
    };
  }

  _seedUpcomingArrivals() {
    this.upcomingArrivals = [
      this._createUpcomingArrivalItem(26),
      this._createUpcomingArrivalItem(72),
    ];
  }

  getRunwayName(rwId) {
    const rw = RUNWAYS[rwId];
    return this.flowDir === 'NORTH' ? rw.northName : rw.southName;
  }

  getFlowSign() {
    return this.flowDir === 'NORTH' ? -1 : 1; // NORTH: +Z -> -Z (-1)
  }

  getFlowHeading() {
    return this.flowDir === 'NORTH' ? 0 : Math.PI;
  }

  getTailwindKnots() {
    const rwyDeg = this.flowDir === 'NORTH' ? 340 : 160;
    const rad = ((this.windHeading - rwyDeg) * Math.PI) / 180;
    return -Math.cos(rad) * this.windSpeed;
  }

  getRunwayOccupants(rwId, excludeId = null) {
    const rw = RUNWAYS[rwId];
    if (rw.isAngled) {
      return this.aircraft.filter(
        (ac) =>
          ac.id !== excludeId &&
          ac.runwayId === rwId &&
          (ac.state === 'LINING_UP' || ac.state === 'LINEUP_WAIT' || ac.state === 'TAKEOFF_ROLL')
      );
    }
    return this.aircraft.filter(
      (ac) =>
        ac.id !== excludeId &&
        Math.abs(ac.x - rw.x) < 11 &&
        Math.abs(ac.z) <= rw.halfLength + 8 &&
        ac.y < 14 &&
        ac.state !== 'CLIMB' &&
        ac.state !== 'GO_AROUND'
    );
  }

  // 着陸機が滑走路末端に到達するまでの残り秒数 (ETA) を算出
  getArrivalEtaSeconds(ac) {
    if (!ac || ac.type !== 'ARR' || (ac.state !== 'APPROACH' && ac.state !== 'FINAL')) return null;
    const rw = RUNWAYS[ac.runwayId];
    const dir = this.getFlowSign();
    const thresholdZ = -dir * rw.halfLength;
    const dist = Math.max(0, (ac.z - thresholdZ) * -dir);
    return Math.ceil(dist / Math.max(5, ac.speed));
  }

  findFreeGate(preferredTerminal = null, preferredKind = 'PAX') {
    const free = GATES.filter((g) => !this.gateOccupancy[g.id]);
    if (free.length === 0) return null;
    if (preferredKind) {
      const byKind = free.filter((g) => g.kind === preferredKind);
      if (byKind.length > 0) {
        if (preferredTerminal) {
          const exact = byKind.find((g) => g.terminal === preferredTerminal);
          if (exact) return exact;
        }
        return byKind[0];
      }
    }
    if (preferredTerminal) {
      const pref = free.find((g) => g.terminal === preferredTerminal);
      if (pref) return pref;
    }
    return free[0];
  }

  _createFlightIdentity(preferredTerminal = null) {
    const pool = preferredTerminal
      ? AIRLINES.filter((a) => a.terminal === preferredTerminal)
      : AIRLINES;
    const airline = pickWeightedAirline(pool.length ? pool : AIRLINES);
    const num = 100 + Math.floor(Math.random() * 880);
    const roll = Math.random();
    let classKey = 'MEDIUM';
    if (airline.intl) {
      // 国際線は大型機(HEAVY: 75%)と中型機(MEDIUM: 25%)のみ（プロペラ機は国内線専用）
      classKey = roll < 0.75 ? 'HEAVY' : 'MEDIUM';
    } else {
      if (roll < 0.36) classKey = 'HEAVY';
      else if (roll > 0.72) classKey = 'LIGHT';
    }
    const classSpec = AIRCRAFT_CLASSES[classKey];
    const model = randomChoice(classSpec.models);
    const dest = airline.intl ? randomChoice(DESTINATIONS_INTL) : randomChoice(DESTINATIONS);
    const now = new Date();
    const sched = new Date(now.getTime() + (Math.floor(Math.random() * 14) - 4) * 60000);
    const schedStr = sched.toTimeString().slice(0, 5);

    return {
      id: nextId++,
      airline,
      flightNumber: String(num),
      iataFlight: `${airline.iata}${num}`,
      callsign: `${airline.code}${num}`,
      spokenCallsign: `${airline.callsign} ${speakNumber(num)}`,
      classKey,
      classSpec,
      model,
      dest,
      schedTime: schedStr,
      voiceSeed: Math.floor(Math.random() * 100),
    };
  }

  // ゲートに駐機した出発機をスポーン
  spawnDepartureAtGate(preferredTerminal = null) {
    const activeDeps = this.aircraft.filter((a) => a.type === 'DEP');
    if (activeDeps.length >= 3) return;

    const gate = this.findFreeGate(preferredTerminal);
    if (!gate) return;

    const idInfo = this._createFlightIdentity(gate.terminal);
    const ac = {
      ...idInfo,
      type: 'DEP',
      state: 'AT_GATE',
      runwayId: gate.side, // デフォルト推奨滑走路（T1->A, T2->C）
      runwayName: this.getRunwayName(gate.side),
      gateId: gate.id,
      x: gate.x,
      y: 0,
      z: gate.z,
      heading: gate.parkedHeading,
      pitch: 0,
      roll: 0,
      speed: 0,
      targetSpeed: 0,
      waypoints: [],
      emergency: false,
      clearedTakeoff: false,
      wakeChecked: false,
      altitudeFt: 0,
    };

    this.gateOccupancy[gate.id] = ac.id;
    this.aircraft.push(ac);
    this.scene.createAircraftMesh(ac);

    this.radio.transmit({
      role: 'PILOT',
      sender: ac.callsign,
      text: `Tokyo Ground, ${ac.callsign} at Gate ${gate.id.replace('G', '')}, request pushback and startup.`,
      spoken: `Tokyo Ground, ${ac.spokenCallsign} at gate ${speakNumber(gate.id.replace('G', ''))}, request pushback and startup.`,
      jp: `${ac.callsign}、${gate.label} 駐機中。プッシュバックとエンジン始動を要請します。`,
      voiceSeed: ac.voiceSeed,
    });
  }

  // 遠方からゆったり進入してくる着陸機をスポーン（FIDS予定便からの昇格にも対応）
  spawnArrival(isEmergency = false, forceRwId = null, scheduledItem = null) {
    const tCfg = TRAFFIC_LEVELS[this.trafficLevel] || TRAFFIC_LEVELS.NORMAL;
    const activeArrs = this.aircraft.filter(
      (a) => a.type === 'ARR' && (a.state === 'APPROACH' || a.state === 'FINAL' || a.state === 'FLARE')
    );
    if (activeArrs.length >= tCfg.maxArr && !isEmergency) return false;

    if (!this.findFreeGate() && !isEmergency) return false;

    let rwId = forceRwId || (scheduledItem ? scheduledItem.runwayId : null);
    if (!rwId) {
      const hasA = activeArrs.some((a) => a.runwayId === 'A');
      const hasC = activeArrs.some((a) => a.runwayId === 'C');
      if (hasA && !hasC) rwId = 'C';
      else if (hasC && !hasA) rwId = 'A';
      else rwId = this.lastArrivalRw === 'A' ? 'C' : 'A';
      this.lastArrivalRw = rwId;
    }
    const rw = RUNWAYS[rwId];
    const rwyName = this.getRunwayName(rwId);
    const dir = this.getFlowSign();

    let startZ = -dir * (445 + Math.random() * 25);
    activeArrs
      .filter((a) => a.runwayId === rwId)
      .forEach((other) => {
        if (Math.abs(other.z - startZ) < 220) {
          startZ -= dir * 230;
        }
      });

    const idInfo = scheduledItem ? { ...scheduledItem } : this._createFlightIdentity();
    const mRoll = Math.random();
    let mission = 'PAX';
    if (!isEmergency && !idInfo.airline.intl) {
      if (mRoll < 0.16 && this.findFreeGate(idInfo.airline.terminal, 'MAINT')) mission = 'MAINT';
      else if (mRoll < 0.30 && this.findFreeGate('CARGO', 'CARGO')) mission = 'CARGO';
    }

    const ac = {
      ...idInfo,
      type: 'ARR',
      mission,
      state: 'APPROACH',
      runwayId: rwId,
      runwayName: rwyName,
      gateId: null,
      x: rw.x,
      y: 44,
      z: startZ,
      heading: this.getFlowHeading(),
      pitch: -0.04,
      roll: 0,
      speed: idInfo.classSpec.approachSpeed,
      targetSpeed: idInfo.classSpec.approachSpeed,
      waypoints: [],
      clearedToLand: false,
      slowed: false,
      emergency: isEmergency,
      exitZ: null,
      wakeChecked: false,
      altitudeFt: 2500,
    };

    this.aircraft.push(ac);
    this.scene.createAircraftMesh(ac);

    if (isEmergency) {
      this.radio.playAlert('emergency');
      const reason = Math.random() < 0.5 ? 'bird strike on engine one' : 'minimum fuel';
      const jpReason = reason.includes('bird') ? '第1エンジンにバードストライク' : '燃料残量低下';
      this.radio.transmit({
        role: 'EMERGENCY',
        sender: ac.callsign,
        text: `MAYDAY, MAYDAY! Haneda Tower, ${ac.callsign}, ${reason}, requesting immediate landing Runway ${rwyName}!`,
        spoken: `Mayday, Mayday! Haneda Tower, ${ac.spokenCallsign}, ${reason}, requesting immediate landing runway ${speakRunway(rwyName)}!`,
        jp: `【緊急】メーデー！${ac.callsign}、${jpReason}のため滑走路${rwyName}への最優先着陸を要請！`,
        voiceSeed: ac.voiceSeed,
        priority: true,
      });
    } else {
      const heavyTag = ac.classKey === 'HEAVY' ? ' Heavy' : '';
      this.radio.transmit({
        role: 'PILOT',
        sender: ac.callsign,
        text: `Haneda Tower, ${ac.callsign}${heavyTag}, ILS Runway ${rwyName} established.`,
        spoken: `Haneda Tower, ${ac.spokenCallsign}${heavyTag}, I L S runway ${speakRunway(rwyName)} established.`,
        jp: `${ac.callsign}、滑走路${rwyName}へILS進入開始（着陸許可待ち）。`,
        voiceSeed: ac.voiceSeed,
      });
    }
  }

  // ===== プレイヤーからの管制コマンド =====

  // ゲートからプッシュバック＆指定滑走路へタキシング
  commandPushbackAndTaxi(id, targetRwId) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'DEP' || ac.state !== 'AT_GATE') return false;

    const gate = GATES.find((g) => g.id === ac.gateId);
    const rw = RUNWAYS[targetRwId];
    const rwyName = this.getRunwayName(targetRwId);
    const dir = this.getFlowSign();
    const holdZ = -dir * 130;

    // ゲート解放（プッシュバック牽引車アニメ用に元ゲートIDは pushbackGateId に保持）
    ac.pushbackGateId = ac.gateId;
    if (ac.gateId) {
      this.gateOccupancy[ac.gateId] = null;
      ac.gateId = null;
    }

    ac.runwayId = targetRwId;
    ac.runwayName = rwyName;
    ac.state = 'PUSHBACK';

    // 経路構築：ゲート(T1/T2/T3)/格納庫/貨物から誘導路へ出て、A / B(22) / C / D(05海上) 滑走路の待機点へ
    const wps = [];
    let mainTaxiX = gate.taxiX;
    if (gate.terminal === 'T3' || gate.kind === 'MAINT') {
      wps.push({ x: gate.taxiX, z: gate.z, speed: 5.5, reverse: true, nextState: 'TAXI_OUT' });
      wps.push({ x: gate.taxiX, z: gate.crossZ || 42, speed: 10.5, reverse: false });
      wps.push({ x: -65, z: gate.crossZ || 42, speed: 11.5, reverse: false });
      mainTaxiX = -65;
    } else if (gate.kind === 'CARGO') {
      wps.push({ x: gate.x, z: gate.crossZ, speed: 5.5, reverse: true, nextState: 'TAXI_OUT' });
      wps.push({ x: gate.taxiX, z: gate.crossZ, speed: 11.5, reverse: false });
    } else {
      wps.push({ x: gate.taxiX, z: gate.z, speed: 5.5, reverse: true, nextState: 'TAXI_OUT' });
    }

    if (targetRwId === 'D') {
      wps.push({ x: mainTaxiX, z: 130, speed: 12, reverse: false });
      if (mainTaxiX !== 65) {
        wps.push({ x: 65, z: 130, speed: 12, reverse: false });
      }
      wps.push({ x: 52, z: 195, speed: 11.5, reverse: false });
      wps.push({ x: rw.holdX, z: rw.holdZ, speed: 8.5, reverse: false, onArrive: 'TAXI_HOLD' });
    } else if (targetRwId === 'B') {
      wps.push({ x: mainTaxiX, z: -130, speed: 12, reverse: false });
      if (mainTaxiX !== 65) {
        wps.push({ x: 65, z: -130, speed: 12, reverse: false });
      }
      wps.push({ x: rw.holdX, z: rw.holdZ, speed: 8.5, reverse: false, onArrive: 'TAXI_HOLD' });
    } else {
      wps.push({ x: mainTaxiX, z: holdZ, speed: 11.5, reverse: false });
      if (mainTaxiX !== rw.taxiX) {
        wps.push({ x: rw.taxiX, z: holdZ, speed: 11.5, reverse: false });
      }
      wps.push({ x: rw.holdX, z: holdZ, speed: 8.5, reverse: false, onArrive: 'TAXI_HOLD' });
    }
    ac.waypoints = wps;

    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO GND',
      text: `${ac.callsign}, pushback approved, taxi to Runway ${rwyName}.`,
      spoken: `${ac.spokenCallsign}, pushback approved, taxi to runway ${speakRunway(rwyName)}.`,
      jp: `${ac.callsign}、プッシュバック許可。滑走路${rwyName}へタキシングせよ。`,
    });
    return true;
  }

  commandLineUpWait(id) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'DEP' || ac.state !== 'TAXI_HOLD') return false;

    if (this.getRunwayOccupants(ac.runwayId, ac.id).length > 0) {
      this._notify(`滑走路 ${ac.runwayName} が使用中のため進入待機できません`, 'warn');
      this.radio.playAlert('warning');
      return false;
    }

    ac.state = 'LINING_UP';
    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO TWR',
      text: `${ac.callsign}, Runway ${ac.runwayName}, line up and wait.`,
      spoken: `${ac.spokenCallsign}, runway ${speakRunway(ac.runwayName)}, line up and wait.`,
      jp: `${ac.callsign}、滑走路${ac.runwayName}へ進入して待機せよ。`,
    });
    return true;
  }

  commandClearTakeoff(id) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'DEP') return false;
    if (ac.state !== 'TAXI_HOLD' && ac.state !== 'LINEUP_WAIT' && ac.state !== 'LINING_UP') return false;

    if (this.getRunwayOccupants(ac.runwayId, ac.id).length > 0) {
      this._notify(`滑走路 ${ac.runwayName} に他機がいます！`, 'warn');
      this.radio.playAlert('warning');
      return false;
    }

    ac.clearedTakeoff = true;
    if (ac.state === 'TAXI_HOLD' || ac.state === 'LINING_UP') {
      ac.state = 'LINING_UP';
    } else {
      this._beginTakeoffRoll(ac);
    }

    const wH = String(Math.round(this.windHeading / 10) * 10).padStart(3, '0');
    const wS = Math.round(this.windSpeed);
    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO TWR',
      text: `${ac.callsign}, wind ${wH} at ${wS}, Runway ${ac.runwayName}, cleared for takeoff.`,
      spoken: `${ac.spokenCallsign}, ${speakWind(this.windHeading, this.windSpeed)}, runway ${speakRunway(ac.runwayName)}, cleared for takeoff.`,
      jp: `${ac.callsign}、風${wH}°/${wS}kt、滑走路${ac.runwayName}からの離陸を許可。`,
    });
    return true;
  }

  commandCancelTakeoff(id) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'DEP') return false;
    if (ac.state !== 'TAKEOFF_ROLL' && ac.state !== 'LINEUP_WAIT' && ac.state !== 'LINING_UP') return false;

    if (ac.state === 'TAKEOFF_ROLL' && ac.speed > ac.classSpec.vrSpeed * 0.78) {
      this._notify(`${ac.callsign} は V1 超過のため離陸中止不可！`, 'danger');
      this.radio.playAlert('warning');
      return false;
    }

    ac.clearedTakeoff = false;
    ac.state = 'ABORT_ROLL';
    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO TWR',
      text: `${ac.callsign}, cancel takeoff clearance, hold position!`,
      spoken: `${ac.spokenCallsign}, cancel takeoff clearance, hold position!`,
      jp: `${ac.callsign}、離陸許可を取り消す、停止せよ！`,
      priority: true,
    });
    return true;
  }

  // 着陸機の途中滑走路変更（サイドステップ進入）
  commandSidestepRunway(id, targetRwId) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'ARR') return false;
    if (ac.state !== 'APPROACH' && ac.state !== 'FINAL') return false;
    if (ac.runwayId === targetRwId) return false;

    const dir = this.getFlowSign();
    const thresholdZ = -dir * RUNWAYS[targetRwId].halfLength;
    const distToThreshold = (ac.z - thresholdZ) * -dir;
    if (distToThreshold < 35) {
      this._notify('滑走路直前のためサイドステップできません（ゴーアラウンドしてください）', 'warn');
      this.radio.playAlert('warning');
      return false;
    }

    ac.runwayId = targetRwId;
    ac.runwayName = this.getRunwayName(targetRwId);
    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO TWR',
      text: `${ac.callsign}, sidestep Runway ${ac.runwayName}.`,
      spoken: `${ac.spokenCallsign}, sidestep runway ${speakRunway(ac.runwayName)}.`,
      jp: `${ac.callsign}、滑走路${ac.runwayName}へサイドステップ進入（滑走路変更）せよ。`,
    });
    return true;
  }

  // 離陸機の途中滑走路変更（タキシング中・待機中から反対滑走路へリルート）
  commandSwitchDepartureRunway(id, targetRwId) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'DEP') return false;
    if (ac.state !== 'TAXI_OUT' && ac.state !== 'TAXI_HOLD') return false;
    if (ac.runwayId === targetRwId) return false;

    const dir = this.getFlowSign();
    const holdZ = -dir * 130;
    const curTaxiX = ac.x < 0 ? RUNWAYS.A.taxiX : RUNWAYS.C.taxiX;
    const nextRw = RUNWAYS[targetRwId];

    ac.runwayId = targetRwId;
    ac.runwayName = this.getRunwayName(targetRwId);
    ac.state = 'TAXI_OUT';
    ac.waypoints = [
      { x: curTaxiX, z: holdZ, speed: 12, reverse: false },
      { x: nextRw.taxiX, z: holdZ, speed: 12, reverse: false },
      { x: nextRw.holdX, z: holdZ, speed: 8.5, reverse: false, onArrive: 'TAXI_HOLD' },
    ];

    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO GND',
      text: `${ac.callsign}, runway change, taxi to Runway ${ac.runwayName}.`,
      spoken: `${ac.spokenCallsign}, runway change, taxi to runway ${speakRunway(ac.runwayName)}.`,
      jp: `${ac.callsign}、滑走路変更。滑走路${ac.runwayName}へ経路変更せよ。`,
    });
    return true;
  }

  commandClearLand(id) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'ARR' || (ac.state !== 'APPROACH' && ac.state !== 'FINAL')) return false;

    ac.clearedToLand = true;
    const wH = String(Math.round(this.windHeading / 10) * 10).padStart(3, '0');
    const wS = Math.round(this.windSpeed);
    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO TWR',
      text: `${ac.callsign}, wind ${wH} at ${wS}, Runway ${ac.runwayName}, cleared to land.`,
      spoken: `${ac.spokenCallsign}, ${speakWind(this.windHeading, this.windSpeed)}, runway ${speakRunway(ac.runwayName)}, cleared to land.`,
      jp: `${ac.callsign}、風${wH}°/${wS}kt、滑走路${ac.runwayName}への着陸を許可。`,
    });
    return true;
  }

  commandReduceSpeed(id) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'ARR' || (ac.state !== 'APPROACH' && ac.state !== 'FINAL') || ac.slowed) return false;

    ac.slowed = true;
    ac.targetSpeed = ac.classSpec.minApproachSpeed;
    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO TWR',
      text: `${ac.callsign}, reduce to minimum approach speed.`,
      spoken: `${ac.spokenCallsign}, reduce to minimum approach speed.`,
      jp: `${ac.callsign}、最小進入速度まで減速せよ。`,
    });
    return true;
  }

  commandGoAround(id, auto = false) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'ARR') return false;
    if (ac.state !== 'APPROACH' && ac.state !== 'FINAL' && ac.state !== 'FLARE') return false;

    ac.state = 'GO_AROUND';
    ac.clearedToLand = false;

    if (ac.emergency) {
      this._penalizeSafety(18, `緊急機 ${ac.callsign} がゴーアラウンド！`);
    } else if (auto) {
      this._penalizeSafety(7, `${ac.callsign} が滑走路占有/未許可により自動ゴーアラウンド`);
    }

    if (auto) {
      this.radio.playAlert('warning');
      this.radio.transmit({
        role: 'PILOT',
        sender: ac.callsign,
        text: `Going around! ${ac.callsign}, runway not clear!`,
        spoken: `Going around! ${ac.spokenCallsign}, runway not clear!`,
        jp: `${ac.callsign}、着陸復行（ゴーアラウンド）します！`,
        voiceSeed: ac.voiceSeed,
        priority: true,
      });
    } else {
      this.radio.transmit({
        role: 'TOWER',
        sender: 'TOKYO TWR',
        text: `${ac.callsign}, go around, climb straight ahead to 3000.`,
        spoken: `${ac.spokenCallsign}, go around, climb straight ahead to three thousand.`,
        jp: `${ac.callsign}、着陸復行せよ。3000ftまで直進上昇。`,
      });
    }
    return true;
  }

  // 着陸後のゲート／整備格納庫／貨物エプロン誘導（タキシング指示）
  commandTaxiToGate(id) {
    const ac = this.aircraft.find((a) => a.id === id);
    if (!ac || ac.type !== 'ARR' || ac.state !== 'VACATED_WAIT') return false;

    const targetKind = ac.mission || 'PAX';
    const prefTerm = targetKind === 'CARGO' ? 'CARGO' : ac.airline.terminal;
    const gate = this.findFreeGate(prefTerm, targetKind);
    if (!gate) {
      this._notify('現在すべてのスポットが満杯です。出発機をプッシュバックして空けてください', 'warn');
      this.radio.playAlert('warning');
      return false;
    }

    this.gateOccupancy[gate.id] = ac.id;
    ac.gateId = gate.id;
    ac.state = 'TAXI_TO_GATE';

    const curSide = ac.x < 0 ? 'A' : 'C';
    const curTaxiX = RUNWAYS[curSide].taxiX;
    const wps = [];

    if (gate.terminal === 'T3' || gate.kind === 'MAINT') {
      if (ac.x < -100) {
        // すでにA滑走路西側の誘導路 (X=-124) にいる → そのまま西側を真っ直ぐT3/整備格納庫へ！
        wps.push({ x: gate.taxiX, z: gate.z, speed: 10.5, reverse: false });
        wps.push({ x: gate.x, z: gate.z, speed: 6.0, reverse: false, onArrive: 'PARKED_DONE' });
      } else {
        if (curSide !== 'A') {
          const crossZ = ac.z < 0 ? -130 : 130;
          wps.push({ x: curTaxiX, z: crossZ, speed: 12, reverse: false });
          wps.push({ x: -65, z: crossZ, speed: 12, reverse: false });
        }
        const passZ = gate.kind === 'MAINT' ? -42 : 42;
        wps.push({ x: -65, z: passZ, speed: 11.5, reverse: false });
        wps.push({ x: gate.taxiX, z: passZ, speed: 11.5, reverse: false });
        wps.push({ x: gate.taxiX, z: gate.z, speed: 10.5, reverse: false });
        wps.push({ x: gate.x, z: gate.z, speed: 6.0, reverse: false, onArrive: 'PARKED_DONE' });
      }
    } else if (gate.kind === 'CARGO') {
      // 整備格納庫 (M1/M2) または 貨物エプロン (C1)：南北連絡誘導路 (crossZ = ±130) 経由で進入
      wps.push({ x: curTaxiX, z: gate.crossZ, speed: 12, reverse: false });
      wps.push({ x: gate.x, z: gate.crossZ, speed: 11, reverse: false });
      wps.push({ x: gate.x, z: gate.z, speed: 6.0, reverse: false, onArrive: 'PARKED_DONE' });
    } else {
      if (curSide !== gate.side) {
        const crossZ = ac.z < 0 ? -130 : 130;
        wps.push({ x: curTaxiX, z: crossZ, speed: 12, reverse: false });
        wps.push({ x: gate.taxiX, z: crossZ, speed: 12, reverse: false });
      }
      wps.push({ x: gate.taxiX, z: gate.z, speed: 11.5, reverse: false });
      wps.push({ x: gate.x, z: gate.z, speed: 6.0, reverse: false, onArrive: 'PARKED_DONE' });
    }
    ac.waypoints = wps;

    if (gate.kind === 'CARGO') {
      this.radio.transmit({
        role: 'TOWER',
        sender: 'TOKYO GND',
        text: `${ac.callsign}, taxi to Cargo Apron ${gate.id} via south taxiway.`,
        spoken: `${ac.spokenCallsign}, taxi to cargo apron ${speakNumber(gate.id)} via south taxiway.`,
        jp: `${ac.callsign}、南側誘導路を経由して貨物エプロン（${gate.label}）へタキシングせよ。`,
      });
    } else if (gate.kind === 'MAINT') {
      this.radio.transmit({
        role: 'TOWER',
        sender: 'TOKYO GND',
        text: `${ac.callsign}, taxi to Maintenance Hangar ${gate.id} via north taxiway.`,
        spoken: `${ac.spokenCallsign}, taxi to maintenance hangar via north taxiway.`,
        jp: `${ac.callsign}、北側誘導路を経由して整備格納庫（${gate.label}）へタキシングせよ。`,
      });
    } else {
      const gNum = gate.id.replace('G', '');
      this.radio.transmit({
        role: 'TOWER',
        sender: 'TOKYO GND',
        text: `${ac.callsign}, taxi to Gate ${gNum} via taxiway.`,
        spoken: `${ac.spokenCallsign}, taxi to gate ${speakNumber(gNum)} via taxiway.`,
        jp: `${ac.callsign}、誘導路を経由して ${gate.label} へスポットインせよ。`,
      });
    }
    return true;
  }

  commandRunwayChange() {
    if (this.runwayChangePending) {
      this.runwayChangePending = false;
      this._notify('ランウェイチェンジ予約をキャンセルしました', 'info');
      return true;
    }

    if (this.getRunwayOccupants('A').length > 0 || this.getRunwayOccupants('C').length > 0) {
      this.runwayChangePending = true;
      this._notify('ランウェイチェンジを予約しました（滑走路が空き次第、自動で切り替わります）', 'warn');
      this.radio.transmit({
        role: 'TOWER',
        sender: 'TOKYO TWR',
        text: 'Attention all aircraft, prepare for runway change. Holding new departures.',
        spoken: 'Attention all aircraft, prepare for runway change. Holding new departures.',
        jp: '全機へ通知：ランウェイチェンジを予約。滑走路が空き次第、運用方向を切り替えます。',
      });
      return true;
    }

    this._executeRunwayChange();
    return true;
  }

  _executeRunwayChange() {
    this.runwayChangePending = false;
    this.flowDir = this.flowDir === 'NORTH' ? 'SOUTH' : 'NORTH';
    this.scene.setFlowDirection(this.flowDir);

    const rwyA = this.getRunwayName('A');
    const rwyC = this.getRunwayName('C');
    const dir = this.getFlowSign();
    const holdZ = -dir * 130;

    // 待機中・タキシング中の離陸機、進入中の着陸機を新方向へ整合
    this.aircraft.forEach((ac) => {
      ac.runwayName = this.getRunwayName(ac.runwayId);
      if (ac.type === 'DEP' && ac.state === 'TAXI_HOLD') {
        ac.z = holdZ;
      }
      if (ac.type === 'ARR' && (ac.state === 'APPROACH' || ac.state === 'FINAL')) {
        ac.state = 'GO_AROUND';
        ac.clearedToLand = false;
      }
    });

    this._notify(`ランウェイチェンジ完了：使用滑走路 ${rwyA} / ${rwyC}`, 'success');
    this.radio.transmit({
      role: 'TOWER',
      sender: 'TOKYO TWR',
      text: `Attention all aircraft, runway change in effect. Now using Runways ${rwyA} and ${rwyC}.`,
      spoken: `Attention all aircraft, runway change in effect. Now using runways ${speakRunway(rwyA)} and ${speakRunway(rwyC)}.`,
      jp: `全機へ通知：使用滑走路を ${rwyA} / ${rwyC} へ切り替えました。`,
      priority: true,
    });
  }

  _beginTakeoffRoll(ac) {
    ac.state = 'TAKEOFF_ROLL';
    ac.speed = 3;
    this.radio.playAlert('jet_takeoff');

    if (this.getTailwindKnots() > 11) {
      this._penalizeSafety(10, `強い追い風下での離陸！ランウェイチェンジを検討してください`);
    }

    const ws = this.wake[ac.runwayId];
    if (ws.remaining > 0 && isWakeDangerous(ws.classKey, ac.classKey)) {
      this._penalizeSafety(
        15,
        `後方乱気流警告！滑走路${ac.runwayName}で${ws.sourceCallsign}(${ws.classKey})直後に離陸しました`
      );
      this.radio.playAlert('warning');
    }
  }

  _triggerWake(ac) {
    const ws = this.wake[ac.runwayId];
    const dur = ac.classSpec.wakeDuration;
    if (dur >= ws.remaining) {
      ws.remaining = dur;
      ws.maxDuration = dur;
      ws.classKey = ac.classKey;
      ws.sourceCallsign = ac.callsign;
    }
  }

  _penalizeSafety(amount, message) {
    this.safety = Math.max(0, this.safety - amount);
    this._notify(message, 'danger');
    if (this.safety <= 0 && !this.gameOver) {
      this.gameOver = true;
      this.running = false;
      if (this.cb.onGameOver) this.cb.onGameOver(this.score, this.handledCount);
    }
  }

  _notify(text, level = 'info') {
    if (this.cb.onToast) this.cb.onToast(text, level);
  }

  // ===== メインシミュレーション更新 =====
  update(rawDt) {
    if (!this.running || this.paused || this.gameOver) return;
    const dt = rawDt * this.simSpeed;
    this.simTime += dt;

    // 各滑走路の後方乱気流減衰
    ['A', 'B', 'C', 'D'].forEach((rwId) => {
      if (this.wake[rwId].remaining > 0) {
        this.wake[rwId].remaining = Math.max(0, this.wake[rwId].remaining - dt);
        if (this.wake[rwId].remaining === 0) this.wake[rwId].classKey = null;
      }
    });

    // 風向きの緩やかな変化
    if (this.simTime >= this.nextWindShiftTime) {
      this.nextWindShiftTime = this.simTime + 85 + Math.random() * 45;
      if (Math.random() < 0.42) {
        const opp = this.flowDir === 'NORTH' ? 160 : 340;
        this.targetWindHeading = (opp + (Math.random() - 0.5) * 35 + 360) % 360;
        this.targetWindSpeed = 13 + Math.random() * 5;
      } else {
        const cur = this.flowDir === 'NORTH' ? 340 : 160;
        this.targetWindHeading = (cur + (Math.random() - 0.5) * 35 + 360) % 360;
        this.targetWindSpeed = 7 + Math.random() * 7;
      }
    }
    const hDiff = ((this.targetWindHeading - this.windHeading + 540) % 360) - 180;
    this.windHeading = (this.windHeading + hDiff * dt * 0.1 + 360) % 360;
    this.windSpeed += (this.targetWindSpeed - this.windSpeed) * dt * 0.12;

    // ランウェイチェンジ予約中：滑走路が完全に空いたら自動実行
    if (this.runwayChangePending) {
      if (this.getRunwayOccupants('A').length === 0 && this.getRunwayOccupants('C').length === 0) {
        this._executeRunwayChange();
      }
    }

    // FIDS先読み到着予定便のカウントダウン＆進入開始（出発機はターンアラウンドから自然発生）
    if (!this.runwayChangePending) {
      this.upcomingArrivals.forEach((item) => {
        item.etaStartSec = Math.max(0, item.etaStartSec - dt);
      });
      if (this.upcomingArrivals.length > 0 && this.upcomingArrivals[0].etaStartSec <= 0) {
        const nextItem = this.upcomingArrivals[0];
        const spawned = this.spawnArrival(false, nextItem.runwayId, nextItem);
        if (spawned !== false) {
          this.upcomingArrivals.shift();
          const tCfg = TRAFFIC_LEVELS[this.trafficLevel] || TRAFFIC_LEVELS.NORMAL;
          const lastEta = this.upcomingArrivals.length > 0 ? this.upcomingArrivals[this.upcomingArrivals.length - 1].etaStartSec : 18;
          this.upcomingArrivals.push(
            this._createUpcomingArrivalItem(Math.max(tCfg.intervalMin, lastEta + tCfg.intervalMin + Math.random() * tCfg.intervalRange))
          );
        } else {
          nextItem.etaStartSec = 8;
        }
      }

      this.nextEmergencyTime -= dt;
      if (this.nextEmergencyTime <= 0) {
        this.spawnArrival(true, 'A');
        this.nextEmergencyTime = 185 + Math.random() * 65;
      }
    }

    // 自動管制モード (AUTO ATC) がONなら安全に自動運用
    if (this.autoAtc) {
      this.autoAtcTimer -= dt;
      if (this.autoAtcTimer <= 0) {
        this.autoAtcTimer = 1.4;
        this._runAutoAtcStep();
      }
    }

    // 離陸待機機（TAXI_HOLD）が同じ位置に重ならないよう誘導路沿いに17 units間隔で自動整列
    const dir = this.getFlowSign();
    const holdZ = -dir * 130;
    ['A', 'B', 'C', 'D'].forEach((rwId) => {
      const rw = RUNWAYS[rwId];
      const holdList = this.aircraft
        .filter((a) => a.type === 'DEP' && a.state === 'TAXI_HOLD' && a.runwayId === rwId)
        .sort((a, b) => (a.holdArrivedAt || a.id) - (b.holdArrivedAt || b.id));
      holdList.forEach((ac, idx) => {
        let tx, tz, desiredH;
        if (rwId === 'D') {
          tx = rw.holdX + idx * 3.0;
          tz = rw.holdZ - idx * 16;
          desiredH = Math.PI;
        } else if (rwId === 'B') {
          tx = rw.holdX + idx * 3.0;
          tz = rw.holdZ + idx * 16;
          desiredH = 0;
        } else {
          tx = rw.holdX;
          tz = holdZ;
          desiredH = rwId === 'A' ? Math.PI / 2 : -Math.PI / 2;
          if (idx > 0) {
            tx = rw.taxiX;
            tz = holdZ + dir * (idx * 17);
            desiredH = dir === -1 ? Math.PI : 0;
          }
        }
        const dx = tx - ac.x;
        const dz = tz - ac.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.4) {
          const step = Math.min(dist, 8.5 * dt);
          ac.x += (dx / dist) * step;
          ac.z += (dz / dist) * step;
          ac.heading = lerpAngle(ac.heading, Math.atan2(-dx, -dz), Math.min(1, dt * 4.5));
        } else {
          ac.heading = lerpAngle(ac.heading, desiredH, Math.min(1, dt * 4.5));
        }
      });
    });

    const toRemove = [];
    for (const ac of this.aircraft) {
      this._updateAircraft(ac, dt, toRemove);
    }

    toRemove.forEach((id) => {
      const target = this.aircraft.find((a) => a.id === id);
      if (target && target.gateId && this.gateOccupancy[target.gateId] === id) {
        this.gateOccupancy[target.gateId] = null;
      }
      this.scene.removeAircraftMesh(id);
      this.aircraft = this.aircraft.filter((a) => a.id !== id);
      if (this.selectedId === id) this.selectedId = null;
    });
  }

  // 自動管制（AUTO ATC）の1ステップ判断：安全優先で1回につき1コマンドだけ自然に発出
  _runAutoAtcStep() {
    // 1. 追い風が強ければランウェイチェンジ（滑走路使用中なら予約）
    if (this.getTailwindKnots() > 11 && !this.runwayChangePending) {
      this.commandRunwayChange();
      return;
    }
    if (this.runwayChangePending) return; // 切替予約中は新規離発着を控えて滑走路クリアを待つ

    // 2. 着陸進入機への着陸許可（滑走路が安全なら許可、混雑時はサイドステップ検討）
    const arrNeedsClr = this.aircraft.find(
      (a) => a.type === 'ARR' && (a.state === 'APPROACH' || a.state === 'FINAL') && !a.clearedToLand
    );
    if (arrNeedsClr) {
      const rwId = arrNeedsClr.runwayId;
      const ws = this.wake[rwId];
      const wakeRisk = ws.remaining > 6 && isWakeDangerous(ws.classKey, arrNeedsClr.classKey);
      const occ = this.getRunwayOccupants(rwId, arrNeedsClr.id);
      if (occ.length === 0 && !wakeRisk) {
        this.commandClearLand(arrNeedsClr.id);
        return;
      }
      // 反対側の滑走路が空いていればサイドステップ
      const otherRw = rwId === 'A' ? 'C' : 'A';
      if (this.getRunwayOccupants(otherRw, arrNeedsClr.id).length === 0) {
        if (this.commandSidestepRunway(arrNeedsClr.id, otherRw)) return;
      }
    }

    // 3. 着陸後の滑走路離脱機を空きゲート／整備格納庫／貨物エプロンへ誘導
    const vacated = this.aircraft.find((a) => a.type === 'ARR' && a.state === 'VACATED_WAIT');
    if (vacated && this.findFreeGate(vacated.airline.terminal, vacated.mission || 'PAX')) {
      this.commandTaxiToGate(vacated.id);
      return;
    }

    // 4. 滑走路手前で離陸待ちの機体（滑走路クリア＆乱気流クリア＆接近着陸機が遠いなら離陸許可）
    const holdDep = this.aircraft.find(
      (a) => a.type === 'DEP' && (a.state === 'TAXI_HOLD' || a.state === 'LINEUP_WAIT')
    );
    if (holdDep) {
      const rwId = holdDep.runwayId;
      const occ = this.getRunwayOccupants(rwId, holdDep.id);
      const ws = this.wake[rwId];
      const wakeRisk = ws.remaining > 2 && isWakeDangerous(ws.classKey, holdDep.classKey);
      const dir = this.getFlowSign();
      const thresholdZ = -dir * RUNWAYS[rwId].halfLength;
      const incomingClose = this.aircraft.some(
        (a) =>
          a.type === 'ARR' &&
          a.runwayId === rwId &&
          (a.state === 'APPROACH' || a.state === 'FINAL' || a.state === 'FLARE') &&
          (a.z - thresholdZ) * -dir < 170
      );
      if (occ.length === 0 && !wakeRisk && !incomingClose) {
        this.commandClearTakeoff(holdDep.id);
        return;
      }
    }

    // 5. ゲート駐機中の出発機をプッシュバック（羽田運用：D滑走路05を優先活用しつつC/Aも分散）
    const atGate = this.aircraft.find((a) => a.type === 'DEP' && a.state === 'AT_GATE');
    if (atGate) {
      const depsOnD = this.aircraft.filter((a) => a.type === 'DEP' && a.runwayId === 'D').length;
      const arrOnC = this.aircraft.filter((a) => a.type === 'ARR' && a.runwayId === 'C').length;
      const targetRw = depsOnD < 2 ? 'D' : arrOnC === 0 ? 'C' : 'A';
      this.commandPushbackAndTaxi(atGate.id, targetRw);
    }
  }

  _followWaypoints(ac, dt) {
    if (!ac.waypoints || ac.waypoints.length === 0) return false;
    const wp = ac.waypoints[0];
    const dx = wp.x - ac.x;
    const dz = wp.z - ac.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 1.2) {
      ac.x = wp.x;
      ac.z = wp.z;
      ac.waypoints.shift();
      if (wp.nextState) ac.state = wp.nextState;
      if (wp.onArrive === 'TAXI_HOLD') {
        ac.state = 'TAXI_HOLD';
        ac.holdArrivedAt = this.simTime;
        ac.heading = ac.runwayId === 'A' ? Math.PI / 2 : -Math.PI / 2;
        this.radio.transmit({
          role: 'PILOT',
          sender: ac.callsign,
          text: `Haneda Tower, ${ac.callsign}, holding short Runway ${ac.runwayName}, ready for departure.`,
          spoken: `Haneda Tower, ${ac.spokenCallsign}, holding short runway ${speakRunway(ac.runwayName)}, ready for departure.`,
          jp: `${ac.callsign}、滑走路${ac.runwayName}手前に到着、離陸準備完了。`,
          voiceSeed: ac.voiceSeed,
        });
      } else if (wp.onArrive === 'PARKED_DONE') {
        const gate = GATES.find((g) => g.id === ac.gateId);
        if (gate) ac.heading = gate.parkedHeading;
        ac.state = 'PARKED_DONE';
        ac.parkedTimer = 18;
        const bonus = ac.emergency ? 400 : ac.classSpec.score;
        this.score += bonus;
        this.handledCount += 1;
        this.stats.totalArr += 1;
        if (this.stats.byAirline[ac.airline.code]) this.stats.byAirline[ac.airline.code].arr += 1;
        if (this.stats.byClass[ac.classKey] !== undefined) this.stats.byClass[ac.classKey] += 1;
        if (ac.emergency) {
          this.safety = Math.min(100, this.safety + 8);
        }
        this.radio.playAlert('success');
        const gNum = ac.gateId ? ac.gateId.replace('G', '') : '';
        this.radio.transmit({
          role: 'PILOT',
          sender: ac.callsign,
          text: `Tokyo Ground, ${ac.callsign}, parked at Gate ${gNum}. Thank you!`,
          spoken: `Tokyo Ground, ${ac.spokenCallsign}, parked at gate ${speakNumber(gNum)}. Thank you.`,
          jp: `${ac.callsign}、Gate ${gNum} へスポットイン完了（+${bonus} pts）。`,
          voiceSeed: ac.voiceSeed,
        });
      }
      return true;
    }

    const step = Math.min(dist, wp.speed * dt);
    ac.x += (dx / dist) * step;
    ac.z += (dz / dist) * step;

    // 進行方向へ機首を向ける（プッシュバック時は逆向き！）
    const moveAngle = Math.atan2(-dx, -dz);
    const desiredHeading = wp.reverse ? moveAngle + Math.PI : moveAngle;
    ac.heading = lerpAngle(ac.heading, desiredHeading, Math.min(1, dt * 4.5));
    return true;
  }

  _updateAircraft(ac, dt, toRemove) {
    const rw = RUNWAYS[ac.runwayId];
    const dir = this.getFlowSign();
    const rwyHeading = this.getFlowHeading();
    const thresholdZ = -dir * rw.halfLength;

    // ウェイポイント走行中の状態
    if (ac.state === 'PUSHBACK' || ac.state === 'TAXI_OUT' || ac.state === 'TAXI_TO_GATE') {
      this._followWaypoints(ac, dt);
      return;
    }

    if (ac.type === 'ARR') {
      if (ac.state === 'APPROACH' || ac.state === 'FINAL') {
        ac.speed += (ac.targetSpeed - ac.speed) * dt * 1.5;
        ac.z += dir * ac.speed * dt;

        // サイドステップ進入時：隣の滑走路Xへ翼を傾けながら滑らかにシフト
        const dx = rw.x - ac.x;
        if (Math.abs(dx) > 0.3) {
          const lateralSpeed = Math.min(Math.abs(dx) * 1.15, 22);
          ac.x += Math.sign(dx) * lateralSpeed * dt;
          const bankSign = dir === -1 ? -Math.sign(dx) : Math.sign(dx);
          const targetRoll = bankSign * Math.min(0.28, Math.abs(dx) * 0.008);
          ac.roll += (targetRoll - ac.roll) * Math.min(1, dt * 4);
          ac.heading = lerpAngle(ac.heading, rwyHeading + bankSign * 0.14, Math.min(1, dt * 3));
        } else {
          ac.x = rw.x;
          ac.roll += (0 - ac.roll) * Math.min(1, dt * 5);
          ac.heading = lerpAngle(ac.heading, rwyHeading, Math.min(1, dt * 5));
        }

        const distToThreshold = (ac.z - thresholdZ) * -dir;
        if (distToThreshold < 110 && ac.state === 'APPROACH') {
          ac.state = 'FINAL';
          this.radio.playAlert('jet_flyby');
        }

        const targetY = Math.max(1.8, (distToThreshold + 28) * 0.095);
        ac.y += (targetY - ac.y) * Math.min(1, dt * 4);
        ac.altitudeFt = Math.max(0, Math.round(ac.y * 70));
        ac.pitch = -0.04;

        if (distToThreshold <= 16) {
          const occupants = this.getRunwayOccupants(ac.runwayId, ac.id);
          if (!ac.clearedToLand || occupants.length > 0) {
            this.commandGoAround(ac.id, true);
            return;
          }
          ac.state = 'FLARE';
        }
      } else if (ac.state === 'FLARE') {
        ac.z += dir * ac.speed * dt;
        ac.y = Math.max(0, ac.y - dt * 2.5);
        ac.pitch = 0.08;
        ac.altitudeFt = Math.max(0, Math.round(ac.y * 70));

        if (ac.y <= 0.08) {
          ac.y = 0;
          ac.pitch = 0;
          ac.state = 'ROLLOUT';
          this.scene.spawnTouchdownSmoke(ac.x, ac.z);
          this.radio.playAlert('touchdown');

          if (this.getTailwindKnots() > 11) {
            this._penalizeSafety(10, `強い追い風下での着陸！ランウェイチェンジを推奨`);
          }

          const ws = this.wake[ac.runwayId];
          if (!ac.wakeChecked && ws.remaining > 0 && isWakeDangerous(ws.classKey, ac.classKey)) {
            ac.wakeChecked = true;
            this._penalizeSafety(
              14,
              `後方乱気流警告！${ws.sourceCallsign}(${ws.classKey})直後に${ac.callsign}が接地`
            );
            this.radio.playAlert('warning');
          }

          this._triggerWake(ac);
          const exits = this.flowDir === 'NORTH' ? rw.exitsNorth : rw.exitsSouth;
          ac.exitZ = ac.classKey === 'HEAVY' ? exits[1] : exits[0];
        }
      } else if (ac.state === 'ROLLOUT') {
        const twFactor = this.getTailwindKnots() > 8 ? 0.8 : 1.0;
        ac.speed = Math.max(6.5, ac.speed - ac.classSpec.brakeDecel * twFactor * dt);
        ac.z += dir * ac.speed * dt;
        ac.altitudeFt = 0;

        if ((dir === -1 && ac.z <= ac.exitZ) || (dir === 1 && ac.z >= ac.exitZ)) {
          ac.state = 'TAXI_EXIT';
        }
      } else if (ac.state === 'TAXI_EXIT') {
        // 国際線(T3)がA滑走路に着陸した場合は、国内線側ではなくそのまま西側(T3誘導路 X=-124)へ直接離脱！
        const isIntlDirectWest = ac.airline.terminal === 'T3' && ac.runwayId === 'A';
        const targetX = isIntlDirectWest ? -124 : rw.taxiX;
        const dx = targetX - ac.x;
        const step = Math.sign(dx) * Math.min(Math.abs(dx), 10 * dt);
        ac.x += step;
        const desiredH = dx > 0 ? -Math.PI / 2 : Math.PI / 2;
        ac.heading = lerpAngle(ac.heading, desiredH, dt * 4.5);

        if (Math.abs(ac.x - targetX) < 0.8) {
          ac.x = targetX;
          ac.state = 'VACATED_WAIT';
          if (ac.mission === 'CARGO') {
            this.radio.transmit({
              role: 'PILOT',
              sender: ac.callsign,
              text: `Tokyo Ground, ${ac.callsign} Cargo, runway ${ac.runwayName} vacated, request taxi to Cargo Apron.`,
              spoken: `Tokyo Ground, ${ac.spokenCallsign} cargo, runway ${speakRunway(ac.runwayName)} vacated, request taxi to cargo apron.`,
              jp: `${ac.callsign}（貨物便）、滑走路${ac.runwayName}離脱。貨物エプロン（CARGO）へのタキシングを要請。`,
              voiceSeed: ac.voiceSeed,
            });
          } else if (ac.mission === 'MAINT') {
            this.radio.transmit({
              role: 'PILOT',
              sender: ac.callsign,
              text: `Tokyo Ground, ${ac.callsign}, runway ${ac.runwayName} vacated, request taxi to Maintenance Hangar.`,
              spoken: `Tokyo Ground, ${ac.spokenCallsign}, runway ${speakRunway(ac.runwayName)} vacated, request taxi to maintenance hangar.`,
              jp: `${ac.callsign}（整備回送）、滑走路${ac.runwayName}離脱。整備格納庫（MAINT）へのタキシングを要請。`,
              voiceSeed: ac.voiceSeed,
            });
          } else {
            this.radio.transmit({
              role: 'PILOT',
              sender: ac.callsign,
              text: `Tokyo Ground, ${ac.callsign}, runway ${ac.runwayName} vacated, request taxi to gate.`,
              spoken: `Tokyo Ground, ${ac.spokenCallsign}, runway ${speakRunway(ac.runwayName)} vacated, request taxi to gate.`,
              jp: `${ac.callsign}、滑走路${ac.runwayName}を離脱。ゲートへのタキシング許可を要請します。`,
              voiceSeed: ac.voiceSeed,
            });
          }
        }
      } else if (ac.state === 'PARKED_DONE') {
        ac.parkedTimer -= dt;
        if (ac.parkedTimer <= 0) {
          // リアルなターンアラウンド（折り返し運航）：到着機がそのまま新便名の出発機へ転換！
          const nextNum = (Number(ac.flightNumber) % 899) + 101;
          ac.type = 'DEP';
          ac.state = 'AT_GATE';
          ac.flightNumber = String(nextNum);
          ac.iataFlight = `${ac.airline.iata}${nextNum}`;
          ac.callsign = `${ac.airline.code}${nextNum}`;
          ac.spokenCallsign = `${ac.airline.callsign} ${speakNumber(nextNum)}`;
          ac.dest = ac.airline.intl ? randomChoice(DESTINATIONS_INTL) : randomChoice(DESTINATIONS);
          ac.schedTime = new Date(Date.now() + 8 * 60000).toTimeString().slice(0, 5);
          ac.clearedTakeoff = false;
          ac.clearedToLand = false;
          ac.emergency = false;
          ac.wakeChecked = false;
          ac.runwayId = 'D';
          ac.runwayName = this.getRunwayName('D');

          const gLabel = ac.gateId ? ac.gateId.replace('G', '') : '';
          this.radio.transmit({
            role: 'PILOT',
            sender: ac.callsign,
            text: `Tokyo Ground, ${ac.callsign} at ${gLabel}, turnaround complete, request pushback and startup.`,
            spoken: `Tokyo Ground, ${ac.spokenCallsign}, turnaround complete, request pushback and startup.`,
            jp: `${ac.callsign}（折り返し便）、地上作業完了。プッシュバックとエンジン始動を要請します。`,
            voiceSeed: ac.voiceSeed,
          });
        }
      } else if (ac.state === 'GO_AROUND') {
        ac.speed = Math.min(ac.classSpec.vrSpeed, ac.speed + 7 * dt);
        ac.z += dir * ac.speed * dt;
        ac.y += 10 * dt;
        ac.pitch = 0.16;
        ac.altitudeFt = Math.round(ac.y * 70);
        if (Math.abs(ac.z) > 290 || ac.y > 75) {
          ac.state = 'APPROACH';
          ac.runwayName = this.getRunwayName(ac.runwayId);
          ac.z = -dir * 455;
          ac.x = rw.x;
          ac.y = 44;
          ac.heading = rwyHeading;
          ac.pitch = -0.04;
          ac.speed = ac.classSpec.approachSpeed;
          ac.targetSpeed = ac.classSpec.approachSpeed;
          ac.slowed = false;
        }
      }
    } else {
      // ===== 離陸機 (DEP)：A/C平行滑走路 ＋ D滑走路(05海上離陸) 対応 =====
      if (ac.state === 'AT_GATE' || ac.state === 'TAXI_HOLD' || ac.state === 'LINEUP_WAIT') {
        return;
      } else if (ac.state === 'LINING_UP') {
        if (rw.isAngled) {
          const dx = rw.startX - ac.x;
          const dz = rw.startZ - ac.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.6) {
            const step = Math.min(dist, 9.5 * dt);
            ac.x += (dx / dist) * step;
            ac.z += (dz / dist) * step;
            ac.heading = lerpAngle(ac.heading, dist > 3 ? Math.atan2(-dx, -dz) : rw.heading, dt * 4.5);
          } else {
            ac.x = rw.startX;
            ac.z = rw.startZ;
            ac.heading = rw.heading;
            if (ac.clearedTakeoff) this._beginTakeoffRoll(ac);
            else ac.state = 'LINEUP_WAIT';
          }
        } else {
          const dx = rw.x - ac.x;
          const step = Math.sign(dx) * Math.min(Math.abs(dx), 9.5 * dt);
          ac.x += step;
          const targetH = Math.abs(dx) > 4 ? (dx > 0 ? -Math.PI / 2 : Math.PI / 2) : rwyHeading;
          ac.heading = lerpAngle(ac.heading, targetH, dt * 4.2);

          if (Math.abs(dx) <= 0.4) {
            ac.x = rw.x;
            ac.heading = rwyHeading;
            if (ac.clearedTakeoff) {
              this._beginTakeoffRoll(ac);
            } else {
              ac.state = 'LINEUP_WAIT';
            }
          }
        }
      } else if (ac.state === 'ABORT_ROLL') {
        ac.speed = Math.max(0, ac.speed - 14 * dt);
        if (rw.isAngled) {
          ac.x += rw.dirX * ac.speed * dt;
          ac.z += rw.dirZ * ac.speed * dt;
        } else {
          ac.z += dir * ac.speed * dt;
        }
        if (ac.speed <= 0.1) {
          ac.state = 'TAXI_HOLD';
          ac.x = rw.holdX;
          ac.z = rw.isAngled ? rw.holdZ : -dir * 130;
          ac.heading = rw.isAngled ? Math.PI : ac.runwayId === 'A' ? Math.PI / 2 : -Math.PI / 2;
        }
      } else if (ac.state === 'TAKEOFF_ROLL') {
        ac.speed += ac.classSpec.takeoffAccel * dt;
        if (rw.isAngled) {
          ac.x += rw.dirX * ac.speed * dt;
          ac.z += rw.dirZ * ac.speed * dt;
          ac.heading = rw.heading;
        } else {
          ac.z += dir * ac.speed * dt;
        }

        if (ac.speed >= ac.classSpec.vrSpeed) {
          ac.state = 'CLIMB';
          this._triggerWake(ac);
          this.score += ac.classSpec.score;
          this.handledCount += 1;
          this.stats.totalDep += 1;
          if (this.stats.byAirline[ac.airline.code]) this.stats.byAirline[ac.airline.code].dep += 1;
          if (this.stats.byClass[ac.classKey] !== undefined) this.stats.byClass[ac.classKey] += 1;
          this.radio.playAlert('success');
          this.radio.transmit({
            role: 'TOWER',
            sender: 'TOKYO TWR',
            text: `${ac.callsign}, contact Tokyo Departure, good day.`,
            spoken: `${ac.spokenCallsign}, contact Tokyo Departure, good day.`,
            jp: `${ac.callsign}、東京ディパーチャーへ移管。良いフライトを。`,
          });
        }
      } else if (ac.state === 'CLIMB') {
        ac.speed = Math.min(ac.classSpec.vrSpeed * 1.35, ac.speed + 4 * dt);
        if (rw.isAngled) {
          ac.x += rw.dirX * ac.speed * dt;
          ac.z += rw.dirZ * ac.speed * dt;
        } else {
          ac.z += dir * ac.speed * dt;
        }
        ac.y += 10.5 * dt;
        ac.pitch = 0.18;
        ac.altitudeFt = Math.round(ac.y * 70);
        if (Math.hypot(ac.x, ac.z) > 420 || ac.y > 95) {
          toRemove.push(ac.id);
        }
      }
    }
  }
}
