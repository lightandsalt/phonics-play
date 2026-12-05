// chirp-onsets.mjs -- how the clips are finished when the voice is one of Google's Chirp 3 HD voices (2026-11-30).
// Measured first (probe of 2026-11-30, voice en-US-Chirp3-HD-Kore), and written down so that the next voice can be
// checked the same way:
//   * the voice follows an IPA <phoneme> for a syllable or a word (letters "pig" with ph="ɡɪɡ" come out with a
//     voiced g), but a bare consonant phoneme comes back with a vowel appended ("ch" → "ch-uh") or at an odd
//     level and length ("bl" 1.4 s; one "ʃ" 30 dB under another);
//   * the level of what comes back varies by tens of dB from one request to the next, so every clip is brought
//     to one peak before it is saved (so every clip is received as PCM and finished here);
//   * now and then (6 % of the clips of 2026-11-30) a clip comes back cut short, still at full level;
//   * the same request comes back with the same recording in a quarter of the cases.
//   * a clip may begin with close to a second of silence.
// So a first sound is taken from a carrier that starts with it and cut right where its vowel begins, or (for a
// sound that stands on its own) is asked for bare and only trimmed. Several takes are asked for and the one whose
// length is closest to what the sound should last is kept — unless its last 15 ms have become the vowel
// (takeScore), whatever its length.
//   energy   — the consonant is far quieter than the vowel that follows it (stops, affricates, fricatives,
//              s + stop): the vowel begins where the level has climbed a quarter of the way up from the
//              consonant's own level
//   highband — the consonant ends in a sonorant (l, r, n, m) or a glide that is nearly as loud as the vowel: the
//              vowel is found by the jump of its high frequencies (these carriers all go into "ee")
//   wcluster — s + w, qu: the vowel begins with a level jump out of the weak w; 40 ms of the glide are kept
//   wglide   — w: the vowel has begun where its level is within 3 dB of the vowel's for 15 ms (a w glides
//              for long: waiting for the spectrum keeps 40–70 ms of the vowel)
//   yglide   — y: the vowel begins where the spectrum has moved 5 dB away from the glide's own
//   trim     — the bare IPA sound (f, s, z, m, n): silence and any vowel the voice appends are cut
// Every carrier is a real word where there is one, so that nothing depends on how the voice would guess a nonce
// spelling; "sm" has no such word and is asked for by IPA.
// Pure functions on PCM only (no dependencies): the same module runs in the generator on the VM and on the laptop.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const CHIRP_ONSET_MODE = 'carrier';
// bumped whenever the way a first sound is cut (or the way a word is trimmed) changes, so that clips made the
// old way are made again
export const CHIRP_CUT_VERSION = 5;
export const CHIRP_TRIM_VERSION = 3;
// the first sounds are asked for a little slower than the words: a slower carrier has a longer, clearer consonant
export const CHIRP_ONSET_RATE = 0.85;
// every clip's peak: the level the app's engine lifts a quiet clip to (audio-engine.js soundRange), so that
// clips of one set are all played at the same gain
export const CLIP_PEAK_DB = -6;

// what a first sound should last: [aim, shortest, longest] in ms — the take closest to the aim is kept
const LASTS = {
  stopVoiced: [90, 45, 140], stop: [75, 45, 120], affricate: [100, 60, 160], fricative: [190, 110, 330],
  nasal: [220, 150, 340], h: [80, 45, 120], liquid: [110, 70, 170], glide: [75, 40, 120], wcluster: [150, 90, 260],
  cluster: [165, 95, 270], sStop: [230, 130, 380]
};

