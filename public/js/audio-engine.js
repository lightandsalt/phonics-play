/**
 * Verified Audio Engine for Phonics Play.
 * - Authoritative learning audio comes ONLY from verified MP3s in audio/manifest.json.
 * - Primary playback: Web Audio API (with LRU buffer cache <= 64 items for iPad memory safety).
 * - Secondary playback (same verified MP3 file): HTML5 <audio> fallback.
 * - Sync unlockSync() must be called before any await inside user pointer/click handlers for iPad Safari.
 * - Parent-only browser speechSynthesis preview is strictly opt-in and never treated as verified audio.
 */

const MAX_CACHE_BUFFERS = 64;

class PhonicsAudioEngine {
  constructor() {
    this.manifest = { version: 2, dataVersion: null, voice: null, generatedAt: null, files: {} };
    this.manifestLoaded = false;
    this.manifestError = false;
    this.audioContext = null;
    this.bufferCache = new Map();
    this.pendingDecodes = new Map();
    this.activeSources = new Set();
    this.activeHtmlAudio = null;
    this.activeTimers = new Set();
    this.cancelResolvers = new Set(); // settle playback promises that cancelAll() cuts short
    this.generationId = 0;
    this.sfxEnabled = true;
    this.speechVoice = null;
    this._bindSpeechVoices();
  }

