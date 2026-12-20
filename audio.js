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

  // 交信中のリアルなVHF無線キャリアノイズ＋静電気クラックル（鮮明すぎるデジタル音声感を消す）
  _startCarrier() {
    if (!this.enabled || !this.ctx) return;
    this._stopCarrier();

    const bufferSize = this.ctx.sampleRate * 3;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      // 通常ホワイトノイズ + ランダムなVHF静電気パチパチ(クラックル)
      const base = (Math.random() * 2 - 1) * 0.35;
      const crackle = Math.random() < 0.0025 ? (Math.random() * 2 - 1) * 1.6 : 0;
      data[i] = Math.max(-1, Math.min(1, base + crackle));
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    // VHF帯域 (500Hz - 2400Hz) の狭帯域フィルタ
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1380;
    bp.Q.value = 1.9;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.085;

    // 微弱なAM無線キャリアビート（コクピット/送信機の微かな唸り）
    const hum = this.ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 185;
    const humBp = this.ctx.createBiquadFilter();
    humBp.type = 'bandpass';
    humBp.frequency.value = 920;
    humBp.Q.value = 4.0;
    const humGain = this.ctx.createGain();
    humGain.gain.value = 0.012;

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);

    hum.connect(humBp);
    humBp.connect(humGain);
    humGain.connect(this.ctx.destination);

    src.start();
    hum.start();
    this.activeCarrier = { src, hum, gain };
  }

  _stopCarrier() {
    if (this.activeCarrier) {
      try {
        this.activeCarrier.src.stop();
        if (this.activeCarrier.hum) this.activeCarrier.hum.stop();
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
      // 接地衝撃 + 荒々しい逆噴射（リバーススラスト：重低音＋中域ジェット轟音）
      const dur = 4.0;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b0 = 0, b1 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.96 * b0 + 0.04 * w;
        b1 = 0.85 * b1 + 0.15 * w;
        d[i] = Math.max(-1, Math.min(1, b0 * 4.5 + b1 * 2.2 + w * 0.22));
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      // 重低音ランブル
      const subLp = this.ctx.createBiquadFilter();
      subLp.type = 'lowpass';
      subLp.frequency.setValueAtTime(190, now);
      const subG = this.ctx.createGain();
      subG.gain.setValueAtTime(0.01, now);
      subG.gain.linearRampToValueAtTime(0.38, now + 0.25);
      subG.gain.exponentialRampToValueAtTime(0.003, now + dur);

      // 中域リバースブラスト（ゴォォォッ！）
      const midBp = this.ctx.createBiquadFilter();
      midBp.type = 'bandpass';
      midBp.frequency.setValueAtTime(780, now + 0.15);
      midBp.frequency.exponentialRampToValueAtTime(240, now + dur);
      midBp.Q.value = 0.85;
      const midG = this.ctx.createGain();
      midG.gain.setValueAtTime(0.005, now);
      midG.gain.linearRampToValueAtTime(0.32, now + 0.35);
      midG.gain.exponentialRampToValueAtTime(0.002, now + dur);

      src.connect(subLp); subLp.connect(subG); subG.connect(this.ctx.destination);
      src.connect(midBp); midBp.connect(midG); midG.connect(this.ctx.destination);
      src.start(now);
    } else if (kind === 'jet_takeoff') {
      // リアル多層ジェット離陸音：重低音ランブル + ジェットブラスト + 2重タービンファン・スプールアップ
      const dur = 6.8;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b0 = 0, b1 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.975 * b0 + 0.025 * w; // 重低音ブラウン
        b1 = 0.88 * b1 + 0.12 * w;   // 中域ピンク
        d[i] = Math.max(-1, Math.min(1, b0 * 5.2 + b1 * 2.4 + w * 0.22));
      }
      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = buf;

      // レイヤー1: お腹に響くジェット重低音 (60-200Hz)
      const lowFilter = this.ctx.createBiquadFilter();
      lowFilter.type = 'lowpass';
      lowFilter.frequency.setValueAtTime(110, now);
      lowFilter.frequency.exponentialRampToValueAtTime(260, now + 3.0);
      lowFilter.frequency.exponentialRampToValueAtTime(120, now + dur);
      const lowGain = this.ctx.createGain();
      lowGain.gain.setValueAtTime(0.01, now);
      lowGain.gain.linearRampToValueAtTime(0.42, now + 2.4);
      lowGain.gain.exponentialRampToValueAtTime(0.004, now + dur);

      // レイヤー2: 空気を切り裂くジェットブラスト (300-1800Hz)
      const blastFilter = this.ctx.createBiquadFilter();
      blastFilter.type = 'bandpass';
      blastFilter.frequency.setValueAtTime(260, now);
      blastFilter.frequency.exponentialRampToValueAtTime(1350, now + 3.2);
      blastFilter.frequency.exponentialRampToValueAtTime(340, now + dur);
      blastFilter.Q.value = 0.7;
      const blastGain = this.ctx.createGain();
      blastGain.gain.setValueAtTime(0.005, now);
      blastGain.gain.linearRampToValueAtTime(0.32, now + 2.8);
      blastGain.gain.exponentialRampToValueAtTime(0.002, now + dur);

      noiseSrc.connect(lowFilter); lowFilter.connect(lowGain); lowGain.connect(this.ctx.destination);
      noiseSrc.connect(blastFilter); blastFilter.connect(blastGain); blastGain.connect(this.ctx.destination);
      noiseSrc.start(now);

      // レイヤー3: 2重デチューン・タービンファン・スプールアップ（キィィィン…フォォォン！）
      [1.0, 1.018].forEach((ratio) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(310 * ratio, now);
        osc.frequency.exponentialRampToValueAtTime(1560 * ratio, now + 3.1);
        osc.frequency.exponentialRampToValueAtTime(860 * ratio, now + dur);

        const tBp = this.ctx.createBiquadFilter();
        tBp.type = 'bandpass';
        tBp.frequency.setValueAtTime(600, now);
        tBp.frequency.exponentialRampToValueAtTime(1900, now + 3.1);
        tBp.Q.value = 4.2;

        const tg = this.ctx.createGain();
        tg.gain.setValueAtTime(0.001, now);
        tg.gain.linearRampToValueAtTime(0.036, now + 2.3);
        tg.gain.exponentialRampToValueAtTime(0.001, now + dur);

        osc.connect(tBp); tBp.connect(tg); tg.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + dur);
      });
    } else if (kind === 'jet_flyby') {
      // アプローチ進入機の低空通過ジェット音（ドップラー風の減衰）
      const dur = 3.2;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = 0.93 * last + 0.07 * (Math.random() * 2 - 1);
        d[i] = last * 4.2;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(680, now);
      lp.frequency.exponentialRampToValueAtTime(170, now + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.005, now);
      g.gain.linearRampToValueAtTime(0.2, now + 1.1);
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
        utter.pitch = 0.88;
        utter.rate = 1.28; // 本物の管制官らしい引き締まった早口テンポ
      } else {
        const idx = Math.abs(msg.voiceSeed || 1) % this.voices.length;
        utter.voice = this.voices[idx];
        utter.pitch = 0.78 + ((Math.abs(msg.voiceSeed || 3) % 6) * 0.09);
        utter.rate = msg.role === 'EMERGENCY' ? 1.34 : 1.24;
      }
    } else {
      utter.rate = 1.25;
    }

    utter.volume = msg.role === 'AMBIENT' ? 0.52 : 0.82;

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