// lead: milliseconds kept before the point where the vowel begins
export const CHIRP_ONSETS = {
  // a voiced stop comes with its hum in about one take of three; the others are one burst — so a dozen takes
  b: { carrier: 'bah', rule: 'energy', class: 'stopVoiced', lead: 6, takes: 12 },
  c: { same: 'k' },
  d: { carrier: 'dah', rule: 'energy', class: 'stopVoiced', lead: 6, takes: 12 },
  f: { phoneme: 'f', rule: 'trim', class: 'fricative', takes: 3 },
  g: { carrier: 'gah', rule: 'energy', class: 'stopVoiced', lead: 6, takes: 12 },
  h: { carrier: 'hah', rule: 'energy', class: 'h', lead: 3, takes: 4 },
  j: { carrier: 'jah', rule: 'energy', class: 'affricate', lead: 6, takes: 4 },
  k: { carrier: 'kah', rule: 'energy', class: 'stop', lead: 3, takes: 4 },
  l: { carrier: 'lee', rule: 'highband', class: 'liquid', lead: 8, takes: 3 },
  m: { phoneme: 'm', rule: 'trim', class: 'nasal' },
  n: { phoneme: 'n', rule: 'trim', class: 'nasal' },
  p: { carrier: 'pah', rule: 'energy', class: 'stop', lead: 3, takes: 4 },
  r: { carrier: 'reap', rule: 'highband', class: 'liquid', lead: 8, takes: 3 },
  s: { phoneme: 's', rule: 'trim', class: 'fricative', takes: 3 },
  t: { carrier: 'tah', rule: 'energy', class: 'stop', lead: 3, takes: 4 },
  v: { carrier: 'vah', rule: 'energy', class: 'fricative', lead: 4, takes: 4 },
  w: { carrier: 'wee', rule: 'wglide', class: 'glide', lead: 8, takes: 4 },
  wh: { same: 'w' },
  y: { carrier: 'yah', rule: 'yglide', class: 'glide', lead: 4, takes: 4 },
  z: { phoneme: 'z', rule: 'trim', class: 'fricative', takes: 3 },
  bl: { carrier: 'bleed', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  cl: { carrier: 'clean', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  fl: { carrier: 'fleet', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  gl: { carrier: 'gleam', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  pl: { carrier: 'plead', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  sl: { carrier: 'sleep', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  br: { carrier: 'breed', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  cr: { carrier: 'creek', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  dr: { carrier: 'dream', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  fr: { carrier: 'free', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  gr: { carrier: 'green', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  pr: { carrier: 'preen', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  tr: { carrier: 'tree', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  sm: { carrier: 'smee', ipa: 'smiː', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  sn: { carrier: 'sneeze', rule: 'highband', class: 'cluster', lead: 8, takes: 4 },
  sp: { carrier: 'speed', rule: 'energy', class: 'sStop', lead: 3, takes: 4 },
  st: { carrier: 'steam', rule: 'energy', class: 'sStop', lead: 3, takes: 4 },
  sw: { carrier: 'sweep', rule: 'wcluster', class: 'wcluster', lead: 0, takes: 4 },
  sh: { carrier: 'shah', rule: 'energy', class: 'fricative', lead: 4, takes: 4 },
  ch: { carrier: 'chat', rule: 'energy', class: 'affricate', lead: 3, takes: 4 },
  // "thah" gives a th of only 50–80 ms at any pace; before an ee (theme, thigh) the voice holds it for 180 ms
  th: { carrier: 'theme', rule: 'energy', class: 'fricative', lead: 4, takes: 4 },
  qu: { carrier: 'queen', rule: 'wcluster', class: 'wcluster', lead: 0, takes: 4 }
};
// a wcluster keeps this much of the glide that follows its level jump (a w is heard by where it glides to)
const WGLIDE_MS = 40;

/** the plan of a first sound, followed through "same" (c is k, wh is w) */
export function chirpOnsetPlan(id) {
  const seen = new Set();
  let plan = CHIRP_ONSETS[id];
  while (plan && plan.same) {
    if (seen.has(plan.same)) return null;
    seen.add(plan.same);
    plan = CHIRP_ONSETS[plan.same];
  }
  return plan && plan.rule ? plan : null;
}

/** the first sounds that share one source (one request makes the clips of both) */
export function chirpOnsetGroups(onsets) {
  const groups = new Map();
  for (const onset of onsets) {
    const plan = chirpOnsetPlan(onset.id);
    if (!plan) throw new Error(`no Chirp 3 plan for the first sound "${onset.id}"`);
    const source = plan.carrier || plan.phoneme;
    if (!groups.has(source)) groups.set(source, { source, plan, ids: [] });
    groups.get(source).ids.push(onset.id);
  }
  return [...groups.values()];
}

/** bare phoneme → the SSML the voice is asked for */
export function phonemeSsml(phoneme) {
  return `<speak><phoneme alphabet="ipa" ph="${phoneme}">${phoneme}</phoneme></speak>`;
}

/** what is sent (and billed) for one group: plain letters, or the carrier's IPA when it is not a word */
export function groupRequestText(group) {
  return group.plan.ipa ? `<speak><phoneme alphabet="ipa" ph="${group.plan.ipa}">${group.plan.carrier}</phoneme></speak>` : (group.plan.carrier || group.plan.phoneme);
}

// ---------- PCM ----------

export function parseWav(buf) {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('not a RIFF/WAVE file');
  }
  let pos = 12;
  let fmt = null;
  let data = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === 'fmt ') fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    else if (id === 'data') data = buf.subarray(body, Math.min(buf.length, body + size));
    pos = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV without fmt or data');
  if (fmt.format !== 1 || fmt.bits !== 16) throw new Error(`WAV is not 16-bit PCM (format ${fmt.format}, ${fmt.bits} bits)`);
  const n = Math.floor((data.length / 2) / fmt.channels);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i += 1) x[i] = data.readInt16LE(i * 2 * fmt.channels) / 32768;
  return { rate: fmt.rate, channels: fmt.channels, x };
}

export function encodeWav(x, rate) {
  const buf = Buffer.alloc(44 + x.length * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + x.length * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i += 1) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return buf;
}

let mp3Encoder = typeof process !== 'undefined' && process.platform !== 'win32' ? 'ffmpeg' : null;

/** PCM → MP3 with the VM's ffmpeg; null when there is none (the clip is then kept as a .wav) */
export function encodeMp3(x, rate) {
  if (!mp3Encoder) return null;
  try {
    // (the WAV header carries the rate and channel count: as input options ffmpeg 6 would refuse them)
    return execFileSync(mp3Encoder, ['-y', '-loglevel', 'error', '-i', 'pipe:0',
      '-codec:a', 'libmp3lame', '-b:a', '64k', '-ar', '24000', '-ac', '1', '-f', 'mp3', 'pipe:1'], { input: encodeWav(x, rate), maxBuffer: 1 << 26 });
  } catch (error) {
    if (error && error.code === 'ENOENT') mp3Encoder = null;
    else throw error;
    return null;
  }
}

// ---------- measuring ----------

const dB = (p) => 10 * Math.log10(Math.max(p, 1e-24));

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j += 1) {
        const a = i + j;
        const b = a + len / 2;
        const vr = re[b] * cr - im[b] * ci;
        const vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr;
        im[b] = im[a] - vi;
        re[a] += vr;
        im[a] += vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** per 2.5 ms (10 ms windows): the power in all, the low band 0–1.1 kHz and the high band 1.7–4.5 kHz */
export function analyse(x, rate) {
  const WIN = Math.round(rate * 0.01);
  const HOP = Math.round(rate * 0.0025);
  const N = 512;
  const hann = new Float32Array(WIN);
  for (let i = 0; i < WIN; i += 1) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const out = { t: [], total: [], low: [], high: [] };
  for (let pos = 0; pos + WIN <= x.length; pos += HOP) {
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < WIN; i += 1) re[i] = x[pos + i] * hann[i];
    fft(re, im);
    let total = 0;
    let low = 0;
    let high = 0;
    for (let bin = 1; bin < N / 2; bin += 1) {
      const f = (bin * rate) / N;
      const p = re[bin] * re[bin] + im[bin] * im[bin];
      total += p;
      if (f < 1100) low += p;
      else if (f >= 1700 && f < 4500) high += p;
    }
    out.t.push(((pos + WIN / 2) / rate) * 1000);
    out.total.push(total);
    out.low.push(low);
    out.high.push(high);
  }
  return out;
}

/** where the sound of a clip is: the same threshold as the app's engine (the two must agree on what "the clip" is) */
export function soundRange(x) {
  let peak = 0;
  for (let i = 0; i < x.length; i += 1) peak = Math.max(peak, Math.abs(x[i]));
  const threshold = Math.max(peak * 0.01, 0.0018);
  let first = -1;
  let last = -1;
  for (let i = 0; i < x.length; i += 1) {
    if (Math.abs(x[i]) > threshold) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return null;
  return { first, last, peak, threshold };
}

/**
 * The first sound of a carrier. A sample at a tenth of the peak is unmistakably sound; from there the start is
 * walked back (2.5 ms at a time, at most 400 ms) while the 10 ms before it still hold anything above the level
 * the app's engine calls sound — a quiet lead-in (the hum before a d, a fricative under a louder vowel) is kept,
 * a silent gap before the word is not.
 */
function carrierStart(x, rate, peak) {
  const strong = peak * 0.1;
  const weak = peak * 0.01;
  const win = Math.round(rate * 0.01);
  const reach = Math.round(rate * 0.4);
  const step = Math.round(rate * 0.0025);
  let first = -1;
  for (let i = 0; i < x.length; i += 1) {
    if (Math.abs(x[i]) > strong) {
      first = i;
      break;
    }
  }
  if (first < 0) return 0;
  let pos = first;
  while (pos - step >= Math.max(0, first - reach)) {
    let audible = false;
    for (let i = Math.max(0, pos - step - win); i < pos - step; i += 1) {
      if (Math.abs(x[i]) > weak) {
        audible = true;
        break;
      }
    }
    if (!audible) break;
    pos -= step;
  }
  return pos;
}

const median = (values) => {
  const s = [...values].sort((p, q) => p - q);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/**
 * Cuts one carrier (or bare phoneme) into its first sound.
 * returns { x, rate, cutMs, vowelMs, startMs, endMs, how, endLevelRel, endRatioRel }: how names the rule that
 * found the end; the last two say how close the last 15 ms before the cut came to the vowel's level and to the
 * vowel's spectrum (0 dB = it is the vowel). A take is judged on them as well as on its length (takeScore): a
 * take can have the right length and be a vowel (measured: one "gah" take of 122 ms was 85 ms of vowel).
 */
export function cutOnset(x, rate, plan, { lead = null } = {}) {
  const range = soundRange(x);
  if (!range) throw new Error('the clip is silent');
  const a = analyse(x, rate);
  const startSample = carrierStart(x, rate, range.peak);
  const startMs = Math.max(0, (startSample / rate) * 1000 - 3);
  const endMs = (range.last / rate) * 1000 + 5;
  const inside = a.t.map((t, i) => i).filter((i) => a.t[i] >= startMs && a.t[i] <= endMs);
  const lvl = (i) => a.total[i];
  const ratio = (i) => dB(a.high[i]) - dB(a.low[i]);
  // how much of a frame's power is under 1.1 kHz: a vowel or a hum keeps most of it there; the noise of an s or
  // an f keeps almost none of it there (−35 dB and under) — so "the vowel is unmistakably there" also asks for it
  const lowShare = (i) => dB(a.low[i]) - dB(a.total[i]);
  const sorted = inside.map(lvl).sort((p, q) => q - p);
  // the vowel's level: the mean of the loudest tenth of the frames (not one frame, so a burst cannot set it)
  const top = Math.max(1, Math.floor(sorted.length / 10));
  const plateau = sorted.slice(0, top).reduce((s, p) => s + p, 0) / top;
  const loudEnough = (i) => lvl(i) >= plateau * 10 ** (-0.8);
  const ratios = inside.filter(loudEnough).map(ratio).sort((p, q) => p - q);
  const plateauRatio = ratios.length ? ratios[Math.floor(ratios.length * 0.9)] : 0;
  // do the n frames from k all pass?
  const run = (k, n, test) => k >= 0 && k + n <= inside.length && inside.slice(k, k + n).every(test);
  // the first frame of the carrier's "ee" vowel: loud, and with the spectrum almost that of the vowel
  const bySpectrum = (from) => {
    for (let k = from; k + 8 <= inside.length; k += 1) {
      const i = inside[k];
      if (loudEnough(i) && ratio(i) >= plateauRatio - 3 && run(k, 8, (j) => lvl(j) >= plateau * 10 ** (-1.1) && ratio(j) >= plateauRatio - 4.5)) return a.t[i];
    }
    return null;
  };
  let vowelMs = null;
  let how = plan.rule;
  if (plan.rule === 'energy' || plan.rule === 'wcluster') {
    // where the vowel is unmistakably there: within 8 dB of its level, with its low frequencies, for 20 ms …
    const voicedEnough = plan.rule === 'wcluster' ? -24 : -20;
    let t0 = -1;
    for (let k = 0; k + 8 <= inside.length; k += 1) {
      if (run(k, 8, (i) => lvl(i) >= plateau * 10 ** (-0.8) && lowShare(i) >= voicedEnough)) {
        t0 = k;
        break;
      }
    }
    if (t0 >= 0) {
      const t0Ms = a.t[inside[t0]];
      const before = inside.filter((i) => a.t[i] >= Math.max(startMs + 5, t0Ms - 60) && a.t[i] <= t0Ms - 20);
      let thr;
      if (before.length) {
        // … and back from there: the consonant is what is 20–60 ms earlier; the vowel begins where the level
        // has climbed a quarter of the way up from the consonant's own level
        const floor = median(before.map(lvl));
        thr = floor + 0.25 * (plateau - floor);
      } else {
        // the vowel begins at once (a stop that is one burst): the consonant is the quietest instant before it
        const floor = Math.min(...inside.filter((i) => a.t[i] <= startMs + 20).map(lvl));
        thr = floor + 0.25 * (plateau - floor);
      }
      let k = t0;
      while (k > 0 && lvl(inside[k - 1]) >= thr) k -= 1;
      vowelMs = a.t[inside[k]];
    }
  } else if (plan.rule === 'highband' || plan.rule === 'wglide') {
    // the vowel of the carrier is "ee": loud, and with far more power above 1.7 kHz than below 1.1 kHz. The
    // consonant's sonorant is nearly as loud, so only the spectrum tells them apart — and a fricative before
    // the sonorant (sl, fr) is high-heavy as well but quiet. So the sonorant is found first (loud and
    // low-heavy), and the vowel is the first moment after it where the spectrum has almost reached the vowel's.
    const sonorant = inside.find((i) => loudEnough(i) && ratio(i) <= -15);
    const spectrumPoint = bySpectrum(sonorant === undefined ? 0 : inside.indexOf(sonorant));
    if (plan.rule === 'highband') {
      vowelMs = spectrumPoint;
    } else {
      // a w glides into its vowel: the level climbs to the vowel's while the spectrum is still on its way, and
      // the glide is long — waiting for the spectrum keeps 40–70 ms of the vowel itself (measured). The vowel
      // has begun where the level has been within 3 dB of the vowel's for 15 ms; it has certainly begun where
      // the spectrum has arrived. The earlier of the two is where the sound is cut.
      let levelPoint = null;
      for (let k = 0; k + 6 <= inside.length; k += 1) {
        if (run(k, 6, (i) => lvl(i) >= plateau * 10 ** (-0.3))) {
          levelPoint = a.t[inside[k]];
          break;
        }
      }
      const points = [levelPoint, spectrumPoint].filter((v) => v !== null);
      if (points.length) vowelMs = Math.min(...points);
    }
  } else if (plan.rule === 'yglide') {
    // the glide's own spectrum, read 15–40 ms in, and the first moment it has clearly moved away (10 ms)
    const own = inside.filter((i) => a.t[i] >= startMs + 15 && a.t[i] <= startMs + 40).map(ratio);
    const ownRatio = own.length ? median(own) : ratio(inside[0]);
    for (let k = 0; k + 4 <= inside.length; k += 1) {
      if (run(k, 4, (i) => ratio(i) >= ownRatio + 5)) {
        vowelMs = a.t[inside[k]];
        break;
      }
    }
  } else {
    // trim: the sound itself is kept whole. A vowel the voice appends is a level step up, after the sound has
    // lasted at least 60 ms; the end is 10 ms past the point where the level has fallen under the sound's (a
    // fricative is kept through its long decay, a nasal hum is cut as soon as it starts to fade).
    const topLevel = Math.max(...inside.map(lvl));
    const begin = inside[0];
    const settle = inside.filter((i) => a.t[i] >= a.t[begin] + 20 && a.t[i] <= a.t[begin] + 80).map(lvl);
    const floor = settle.length ? median(settle) : topLevel;
    let k = 0;
    while (k < inside.length && a.t[inside[k]] < a.t[begin] + 60) k += 1;
    for (; k < inside.length; k += 1) {
      const i = inside[k];
      // (an s or an f that swells is not a vowel yet: an appended vowel also brings its low frequencies along)
      const vowelLike = (plan.phoneme !== 'f' && plan.phoneme !== 's') || lowShare(i) >= -18;
      if (vowelLike && lvl(i) >= floor * 10 ** (0.6) && run(k, 8, (j) => lvl(j) >= floor * 10 ** (0.45))) {
        vowelMs = a.t[i];
        how = 'trim-vowel';
        break;
      }
    }
    const fade = plan.class === 'nasal' ? 0.6 : 1.2;
    let last = inside[inside.length - 1];
    for (const i of inside) {
      if (lvl(i) >= topLevel * 10 ** (-fade)) last = i;
    }
    vowelMs = Math.min(vowelMs ?? Infinity, a.t[last] + 10);
  }
  if (vowelMs === null) {
    if (plan.rule === 'trim') return { x: x.subarray(Math.floor((startMs / 1000) * rate), Math.ceil((endMs / 1000) * rate)), rate, cutMs: endMs, vowelMs: null, startMs, endMs, how: 'trim', endLevelRel: null, endRatioRel: null };
    throw new Error(`no vowel found in "${plan.carrier || plan.phoneme}"`);
  }
  const keep = lead === null ? (plan.lead || 0) : lead;
  const glide = plan.rule === 'wcluster' ? WGLIDE_MS : 0;
  const cutMs = Math.max(startMs + 15, vowelMs - keep + glide);
  // what the last 15 ms of the kept part sound like, next to the vowel: its level, its spectrum, and how much
  // it has above 1.7 kHz (a hum before a voiced stop has 40–50 dB less of that than the vowel has).
  // (a wcluster keeps 40 ms of the glide on purpose — a w is heard by where it glides to — so for it the 15 ms
  // before that glide are judged, not the glide itself)
  const nearEnd = inside.filter((i) => a.t[i] <= vowelMs && a.t[i] >= Math.max(startMs - 2.5, vowelMs - 15));
  const mean = (values) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : NaN);
  const vowelHigh = mean(inside.filter(loudEnough).map((i) => dB(a.high[i])));
  const endLevelRel = plan.rule === 'trim' ? null : mean(nearEnd.map((i) => dB(lvl(i)) - dB(plateau)));
  const endRatioRel = plan.rule === 'trim' ? null : mean(nearEnd.map((i) => ratio(i) - plateauRatio));
  const endHighRel = plan.rule === 'trim' ? null : mean(nearEnd.map((i) => dB(a.high[i]) - vowelHigh));
  return { x: x.subarray(Math.floor((startMs / 1000) * rate), Math.ceil((cutMs / 1000) * rate)), rate, cutMs, vowelMs, startMs, endMs, how, endLevelRel, endRatioRel, endHighRel };
}

// classes whose sound is a sonorant that is nearly as loud as the vowel that follows it
const SONORANT = new Set(['liquid', 'glide', 'wcluster', 'cluster']);

/**
 * How well a take would do (0 = exactly what the sound should last); null when it is not usable at all.
 * A take is unusable when its length is far off, or when the last 15 ms of it have become the vowel: for
 * everything that is not a sonorant, within 3 dB of the vowel's level; for a sonorant, within 2.5 dB of the
 * vowel's spectrum; for a voiced stop, within 6 dB of the level or within 8 dB of the vowel's high
 * frequencies (then it is the vowel's onset, not the hum — measured on "gah" takes of the right length;
 * a real hum is 11–26 dB under, its release burst included).
 * take is what cutOnset returned (a bare length in ms is still understood).
 */
export function takeScore(take, plan) {
  const [aim, shortest, longest] = LASTS[plan.class] || [150, 40, 400];
  const lengthMs = typeof take === 'number' ? take : take.lengthMs;
  const quality = typeof take === 'number' ? {} : take;
  // (a voiced stop is not allowed half the length: a bare burst is that short, and it is not the sound)
  if (lengthMs < (plan.class === 'stopVoiced' ? shortest : shortest * 0.5) || lengthMs > longest * 1.6) return null;
  if (!Number.isFinite(quality.endLevelRel)) return Math.abs(Math.log(lengthMs / aim));
  if (!SONORANT.has(plan.class) && quality.endLevelRel > -3) return null;
  if (plan.class === 'stopVoiced' && (quality.endLevelRel > -6 || quality.endHighRel > -8)) return null;
  if (SONORANT.has(plan.class) && Number.isFinite(quality.endRatioRel) && quality.endRatioRel > -2.5) return null;
  return Math.abs(Math.log(lengthMs / aim));
}

/**
 * The take to keep out of all the takes of one source: the usable one (takeScore) closest to the right length.
 * When not one is usable: for a voiced stop, the burst alone with 25 ms of what follows it (a bare burst is a
 * click — this is what is left when no take brought the hum); for anything else, the take that stayed furthest
 * under the vowel. takes: what cutOnset returned per take ({ error } for one that could not be cut).
 * returns { take, cut, how }
 */
export function pickTake(takes, plan) {
  const usable = takes.filter((t) => !t.error && takeScore(t, plan) !== null);
  if (usable.length) {
    const best = [...usable].sort((p, q) => takeScore(p, plan) - takeScore(q, plan))[0];
    return { take: best, cut: best, how: 'ok' };
  }
  const ok = takes.filter((t) => !t.error);
  if (!ok.length) return { take: null, cut: null, how: 'no take could be cut' };
  if (plan.class === 'stopVoiced') {
    const short = ok.filter((t) => t.lengthMs < 60).sort((p, q) => q.lengthMs - p.lengthMs);
    const take = (short.length ? short : [...ok].sort((p, q) => p.lengthMs - q.lengthMs))[0];
    const cut = take.lengthMs < 45 ? cutOnset(take.full, take.rate, plan, { lead: (plan.lead || 0) - 25 }) : take;
    return { take, cut, how: 'no take with a hum: 25 ms of the vowel onset kept' };
  }
  const take = [...ok].sort((p, q) => (p.endLevelRel ?? -99) - (q.endLevelRel ?? -99))[0];
  return { take, cut: take, how: 'no take within bounds: the one furthest under the vowel kept' };
}

/** fades so that a cut has no click: 2 ms in, and out over up to a third of the clip (at least 3 ms) */
export function applyFades(x, rate) {
  const out = Float32Array.from(x);
  const fin = Math.min(Math.round(rate * 0.002), Math.floor(out.length / 4));
  const fout = Math.min(Math.round(rate * 0.008), Math.max(Math.round(rate * 0.003), Math.floor(out.length / 3)));
  for (let i = 0; i < fin; i += 1) out[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fin);
  for (let i = 0; i < fout; i += 1) out[out.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fout);
  return out;
}

/** brings a clip's peak to CLIP_PEAK_DB */
export function normalize(x) {
  const range = soundRange(x);
  if (!range) throw new Error('the clip is silent');
  const g = 10 ** (CLIP_PEAK_DB / 20) / range.peak;
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += 1) out[i] = x[i] * g;
  return out;
}

// 20 ms of silence before a first sound and 50 ms after it. The app's engine starts playing 15 ms before the
// first sound, fades in over 8 ms and fades out over the last 40 ms of what it plays: a burst at the very first
// sample would be softened by the fade-in (measured: stop bursts up to 11 dB under the other clips), and a
// fricative or breath that grows towards its end would lose its loudest part to the fade-out (h: 9 dB).
export const ONSET_PREROLL_MS = 20;
export const ONSET_POSTROLL_MS = 50;

/** a cut first sound as it is saved: faded, brought to one level, with its pre-roll and post-roll */
export function finishOnset(cut) {
  const y = normalize(applyFades(cut.x, cut.rate));
  const lead = Math.round((cut.rate * ONSET_PREROLL_MS) / 1000);
  const out = new Float32Array(lead + y.length + Math.round((cut.rate * ONSET_POSTROLL_MS) / 1000));
  out.set(y, lead);
  return out;
}

/**
 * The frames of a raw word clip: where its sound begins, and up to where its connected sound runs. A quiet
 * consonant that leads into the word (f, th, h) is kept — it is sound connected to the word, not a noise before
 * it; a sound that comes back after 150 ms of silence is not the word (a breath, a noise).
 */
function wordSpan(x, rate) {
  const range = soundRange(x);
  if (!range) return null;
  const a = analyse(x, rate);
  const rel = a.total.map((p) => dB(p));
  const top = Math.max(...rel);
  let first = rel.findIndex((v) => v >= top - 30);
  if (first < 0) first = 0;
  // back from there over connected sound only: stop at a frame more than 42 dB under the word, or 150 ms back
  // (a fricative's noise is 20–35 dB under the vowel; the breath before a word 45 dB and more)
  let k = first;
  while (k > 0 && rel[k - 1] >= top - 42 && a.t[first] - a.t[k - 1] <= 150) k -= 1;
  let last = rel.length - 1;
  while (last > 0 && rel[last] < top - 45) last -= 1;
  // and forward from the word's start over connected sound: stop where 150 ms pass more than 40 dB under it
  let end = first;
  let quiet = 0;
  for (let i = first; i <= last; i += 1) {
    if (rel[i] >= top - 40) {
      quiet = 0;
      end = i;
    } else {
      quiet += 1;
      if (quiet * 2.5 >= 150) break;
    }
  }
  return { a, rel, top, first, start: k, end };
}

/** a word, syllable or rime: the long silences of the raw clip are cut (10 ms stay before the sound, 40 ms after) */
export function trimWord(x, rate) {
  const span = wordSpan(x, rate);
  if (!span) throw new Error('the clip is silent');
  const from = Math.max(0, Math.floor(((span.a.t[span.start] - 10) / 1000) * rate));
  const to = Math.min(x.length, Math.ceil(((span.a.t[span.end] + 40) / 1000) * rate));
  return x.subarray(from, Math.max(from + Math.round(rate * 0.05), to));
}

/**
 * Of a raw word: how its sound ends, and whether the voice cut it short.
 * A word that ends in a sonorant (m, n, ng, l, a vowel, a voiced stop's hum) fades out: when its last 20 ms of
 * connected sound are still within 20 dB of its loudest part, the voice stopped it mid-sound (measured on
 * 2026-11-30: about one clip in twenty, always in a final m, n, ng, l, d, g; none in the Azure set).
 * A word that ends in a stop does not fade: its vowel stops at the closure. That is natural when a closure (20 ms
 * 10 dB and more under the vowel) follows; it is a cut when the sound ends right with the vowel.
 */
export function clipEnding(x, rate, ipa = '') {
  const span = wordSpan(x, rate);
  if (!span) return { silent: true, endRelDb: 0, truncated: true };
  const { a, rel, top, first, end } = span;
  const frames = a.t.map((t, i) => i).filter((i) => i >= first && i <= end);
  const levels = frames.map((i) => a.total[i]).sort((p, q) => q - p);
  const topN = Math.max(1, Math.floor(levels.length / 10));
  const loud = levels.slice(0, topN).reduce((s, p) => s + p, 0) / topN;
  const tail = frames.filter((i) => a.t[i] >= a.t[end] - 20).map((i) => a.total[i]);
  const endRelDb = dB(tail.length ? tail.reduce((s, p) => s + p, 0) / tail.length : 0) - dB(loud);
  const stopFinal = /[pbtdgk]$/.test(String(ipa).replace(/ɡ/g, 'g'));
  let truncated = endRelDb > -20;
  if (stopFinal) {
    // after the last loud frame of the word: is there a closure (20 ms of quiet) before the sound is over?
    let lastLoud = first;
    for (const i of frames) if (rel[i] >= top - 20) lastLoud = i;
    let quietAfter = 0;
    // (the closure of a voiced stop still carries the voice bar: it is 10 dB and more under the vowel, not silent)
    for (let i = lastLoud + 1; i <= end && quietAfter < 8; i += 1) if (rel[i] < top - 30) quietAfter += 1; else break;
    truncated = quietAfter < 8;
  }
  return { silent: false, endRelDb, truncated };
}

/**
 * Of a word that starts with p, t or k: how long the breath (the voiceless part) lasts before the voicing
 * begins. English hears an unaspirated p as a b, so a clip with almost no breath does not teach the sound.
 */
export function breathMs(x, rate) {
  const range = soundRange(x);
  if (!range) return 0;
  const a = analyse(x, rate);
  const startMs = (range.first / rate) * 1000;
  // the voicing begins where the low frequencies have come up to the clip's own loudest low band (within 10 dB)
  // and stay there for 20 ms: the burst and the breath of a p, t or k have 15–25 dB less there than the vowel
  const lowMax = Math.max(...a.low);
  for (let i = 0; i + 8 <= a.t.length; i += 1) {
    if (a.t[i] < startMs) continue;
    let up = true;
    for (let k = i; k < i + 8; k += 1) {
      if (a.low[k] < lowMax * 10 ** (-1.0)) {
        up = false;
        break;
      }
    }
    if (up) return Math.max(0, a.t[i] - 5 - startMs);
  }
  return 0;
}

/**
 * The speaking rate of the n-th take (1, 2, …) as a factor: the voice answers the same request with the same
 * recording in a quarter of the cases (measured), so every take after the first is asked a touch faster or
 * slower — not enough to hear, enough to get another take.
 */
export function takeRateFactor(n) {
  return [1, 1.02, 0.98, 1.04, 0.96][(n - 1) % 5];
}

// ---------- command line: look at pulled carriers, or cut them again ----------
//   node chirp-onsets.mjs show <carriers dir> [id …]        the cut points of every take (no files written)
//   node chirp-onsets.mjs cut  <carriers dir> <out dir> [delta]  the kept take of each source -> <out>/<id>.wav
//                                                               (delta: milliseconds later than the usual cut, for
//                                                                all first sounds — a negative value cuts earlier;
//                                                                for ear comparisons)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, dir, outDir, deltaArg] = process.argv.slice(2);
  if (cmd !== 'show' && cmd !== 'cut') {
    console.log('usage: node chirp-onsets.mjs show <carriers dir> [id …] | cut <carriers dir> <out dir> [delta]');
    process.exit(2);
  }
  const ids = [...Object.keys(CHIRP_ONSETS)].filter((id) => chirpOnsetPlan(id));
  const groups = chirpOnsetGroups(ids.map((id) => ({ id })));
  const want = cmd === 'show' ? process.argv.slice(4) : [];
  const sourceFile = (source) => path.join(dir, source.replace(/[^a-z0-9]+/gi, '_') + '.wav');
  for (const group of groups) {
    if (want.length && !group.ids.some((id) => want.includes(id))) continue;
    // the generator keeps every take: <source>.wav, <source>.2.wav, …
    const base = path.basename(sourceFile(group.source)).replace(/\.wav$/, '');
    const takes = fs.readdirSync(dir).filter((f) => f.endsWith('.wav') && (f === `${base}.wav` || f.startsWith(`${base}.`))).sort();
    const results = [];
    for (const take of takes) {
      let cut;
      try {
        const { x, rate } = parseWav(fs.readFileSync(path.join(dir, take)));
        // every take is cut the usual way first: the take is chosen on that, never on the comparison cut
        cut = cutOnset(x, rate, group.plan);
        results.push({ take, full: x, rate, ...cut, lengthMs: (cut.x.length / rate) * 1000 });
      } catch (error) {
        results.push({ take, error: error.message });
      }
    }
    if (!results.length) {
      console.log(`${group.ids.join('/').padEnd(6)} MISSING ${sourceFile(group.source)}`);
      continue;
    }
    const scoreOf = (r) => (r.error ? null : takeScore(r, group.plan));
    const picked = pickTake(results, group.plan);
    const best = picked.take;
    const lengthOf = (cut) => Math.round((cut.x.length / best.rate) * 1000);
    if (cmd === 'show') {
      // per take: its length and how its last 15 ms lie against the vowel (level / high frequencies, dB under it)
      const endOf = (r) => (Number.isFinite(r.endLevelRel) ? `end ${r.endLevelRel.toFixed(0)}/${Number.isFinite(r.endHighRel) ? r.endHighRel.toFixed(0) : '-'}` : '');
      console.log(`${group.ids.join('/').padEnd(6)} ${group.plan.rule.padEnd(8)} ${(group.plan.carrier || group.plan.phoneme).padEnd(7)} ${group.plan.class.padEnd(11)} aim ${LASTS[group.plan.class][0]}  takes: ${results.map((r) => (r.error ? `${r.take}: ${r.error}` : `${r.take}: ${Math.round(r.lengthMs)} ms (${endOf(r)}${scoreOf(r) === null ? ', REJECTED' : ''})`)).join(' | ')}  -> ${best ? `${best.take} ${lengthOf(picked.cut)} ms (${picked.how})` : 'none'}`);
    } else {
      if (!best) {
        console.log(`${group.ids.join('/').padEnd(6)} NO USABLE TAKE`);
        continue;
      }
      const delta = deltaArg && group.plan.rule !== 'trim' ? Number(deltaArg) : 0;
      const cut = delta ? cutOnset(best.full, best.rate, group.plan, { lead: (group.plan.lead || 0) + delta }) : picked.cut;
      fs.mkdirSync(outDir, { recursive: true });
      let finished;
      try {
        finished = finishOnset(cut);
      } catch (error) {
        // the comparison cut fell into silence (a sound too weak to stand alone that short): the usual cut stands in
        console.log(`${group.ids.join('/').padEnd(6)} ${group.plan.carrier || group.plan.phoneme}: the cut ${delta} ms off is silent — the usual one is used`);
        finished = finishOnset(picked.cut);
      }
      const wav = encodeWav(finished, best.rate);
      for (const id of group.ids) fs.writeFileSync(path.join(outDir, `${id}.wav`), wav);
      console.log(`${group.ids.join('/').padEnd(6)} ${best.take.padEnd(12)} ${String(lengthOf(cut)).padStart(4)} ms (${picked.how})`);
    }
  }
}