  _bindSpeechVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      const enUs = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('en-us'));
      const enAny = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
      const pool = enUs.length ? enUs : enAny;
      const preferred = pool.find((v) =>
        /google us english|samantha|jenny|aria|natural|ava|allison/i.test(v.name)
      );
      this.speechVoice = preferred || pool[0] || null;
    };
    pick();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', pick);
    }
  }

  async loadManifest() {
    // One failed request must not switch every sound off until the next reload: try three times, a little
    // later each time, and never wait on one request for more than a few seconds. (When the manifest never
    // arrives the settings say so and offer "다시 시도".)
    let loaded = false;
    for (const wait of [0, 500, 1000]) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch('./audio/manifest.json', { cache: 'no-store', signal: controller.signal });
        if (res.ok) {
          const data = await res.json();
          if (data && typeof data === 'object' && data.files && typeof data.files === 'object') {
            this.manifest = data;
            loaded = true;
            break;
          }
        }
      } catch {
        // try again
      } finally {
        clearTimeout(timer);
      }
    }
    this.manifestError = !loaded;
    this.manifestLoaded = true;
    return this.getStatus();
  }

  getStatus() {
    const entries = Object.values(this.manifest?.files || {});
    const verifiedCount = entries.filter((e) => e && e.path).length;
    return {
      manifestLoaded: this.manifestLoaded,
      manifestError: Boolean(this.manifestError),
      verifiedCount,
      provider: this.manifest?.provider || null,
      voice: this.manifest?.voice || null,
      speechVoiceName: this.speechVoice?.name || null
    };
  }

  getVerifiedKeySet() {
    const keys = new Set();
    for (const [key, entry] of Object.entries(this.manifest?.files || {})) {
      if (entry && entry.path) keys.add(key);
    }
    return keys;
  }

  hasVerifiedAudio(assetKey) {
    return Boolean(this.manifest?.files?.[assetKey]?.path);
  }

  getAssetEntry(assetKey) {
    return this.manifest?.files?.[assetKey] || null;
  }

  /**
   * Must be invoked synchronously at the very top of a user click/pointer handler before any await.
   */
  unlockSync() {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
      if (!this.audioContext || this.audioContext.state === 'closed') {
        this.audioContext = new Ctx();
      }
      // "suspended" before the first tap; iOS also reports "interrupted" (a call, Siri): anything not
      // running is asked to run again
      if (this.audioContext.state !== 'running') {
        this.audioContext.resume().catch(() => {});
      }
    } catch {
      return null;
    }
    return this.audioContext;
  }

  cancelAll() {
    this.generationId += 1;

    for (const timer of this.activeTimers) {
      clearTimeout(timer);
    }
    this.activeTimers.clear();

    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.activeSources.clear();

    if (this.activeHtmlAudio) {
      try {
        this.activeHtmlAudio.onended = null;
        this.activeHtmlAudio.onerror = null;
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.src = '';
      } catch {
        // Ignore cleanup errors
      }
      this.activeHtmlAudio = null;
    }

    // Settle every playback promise that was waiting for a sound that has just been cut off,
    // so callers can always clear their "playing" highlight.
    const pending = [...this.cancelResolvers];
    this.cancelResolvers.clear();
    for (const settle of pending) {
      try {
        settle();
      } catch {
        // Ignore
      }
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  _waitMs(ms, gen) {
    return new Promise((resolve) => {
      const settle = (value) => {
        clearTimeout(id);
        this.activeTimers.delete(id);
        this.cancelResolvers.delete(settle);
        resolve(value);
      };
      const id = setTimeout(() => settle(gen === this.generationId), ms);
      this.activeTimers.add(id);
      this.cancelResolvers.add(() => settle(false));
    });
  }

  _getCacheBuffer(cacheKey) {
    if (!this.bufferCache.has(cacheKey)) return null;
    const val = this.bufferCache.get(cacheKey);
    // Refresh LRU recency
    this.bufferCache.delete(cacheKey);
    this.bufferCache.set(cacheKey, val);
    return val;
  }

  _setCacheBuffer(cacheKey, buffer) {
    if (this.bufferCache.has(cacheKey)) {
      this.bufferCache.delete(cacheKey);
    }
    this.bufferCache.set(cacheKey, buffer);
    while (this.bufferCache.size > MAX_CACHE_BUFFERS) {
      const oldestKey = this.bufferCache.keys().next().value;
      this.bufferCache.delete(oldestKey);
    }
  }

  async _fetchDecodeAudio(assetPath) {
    const cached = this._getCacheBuffer(assetPath);
    if (cached) return cached;
    // taps in quick succession on a clip that is not in the cache yet share one download and one decode
    const inFlight = this.pendingDecodes.get(assetPath);
    if (inFlight) return inFlight;

    const job = (async () => {
      const ctx = this.audioContext || this.unlockSync();
      if (!ctx) throw new Error('AudioContext unavailable');

      const res = await fetch(`./${assetPath.replace(/^\/+/, '')}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arrayBuf = await res.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrayBuf);
      this._setCacheBuffer(assetPath, audioBuf);
      return audioBuf;
    })().finally(() => {
      this.pendingDecodes.delete(assetPath);
    });
    this.pendingDecodes.set(assetPath, job);
    return job;
  }

  /**
   * Where the sound of a decoded clip is, and how much to lift it. The clips carry a long silence
   * before and after the sound (about 0.2 s and 1.2 s of a 1.9 s file), and the quiet consonants
   * (th, v, f) were synthesised about 30 dB softer than the rest. Playing only the sound — from 15 ms
   * before its first audible sample to 100 ms after its last — makes a tap answer at once and lets the
   * "speaking" mark end with the sound. The lift brings every clip's peak up to −6 dBFS, at most +30 dB:
   * the noise in the quietest files is more than 50 dB under their own peak (measured 2026-11-30), so
   * th, v and f end near the loud clips instead of 15–20 dB under them. (It does not change what was
   * said: the clipped consonants with an added "eu" vowel need new clips.)
   */
  static soundRange(audioBuf) {
    const data = audioBuf.getChannelData(0);
    const rate = audioBuf.sampleRate;
    let peak = 0;
    for (let i = 0; i < data.length; i += 1) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
    if (peak <= 1e-4) return null; // a silent clip: play it as it is
    // 40 dB under the clip's own peak, but never lower than −55 dBFS: the files carry a faint encoder
    // bed (about −58 to −75 dBFS from 0.75 s on) that must not count as sound — above all in the softest
    // clips (th, v), whose own peak is only around −40 dBFS
    const threshold = Math.max(peak * 0.01, 0.0018);
    let first = -1;
    let last = -1;
    for (let i = 0; i < data.length; i += 1) {
      if (Math.abs(data[i]) > threshold) {
        if (first < 0) first = i;
        last = i;
      }
    }
    const start = Math.max(0, first - Math.round(rate * 0.015));
    const peakDb = 20 * Math.log10(peak);
    const liftDb = Math.min(30, Math.max(0, -6 - peakDb));
    // 100 ms of air after the sound — but not for a clip that is lifted a lot: the faint bed of the file
    // would be lifted with it and be heard as a short hiss after th, v, f (35 ms is under the fade-out)
    const end = Math.min(data.length, last + Math.round(rate * (liftDb > 10 ? 0.035 : 0.1)));
    return { offset: start / rate, duration: (end - start) / rate, gain: Math.pow(10, liftDb / 20) };
  }

  _playBuffer(audioBuf, gen) {
    return new Promise((resolve, reject) => {
      if (gen !== this.generationId) {
        resolve({ ok: false, reason: 'cancelled' });
        return;
      }
      const ctx = this.audioContext;
      if (!ctx) {
        reject(new Error('AudioContext unavailable'));
        return;
      }
      try {
        const sound = PhonicsAudioEngine.soundRange(audioBuf);
        const source = ctx.createBufferSource();
        source.buffer = audioBuf;
        if (sound) {
          // the sound only, lifted as needed, with short fades so nothing clicks
          const gain = ctx.createGain();
          source.connect(gain);
          gain.connect(ctx.destination);
          const t0 = ctx.currentTime + 0.005;
          const endAt = t0 + sound.duration;
          gain.gain.setValueAtTime(0, t0);
          gain.gain.linearRampToValueAtTime(sound.gain, t0 + 0.008);
          gain.gain.setValueAtTime(sound.gain, Math.max(t0 + 0.008, endAt - 0.04));
          gain.gain.linearRampToValueAtTime(0, endAt);
          source.start(t0, sound.offset, sound.duration);
        } else {
          source.connect(ctx.destination);
          source.start(0);
        }
        this.activeSources.add(source);
        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          this.activeSources.delete(source);
          this.cancelResolvers.delete(onCancel);
          resolve(result);
        };
        const onCancel = () => finish({ ok: false, reason: 'cancelled' });
        this.cancelResolvers.add(onCancel);
        source.onended = () => {
          finish(gen === this.generationId ? { ok: true, mode: 'webaudio' } : { ok: false, reason: 'cancelled' });
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  _playHtmlAudio(assetPath, gen, playbackRate = 1.0, sound = null) {
    return new Promise((resolve) => {
      if (gen !== this.generationId) {
        resolve({ ok: false, reason: 'cancelled' });
        return;
      }
      try {
        const audio = new Audio(`./${assetPath.replace(/^\/+/, '')}`);
        audio.preload = 'auto';
        if (playbackRate !== 1.0) {
          audio.playbackRate = playbackRate;
          if ('preservesPitch' in audio) audio.preservesPitch = true;
          if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
        }
        this.activeHtmlAudio = audio;
        let settled = false;
        let endTimer = null;
        const liftNodes = [];
        const finish = (ok, reason) => {
          if (settled) return;
          settled = true;
          if (endTimer) {
            clearTimeout(endTimer);
            this.activeTimers.delete(endTimer);
          }
          for (const node of liftNodes) {
            try {
              node.disconnect();
            } catch {
              // ignore
            }
          }
          liftNodes.length = 0;
          if (this.activeHtmlAudio === audio) {
            this.activeHtmlAudio = null;
          }
          this.cancelResolvers.delete(onCancel);
          resolve(ok ? { ok: true, mode: 'htmlaudio' } : { ok: false, reason });
        };
        const onCancel = () => finish(false, 'cancelled');
        this.cancelResolvers.add(onCancel);
        if (sound) {
          // only the sound of the clip, as in the Web Audio way: begin where it begins, stop when it ends
          const seek = () => {
            if (settled || !Number.isFinite(audio.duration)) return;
            try {
              audio.currentTime = Math.min(sound.offset, Math.max(0, audio.duration - 0.05));
            } catch {
              // ignore
            }
          };
          if (audio.readyState >= 1) seek();
          else audio.addEventListener('loadedmetadata', seek, { once: true });
          audio.onplaying = () => {
            if (settled || endTimer) return;
            endTimer = setTimeout(() => finish(true), (sound.duration / playbackRate) * 1000 + 80);
            this.activeTimers.add(endTimer);
          };
        }
        if (sound && sound.gain > 1.01) {
          // the same lift as the Web Audio way: the element keeps its own (slower) speed and pitch, and plays
          // through a gain — the quiet consonants were 30 dB under everything else in the slow way too
          try {
            const ctx = this.audioContext || this.unlockSync();
            if (ctx && typeof ctx.createMediaElementSource === 'function') {
              const source = ctx.createMediaElementSource(audio);
              const gain = ctx.createGain();
              gain.gain.value = sound.gain;
              source.connect(gain);
              gain.connect(ctx.destination);
              liftNodes.push(source, gain);
            }
          } catch {
            // the element plays on its own
          }
        }
        audio.onended = () => finish(gen === this.generationId, 'cancelled');
        audio.onerror = () => finish(false, 'failed');
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => finish(false, 'failed'));
        }
      } catch {
        resolve({ ok: false, reason: 'failed' });
      }
    });
  }

  async _playAssetWithGen(assetKey, gen, { slow = false } = {}) {
    if (gen !== this.generationId) return { ok: false, reason: 'cancelled' };

    const slowEntry = slow
      ? (this.getAssetEntry(`${assetKey}:slow`) || this.getAssetEntry(`slow:${assetKey}`))
      : null;
    const entry = slowEntry || this.getAssetEntry(assetKey);
    if (!entry || !entry.path) {
      return { ok: false, reason: 'missing' };
    }

    // If slow playback requested without dedicated slow file, use HTML5 <audio> pitch-preserving rate.
    // The clip is decoded once all the same, to know where its sound is: the slow way plays only that part too
    // (it used to play the whole 1.9 s file, silence included).
    if (slow && !slowEntry) {
      let sound = null;
      try {
        sound = PhonicsAudioEngine.soundRange(await this._fetchDecodeAudio(entry.path));
      } catch {
        // no range known: the whole file is played
      }
      if (gen !== this.generationId) return { ok: false, reason: 'cancelled' };
      return this._playHtmlAudio(entry.path, gen, 0.78, sound);
    }

    try {
      const buffer = await this._fetchDecodeAudio(entry.path);
      if (gen !== this.generationId) return { ok: false, reason: 'cancelled' };
      return await this._playBuffer(buffer, gen);
    } catch {
      if (gen !== this.generationId) return { ok: false, reason: 'cancelled' };
      return this._playHtmlAudio(entry.path, gen, 1.0);
    }
  }

  async playVerifiedAsset(assetKey, { slow = false } = {}) {
    this.unlockSync();
    this.cancelAll();
    const gen = this.generationId;
    return this._playAssetWithGen(assetKey, gen, { slow });
  }

  async playStepBlend(card, { onStep } = {}) {
    this.unlockSync();
    this.cancelAll();
    const gen = this.generationId;
    const keys = [card.audioAssets.onset, card.audioAssets.rime, card.audioAssets.blend];
    if (keys.some((k) => !this.hasVerifiedAudio(k))) {
      return { ok: false, reason: 'missing' };
    }

    const emitStep = (step) => {
      if (typeof onStep === 'function' && gen === this.generationId) {
        onStep(step);
      }
    };

    emitStep('onset');
    const r1 = await this._playAssetWithGen(card.audioAssets.onset, gen);
    if (!r1.ok) { emitStep(null); return r1; }

    if (!(await this._waitMs(260, gen))) { emitStep(null); return { ok: false, reason: 'cancelled' }; }

    emitStep('rime');
    const r2 = await this._playAssetWithGen(card.audioAssets.rime, gen);
    if (!r2.ok) { emitStep(null); return r2; }

    if (!(await this._waitMs(320, gen))) { emitStep(null); return { ok: false, reason: 'cancelled' }; }

    emitStep('blend');
    const r3 = await this._playAssetWithGen(card.audioAssets.blend, gen);
    emitStep(null);
    return r3;
  }

  /**
   * Plays a multisyllabic train sequence chunk-by-chunk, optionally followed by the
   * curated natural blended pronunciation (`playNatural: true` only for curated real words).
   */
  async playTrainSequence(partAudioKeys, naturalAudioKey = null, { onStep, playNatural = true } = {}) {
    this.unlockSync();
    this.cancelAll();
    const gen = this.generationId;

    if (!Array.isArray(partAudioKeys) || partAudioKeys.length === 0) {
      return { ok: false, reason: 'missing' };
    }
    for (const key of partAudioKeys) {
      if (!this.hasVerifiedAudio(key)) {
        return { ok: false, reason: 'missing' };
      }
    }
    if (playNatural && naturalAudioKey && !this.hasVerifiedAudio(naturalAudioKey)) {
      return { ok: false, reason: 'missing' };
    }

    const emitStep = (step) => {
      if (typeof onStep === 'function' && gen === this.generationId) {
        onStep(step);
      }
    };

    for (let i = 0; i < partAudioKeys.length; i++) {
      emitStep(i);
      const res = await this._playAssetWithGen(partAudioKeys[i], gen);
      if (!res.ok) {
        emitStep(null);
        return res;
      }
      if (i < partAudioKeys.length - 1) {
        if (!(await this._waitMs(240, gen))) {
          emitStep(null);
          return { ok: false, reason: 'cancelled' };
        }
      }
    }

    if (playNatural && naturalAudioKey) {
      if (!(await this._waitMs(320, gen))) {
        emitStep(null);
        return { ok: false, reason: 'cancelled' };
      }
      emitStep('blend');
      const finalRes = await this._playAssetWithGen(naturalAudioKey, gen);
      emitStep(null);
      return finalRes;
    }

    emitStep(null);
    return { ok: true, mode: 'segments' };
  }

  async playParentTrainPreview(parts, fullWord = null, { onStep, playNatural = true } = {}) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return { ok: false, reason: 'unsupported' };
    }
    this.cancelAll();
    const gen = this.generationId;

    const speakStep = (txt, rate) =>
      new Promise((resolve) => {
        if (gen !== this.generationId) { resolve(false); return; }
        const utter = new SpeechSynthesisUtterance(String(txt));
        utter.lang = 'en-US';
        utter.rate = rate;
        if (this.speechVoice) utter.voice = this.speechVoice;
        utter.onend = () => resolve(gen === this.generationId);
        utter.onerror = () => resolve(false);
        window.speechSynthesis.speak(utter);
      });

    for (let i = 0; i < parts.length; i++) {
      onStep?.(i);
      if (!(await speakStep(parts[i], 0.85))) {
        onStep?.(null);
        return { ok: false, reason: 'cancelled' };
      }
      if (i < parts.length - 1 && !(await this._waitMs(220, gen))) {
        onStep?.(null);
        return { ok: false, reason: 'cancelled' };
      }
    }

    if (playNatural && fullWord) {
      if (!(await this._waitMs(280, gen))) {
        onStep?.(null);
        return { ok: false, reason: 'cancelled' };
      }
      onStep?.('blend');
      const done = await speakStep(fullWord, 0.82);
      onStep?.(null);
      return { ok: done, mode: 'parent-preview' };
    }

    onStep?.(null);
    return { ok: true, mode: 'parent-preview' };
  }

  /**
   * Parent-only browser speechSynthesis preview (explicit opt-in, never authoritative).
   */
  playParentPreview(text, { rate = 0.88 } = {}) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return { ok: false, reason: 'unsupported' };
    }
    this.cancelAll();
    const gen = this.generationId;
    return new Promise((resolve) => {
      if (gen !== this.generationId) {
        resolve({ ok: false, reason: 'cancelled' });
        return;
      }
      try {
        const utter = new SpeechSynthesisUtterance(String(text));
        utter.lang = 'en-US';
        utter.rate = rate;
        if (this.speechVoice) utter.voice = this.speechVoice;
        utter.onend = () => resolve({ ok: gen === this.generationId, mode: 'parent-preview' });
        utter.onerror = () => resolve({ ok: false, reason: 'failed' });
        window.speechSynthesis.speak(utter);
      } catch {
        resolve({ ok: false, reason: 'failed' });
      }
    });
  }

  async playParentStepPreview(onsetHint, rimeHint, wordText, { onStep } = {}) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return { ok: false, reason: 'unsupported' };
    }
    this.cancelAll();
    const gen = this.generationId;

    const speakStep = (txt, rate) =>
      new Promise((resolve) => {
        if (gen !== this.generationId) { resolve(false); return; }
        const utter = new SpeechSynthesisUtterance(String(txt));
        utter.lang = 'en-US';
        utter.rate = rate;
        if (this.speechVoice) utter.voice = this.speechVoice;
        utter.onend = () => resolve(gen === this.generationId);
        utter.onerror = () => resolve(false);
        window.speechSynthesis.speak(utter);
      });

    if (onStep) onStep('onset');
    if (!(await speakStep(onsetHint, 0.85))) { onStep?.(null); return { ok: false, reason: 'cancelled' }; }
    if (!(await this._waitMs(220, gen))) { onStep?.(null); return { ok: false, reason: 'cancelled' }; }

    if (onStep) onStep('rime');
    if (!(await speakStep(rimeHint, 0.85))) { onStep?.(null); return { ok: false, reason: 'cancelled' }; }
    if (!(await this._waitMs(280, gen))) { onStep?.(null); return { ok: false, reason: 'cancelled' }; }

    if (onStep) onStep('blend');
    const done = await speakStep(wordText, 0.82);
    onStep?.(null);
    return { ok: done, mode: 'parent-preview' };
  }

  // ===== Soft Web Audio Sound Effects =====

  _tone(freq, duration, { type = 'sine', gain = 0.08, delay = 0 } = {}) {
    if (!this.sfxEnabled) return;
    const ctx = this.audioContext || this.unlockSync();
    if (!ctx || ctx.state === 'closed') return;
    try {
      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.exponentialRampToValueAtTime(gain, start + 0.015);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(amp);
      amp.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    } catch {
      // Ignore audio state errors
    }
  }

  sfxTap() {
    this._tone(520, 0.07, { type: 'triangle', gain: 0.06 });
  }

  sfxBlend() {
    this._tone(440, 0.09, { type: 'sine', gain: 0.06, delay: 0 });
    this._tone(587.33, 0.12, { type: 'sine', gain: 0.07, delay: 0.06 });
  }

  sfxIndependentStar() {
    this._tone(523.25, 0.11, { type: 'triangle', gain: 0.08, delay: 0 });
    this._tone(659.25, 0.12, { type: 'triangle', gain: 0.08, delay: 0.07 });
    this._tone(783.99, 0.18, { type: 'triangle', gain: 0.09, delay: 0.14 });
  }

  sfxGuidedChime() {
    this._tone(493.88, 0.1, { type: 'sine', gain: 0.07, delay: 0 });
    this._tone(587.33, 0.15, { type: 'sine', gain: 0.07, delay: 0.08 });
  }

  sfxRetry() {
    this._tone(392, 0.1, { type: 'sine', gain: 0.05, delay: 0 });
    this._tone(349.23, 0.14, { type: 'sine', gain: 0.05, delay: 0.08 });
  }

  sfxFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this._tone(n, idx === notes.length - 1 ? 0.34 : 0.13, {
        type: 'triangle',
        gain: 0.09,
        delay: idx * 0.09
      });
    });
  }
}

export const audioEngine = new PhonicsAudioEngine();
