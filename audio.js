// リアル航空無線 (ATC Radio) & 環境・警告サウンドエンジン
// Web Speech API + Web Audio API による無線PTT・スケルチ・フォネティック発音

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];

export function speakNumber(numStr) {
  return String(numStr)
    .split('')
    .map((ch) => (ch >= '0' && ch <= '9' ? DIGIT_WORDS[Number(ch)] : ch))
    .join(' ');
}

export function speakRunway(rwy) {
  if (rwy === '34L') return 'three four left';
  if (rwy === '34R') return 'three four right';
  if (rwy === '16R') return 'one six right';
  if (rwy === '16L') return 'one six left';
  if (rwy === '05') return 'zero five';
  if (rwy === '23') return 'two three';
  return speakNumber(rwy);
}

export function speakWind(heading, knots) {
  const h = String(Math.round(heading / 10) * 10).padStart(3, '0');
  const k = String(Math.round(knots));
  return `wind ${speakNumber(h)} at ${speakNumber(k)}`;
}

export class ATCRadio {
  constructor(onLogCallback) {
    this.onLog = onLogCallback;
    this.ctx = null;
    this.enabled = true;
    this.voiceEnabled = true;
    this.queue = [];
    this.isSpeaking = false;
    this.voices = [];
    this.activeCarrier = null;
    this.ambientNoise = null;
    this.ambientTimer = null;
    this.lastTransmitTime = 0;

    if ('speechSynthesis' in window) {
      const loadVoices = () => {
        const all = window.speechSynthesis.getVoices();
        this.voices = all.filter((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
        if (this.voices.length === 0) this.voices = all;
      };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }

  initAudio() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  setMuted(muted) {
    this.enabled = !muted;
    if (muted) {
      this.stopAll();
      this.stopAmbientRadio();
    } else {
      this.startAmbientRadio();
    }
  }

  // 常時の極小VHF無線ノイズ＆羽田周辺の環境ATC交信を開始
  startAmbientRadio() {
    if (!this.enabled) return;
    this.initAudio();

    // 極小のVHFバックグラウンド静寂ノイズ（ラジオ受信中感）
    if (this.ctx && !this.ambientNoise) {
      const bufSize = this.ctx.sampleRate * 3;
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        d[i] = (Math.random() * 2 - 1) * 0.14;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1500;
      bp.Q.value = 1.0;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.011;

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.ctx.destination);
      src.start();
      this.ambientNoise = { src, gain };
    }

    if (this.ambientTimer) clearInterval(this.ambientTimer);
    this.ambientTimer = setInterval(() => {
      if (!this.enabled || this.isSpeaking || this.queue.length > 0) return;
      const now = performance.now();
      // 他の交信が7秒以上途切れていたら羽田周辺の環境ATCを流す
      if (now - this.lastTransmitTime > 7500) {
        this._playAmbientChatter();
      }
    }, 3200);
  }

  stopAmbientRadio() {
    if (this.ambientTimer) {
      clearInterval(this.ambientTimer);
      this.ambientTimer = null;
    }
    if (this.ambientNoise) {
      try {
        this.ambientNoise.src.stop();
      } catch (_) {
        // ignore
      }
      this.ambientNoise = null;
    }
  }

  _playAmbientChatter() {
    const chatterPool = [
      {
        role: 'AMBIENT',
        sender: 'TOKYO DEP',
        text: 'All Nippon 65, radar contact, climb and maintain flight level one six zero.',
        spoken: 'All Nippon six five, radar contact, climb and maintain flight level one six zero.',
        jp: '[周辺交信] ANA65、レーダー捕捉。フライトレベル160まで上昇せよ。',
      },
      {
        role: 'AMBIENT',
        sender: 'JAL118',
        text: 'Tokyo Approach, Japan Air 118, descending to six thousand, information Bravo.',
        spoken: 'Tokyo Approach, Japan Air one one eight, descending to six thousand, information Bravo.',
        jp: '[周辺交信] JAL118、高度6000ftへ降下中、ATIS情報ブラボー受領済。',
      },
      {
        role: 'AMBIENT',
        sender: 'TOKYO APP',
        text: 'Skymark 514, turn left heading zero niner zero, reduce speed to one eight zero knots.',
        spoken: 'Skymark five one four, turn left heading zero niner zero, reduce speed to one eight zero knots.',
        jp: '[周辺交信] SKY514、左旋回方位090、速度180ノットへ減速せよ。',
      },
      {
        role: 'AMBIENT',
        sender: 'TOKYO CTL',
        text: 'United 78, proceed direct Oshima, maintain flight level two four zero.',
        spoken: 'United seven eight, proceed direct Oshima, maintain flight level two four zero.',
        jp: '[周辺交信] UAL78、大島へ直行せよ。フライトレベル240を維持。',
      },
      {
        role: 'AMBIENT',
        sender: 'TOKYO ATIS',
        text: 'Haneda QNH two niner niner two, visibility one zero kilometers, few clouds at four thousand.',
        spoken: 'Haneda Q N H two niner niner two, visibility one zero kilometers, few clouds at four thousand.',
        jp: '[周辺交信] 羽田気圧29.92、視程10km、高度4000ftに雲少量。',
      },
      {
        role: 'AMBIENT',
        sender: 'ANA842',
        text: 'Tokyo Departure, All Nippon 842, passing three thousand for one zero thousand.',
        spoken: 'Tokyo Departure, All Nippon eight four two, passing three thousand for one zero thousand.',
        jp: '[周辺交信] ANA842、3000ft通過、10000ftへ上昇中。',
      },
      {
        role: 'AMBIENT',
        sender: 'TOKYO APP',
        text: 'Starflyer 44, cleared ILS approach, report established on localizer.',
        spoken: 'Starflyer four four, cleared I L S approach, report established on localizer.',
        jp: '[周辺交信] SFJ44、ILS進入許可。ローカライザー捕捉時に報告せよ。',
      },
    ];
    const item = chatterPool[Math.floor(Math.random() * chatterPool.length)];
    item.voiceSeed = Math.floor(Math.random() * 50) + 10;
    this.transmit(item);
  }

  stopAll() {
    this.queue = [];
    this.isSpeaking = false;
    this._stopCarrier();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  // PTT（マイク押下・離し）＆無線スケルチノイズ合成
  playSquelch(type = 'start') {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = type === 'start' ? 0.055 : 0.11;

    // ホワイトノイズ生成
    const bufferSize = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (type === 'start' ? 0.45 : 0.6);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    // 航空無線特有のVHF帯域フィルタ (300Hz - 2800Hz)
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = type === 'start' ? 1750 : 1450;
    bp.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(type === 'start' ? 0.14 : 0.18, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + dur);

    // マイクスイッチのクリック音
    const osc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(type === 'start' ? 980 : 620, now);
    clickGain.gain.setValueAtTime(0.07, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);
    osc.connect(clickGain);
    clickGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.025);
  }

  // 交信中の微弱なVHFバックグラウンドキャリアノイズ
  _startCarrier() {
    if (!this.enabled || !this.ctx) return;
    this._stopCarrier();

    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.25;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1600;
    bp.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.032;

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();
    this.activeCarrier = { src, gain };
  }

  _stopCarrier() {
    if (this.activeCarrier) {
      try {
        this.activeCarrier.src.stop();
      } catch (_) {
        // ignore
      }
      this.activeCarrier = null;
    }
  }

  // 各種管制卓アラーム音
  playAlert(kind = 'info') {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (kind === 'emergency') {
      // MAYDAY 2音緊急チャイム
      [0, 0.22, 0.44].forEach((offset) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(880, now + offset);
        osc.frequency.setValueAtTime(660, now + offset + 0.1);
        g.gain.setValueAtTime(0.09, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.19);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.2);
      });
    } else if (kind === 'warning') {
      // セパレーション／乱気流警告ビープ
      [0, 0.14].forEach((offset) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(1180, now + offset);
        g.gain.setValueAtTime(0.06, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.11);
      });
    } else if (kind === 'touchdown') {
      // 接地時のタイヤスキール＋逆噴射（リバーススラスト）轟音
      const dur = 3.2;
      const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.08 * white) / 1.08;
        d[i] = last * 3.2 + white * 0.28;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(950, now);
      lp.frequency.exponentialRampToValueAtTime(260, now + dur);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.18);
      g.gain.exponentialRampToValueAtTime(0.002, now + dur);

      src.connect(lp);
      lp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now);
    } else if (kind === 'jet_takeoff') {
      // 離陸滑走：タービン・スプールアップ（キーン）＋低域ジェット轟音（ゴォォォ）
      const dur = 5.4;
      const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.06 * w) / 1.06;
        d[i] = last * 3.8 + w * 0.25;
      }
      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = buf;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'lowpass';
      bp.frequency.setValueAtTime(240, now);
      bp.frequency.exponentialRampToValueAtTime(1150, now + 2.4);
      bp.frequency.exponentialRampToValueAtTime(320, now + dur);

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.005, now);
      ng.gain.linearRampToValueAtTime(0.24, now + 2.1);
      ng.gain.exponentialRampToValueAtTime(0.002, now + dur);

      noiseSrc.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      noiseSrc.start(now);

      // ジェットタービンファンの高周波スプール音
      const turbine = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      turbine.type = 'sine';
      turbine.frequency.setValueAtTime(420, now);
      turbine.frequency.exponentialRampToValueAtTime(1480, now + 2.6);
      turbine.frequency.exponentialRampToValueAtTime(980, now + dur);

      tg.gain.setValueAtTime(0.001, now);
      tg.gain.linearRampToValueAtTime(0.032, now + 1.8);
      tg.gain.exponentialRampToValueAtTime(0.001, now + dur);

      turbine.connect(tg);
      tg.connect(this.ctx.destination);
      turbine.start(now);
      turbine.stop(now + dur);
    } else if (kind === 'jet_flyby') {
      // アプローチ進入機の低空通過ジェット音
      const dur = 2.6;
      const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        last = (last + 0.07 * (Math.random() * 2 - 1)) / 1.07;
        d[i] = last * 3.0;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(550, now);
      lp.frequency.exponentialRampToValueAtTime(180, now + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.005, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.9);
      g.gain.exponentialRampToValueAtTime(0.002, now + dur);
      src.connect(lp);
      lp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now);
    } else if (kind === 'success') {
      // 離着陸完了の控えめな管制卓チャイム
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.setValueAtTime(988, now + 0.07);
      g.gain.setValueAtTime(0.05, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    }
  }

  /**
   * 無線メッセージをキューに追加して再生＆ログ出力
   * @param {object} msg
   * @param {'TOWER'|'PILOT'|'EMERGENCY'|'SYSTEM'} msg.role
   * @param {string} msg.sender - 表示名 (e.g. 'TOKYO TWR', 'ANA241')
   * @param {string} msg.text - 画面表示用の英語ATCテキスト
   * @param {string} [msg.spoken] - 音声読み上げ用フォネティック変換済みテキスト
   * @param {string} [msg.jp] - 日本語訳
   * @param {number} [msg.voiceSeed] - パイロットごとの声質バリエーション
   * @param {boolean} [msg.priority] - 緊急割り込み
   */
  transmit(msg) {
    this.lastTransmitTime = performance.now();
    if (this.onLog) {
      this.onLog(msg);
    }
    if (!this.enabled || !this.voiceEnabled || !('speechSynthesis' in window)) {
      if (this.enabled && this.ctx) this.playSquelch('end');
      return;
    }

    if (msg.priority) {
      window.speechSynthesis.cancel();
      this._stopCarrier();
      this.isSpeaking = false;
      this.queue.unshift(msg);
    } else {
      // キューが溜まりすぎないように古い通常発話を間引く
      if (this.queue.length >= 4) {
        this.queue.shift();
      }
      this.queue.push(msg);
    }

    this._processQueue();
  }

  _processQueue() {
    if (this.isSpeaking || this.queue.length === 0) return;
    const msg = this.queue.shift();
    this.isSpeaking = true;

    const utter = new SpeechSynthesisUtterance(msg.spoken || msg.text);
    utter.lang = 'en-US';

    if (this.voices.length > 0) {
      if (msg.role === 'TOWER') {
        utter.voice = this.voices[0];
        utter.pitch = 0.96;
        utter.rate = 1.16;
      } else {
        const idx = Math.abs(msg.voiceSeed || 1) % this.voices.length;
        utter.voice = this.voices[idx];
        utter.pitch = 0.85 + ((Math.abs(msg.voiceSeed || 3) % 5) * 0.08);
        utter.rate = msg.role === 'EMERGENCY' ? 1.24 : 1.12;
      }
    } else {
      utter.rate = 1.15;
    }

    utter.volume = msg.role === 'AMBIENT' ? 0.58 : 0.92;

    const finish = () => {
      this._stopCarrier();
      this.playSquelch('end');
      this.isSpeaking = false;
      setTimeout(() => this._processQueue(), 120);
    };

    utter.onstart = () => {
      this.playSquelch('start');
      this._startCarrier();
    };
    utter.onend = finish;
    utter.onerror = finish;

    // ブラウザによっては onend が稀に発火しない対策のセーフティタイマー
    const maxMs = Math.max(2800, (msg.spoken || msg.text).length * 95);
    const guard = setTimeout(() => {
      if (this.isSpeaking) {
        window.speechSynthesis.cancel();
        finish();
      }
    }, maxMs);

    const origOnEnd = utter.onend;
    utter.onend = () => {
      clearTimeout(guard);
      origOnEnd();
    };
    utter.onerror = () => {
      clearTimeout(guard);
      origOnEnd();
    };

    window.speechSynthesis.speak(utter);
  }
}
