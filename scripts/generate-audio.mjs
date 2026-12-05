import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DATA_VERSION,
  ONSETS,
  SINGLE_ONSETS,
  RIMES,
  ONSET_BY_ID,
  RIME_BY_ID,
  APPROVED_CARDS
} from '../public/js/approved-decks.js';
import {
  CURATED_MULTI_WORDS,
  UNIQUE_SYLLABLE_PARTS
} from '../public/js/multisyllable-decks.js';
import {
  CHIRP_ONSET_MODE,
  CHIRP_ONSET_RATE,
  CHIRP_CUT_VERSION,
  CHIRP_TRIM_VERSION,
  chirpOnsetGroups,
  cutOnset,
  pickTake,
  takeRateFactor,
  clipEnding,
  breathMs,
  applyFades,
  finishOnset,
  encodeWav,
  encodeMp3,
  normalize,
  trimWord,
  parseWav
} from './chirp-onsets.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');
const MANIFEST_PATH = path.resolve(PUBLIC_DIR, 'audio', 'manifest.json');

// Which Speech resource to bill is NOT written here any more: set AZURE_SPEECH_RESOURCE_ID (and
// AZURE_SPEECH_REGION) in .env.local or the shell. (The former hard-coded default pointed at a resource
// that belongs to another project and must not be used for this app.)
const PILOT_ONSET_IDS = new Set(['m', 'f', 's', 'b', 'p', 't', 'k', 'j', 'w', 'y', 'h']);
const PILOT_RIME_IDS = new Set(['am', 'ip', 'id']);
const PILOT_WORD_SPELLINGS = new Set(['ham', 'cap', 'kid', 'pig', 'dip', 'zam', 'bip', 'fid']);
const STAGE1_UNIT_IDS = new Set(['b2u1', 'b2u2', 'b2u3', 'b2u4', 'b2u5']);

const VALID_SCOPES = new Set(['pilot', 'slice1', 'stage1', 'stage2', 'onsets', 'rimes', 'multi', 'all']);
const VALID_PROVIDERS = new Set(['azure', 'google']);
// How an isolated onset is asked for: 'pilot' = the first attempt (with a faint "eu" vowel after plosives,
// which is what the clips of 2026-11 contain), 'pure' = the bare consonant sound (the app's own guide
// rule: never add a vowel to a consonant — try this first when the onset clips are made again),
// 'carrier' = Chirp 3 only: a carrier word received as PCM and cut where its vowel begins (chirp-onsets.mjs)
const VALID_ONSET_MODES = new Set(['pilot', 'pure', CHIRP_ONSET_MODE]);
// Real words whose letters alone leave the sound open ("bow": the ribbon or the bend; "row": of seats or an
// argument; "close": near, or to shut; "flan": this voice says it the American way, "flahn", where the
// tiles blend a short a). Chirp 3 reads every other real word from its letters; these are asked
// for by their IPA like the non-words, so that the clip matches what the tiles blend.
const AMBIGUOUS_REAL_WORDS = new Set([
  'bow', 'row', 'close', 'flan',
  // the -og family: like most Americans this voice says dog, frog, log with the aw vowel, where the tiles blend
  // a short o — asked for by IPA, the word sounds as its tiles do
  'bog', 'cog', 'dog', 'fog', 'hog', 'jog', 'log', 'clog', 'frog', 'smog'
]);
// Long words written as one word that no dictionary has (compounds): left to its letters the voice has to guess
// where the parts divide; their IPA says it
const CLOSED_COMPOUNDS = new Set(['icecream', 'birthdaycake', 'garbagetruck', 'polarbear', 'teddybear', 'firetruck', 'schoolbus', 'tincan', 'jamjar', 'catbox', 'dogbone']);
// How the IPA is written for Google (Azure takes the app's own symbols as they are):
//   raw     — exactly as in the data (ɡ, ɹ, ʧ, ʤ, ɚ, ɝ)
//   ascii   — the plain-letter spellings of the same sounds (g, tʃ, dʒ)
//   ascii-r — ascii, and ɹ → r, ɚ → ər, ɝ → ɜr
const VALID_IPA_FLAVOURS = new Set(['raw', 'ascii', 'ascii-r']);
// Google's default project quota is well under one request a second; this keeps a run under it
const GOOGLE_MIN_INTERVAL_MS = 1000;
// Chirp 3: how many more times a clip the voice got wrong (cut short, or a p/t/k without its breath) is asked for
const CHIRP_RETRIES = 2;
// below this, the breath before a p, t or k is not heard as the sound (English minimums are 45–70 ms)
const MIN_BREATH_MS = 42;
// and below this, the noise of a first f, s, sh, th, ch or h is too short to be heard as the sound
const MIN_FRICATION_MS = 45;

function parseArgs(argv) {
  let provider = null;
  let voice = null;
  let rate = null;
  let onsetMode = null;
  let ipaFlavour = process.env.PHONICS_IPA_FLAVOUR || 'ascii';

  const opts = {
    scope: 'pilot',
    region: process.env.AZURE_SPEECH_REGION || null,
    outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
    maxChars: 400000,
    dryRun: false,
    force: false
  };

  for (const arg of argv) {
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--force') opts.force = true;
    else if (arg.startsWith('--provider=')) provider = arg.slice(11);
    else if (arg.startsWith('--scope=')) opts.scope = arg.slice(8);
    else if (arg.startsWith('--voice=')) voice = arg.slice(8);
    else if (arg.startsWith('--rate=')) rate = Number(arg.slice(7));
    else if (arg.startsWith('--region=')) opts.region = arg.slice(9);
    else if (arg.startsWith('--max-chars=')) opts.maxChars = Number(arg.slice(12));
    else if (arg.startsWith('--onsets=')) onsetMode = arg.slice(9);
    else if (arg.startsWith('--only=')) opts.only = arg.slice(7).split(',').map((p) => p.trim()).filter(Boolean);
    else if (arg.startsWith('--ipa=')) ipaFlavour = arg.slice(6);
  }

  if (!provider) {
    provider = process.env.GOOGLE_CLOUD_TTS_API_KEY ? 'google' : 'azure';
  }
  if (!VALID_PROVIDERS.has(provider)) {
    throw new Error(`Invalid --provider=${provider}. Use azure or google.`);
  }
  if (!VALID_SCOPES.has(opts.scope)) {
    throw new Error(`Invalid --scope=${opts.scope}. Use ${[...VALID_SCOPES].join(', ')}.`);
  }
  // which way the first sounds were last made is remembered in the manifest: without --onsets the next run
  // keeps that way instead of quietly making the "buh" clips again
  onsetMode = onsetMode || process.env.PHONICS_ONSET_MODE || null;
  if (onsetMode !== null && !VALID_ONSET_MODES.has(onsetMode)) {
    throw new Error(`Invalid --onsets=${onsetMode}. Use ${[...VALID_ONSET_MODES].join(' or ')}.`);
  }
  if (!VALID_IPA_FLAVOURS.has(ipaFlavour)) {
    throw new Error(`Invalid --ipa=${ipaFlavour}. Use ${[...VALID_IPA_FLAVOURS].join(', ')}.`);
  }
  if (provider === 'azure' && !opts.region) {
    throw new Error('AZURE_SPEECH_REGION is not set (or pass --region=<region of your Speech resource>).');
  }

  opts.provider = provider;
  opts.voice = voice || (provider === 'azure' ? 'en-US-JennyNeural' : 'en-US-Neural2-F');
  // Chirp 3 HD voices take plain text, follow an IPA <phoneme>, and give PCM when asked (chirp-onsets.mjs)
  opts.chirp = provider === 'google' && /chirp/i.test(opts.voice);
  opts.rate = rate !== null ? rate : provider === 'azure' ? 0.90 : 0.88;
  opts.rateGiven = rate !== null;
  opts.onsets = onsetMode;
  opts.ipaFlavour = ipaFlavour;
  if (!Number.isFinite(opts.rate) || opts.rate < 0.5 || opts.rate > 1.5) {
    throw new Error(`Invalid --rate=${opts.rate}`);
  }
  if (!Number.isFinite(opts.maxChars) || opts.maxChars <= 0) {
    throw new Error(`Invalid --max-chars=${opts.maxChars}`);
  }
  return opts;
}

async function loadEnvLocal() {
  const envPath = path.resolve(ROOT_DIR, '.env.local');
  if (!existsSync(envPath)) return;
  const raw = await fs.readFile(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function formatAzureRate(rate) {
  const pct = Math.round((rate - 1) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

function ipaForProvider(ipa, provider, flavour) {
  if (provider !== 'google' || flavour === 'raw') return ipa;
  let out = String(ipa).replaceAll('ɡ', 'g').replaceAll('ʧ', 'tʃ').replaceAll('ʤ', 'dʒ');
  if (flavour === 'ascii-r') out = out.replaceAll('ɚ', 'ər').replaceAll('ɝ', 'ɜr').replaceAll('ɹ', 'r');
  return out;
}

function buildSsml(ipa, fallbackText, { provider = 'google', voice = 'en-US-JennyNeural', rate = 0.90 } = {}) {
  const phoneme = `<phoneme alphabet="ipa" ph="${escapeXml(ipa)}">${escapeXml(fallbackText)}</phoneme>`;
  if (provider === 'azure') {
    const rateStr = formatAzureRate(rate);
    return `<speak version="1.0" xml:lang="en-US"><voice name="${escapeXml(voice)}"><prosody rate="${rateStr}">${phoneme}</prosody></voice></speak>`;
  }
  return `<speak>${phoneme}</speak>`;
}

// Chirp 3: plain letters where they say the whole word (a real word), else the IPA the tiles blend.
// (With the voice's own reading of the letters used wherever it is safe, the characters billed stay small.)
const readsFromLetters = (kind, status, spelling) => (kind === 'multi' ? !CLOSED_COMPOUNDS.has(spelling) : (status === 'regular-real' && !AMBIGUOUS_REAL_WORDS.has(spelling)));

export function buildTasksForScope(scope, ssmlOpts = { provider: 'google', voice: 'en-US-Neural2-F', rate: 0.88 }, { onsets = 'pilot', ipaFlavour = 'ascii', chirp = false } = {}) {
  const tasks = [];
  const addedKeys = new Set();

  const pushTask = (task) => {
    if (addedKeys.has(task.key)) return;
    addedKeys.add(task.key);
    for (const other of task.also || []) addedKeys.add(other.key);
    tasks.push({
      ...task,
      // a task may ask for its own speaking speed (RIMES[].ttsRate); the global rate is the default
      ttsRate: Number.isFinite(task.ttsRate) ? task.ttsRate : null,
      plain: Boolean(chirp && task.textMode === 'plain'),
      // Chirp 3 clips arrive as PCM: they are trimmed, brought to one level and cut there (chirp-onsets.mjs)
      encoding: chirp ? 'LINEAR16' : 'MP3',
      ssml: !chirp
        ? buildSsml(ipaForProvider(task.ipa, ssmlOpts.provider, ipaFlavour), task.fallbackText, { ...ssmlOpts, rate: task.ttsRate || ssmlOpts.rate })
        : (task.textMode === 'plain'
          ? task.fallbackText
          : `<speak><phoneme alphabet="ipa" ph="${escapeXml(ipaForProvider(task.ipa, 'google', ipaFlavour))}">${escapeXml(task.fallbackText)}</phoneme></speak>`)
    });
  };

  const addOnset = (onset) => {
    pushTask({
      key: `onset:${onset.id}`,
      kind: 'onset',
      relPath: `audio/onsets/${onset.id}.mp3`,
      fallbackText: onset.previewHint,
      // "pure": the bare consonant (no added vowel); "pilot": the first attempt, with one after plosives
      ipa: onsets === 'pure' ? onset.ipaWord : onset.ipaPilotIsolated,
      needsHumanCheck: onset.needsHumanCheck,
      articulatoryClass: onset.articulatoryClass
    });
  };

  // Chirp 3, 'carrier': one request per source makes the clips of every first sound that shares it (c is k,
  // wh is w). What is received is PCM; the generator cuts it (see the worker) and keeps a .wav, not an .mp3:
  // an MP3 of a clip 40 ms long is mostly codec delay.
  const addCarrierGroups = (list) => {
    for (const group of chirpOnsetGroups(list)) {
      const first = ONSET_BY_ID[group.ids[0]];
      pushTask({
        key: `onset:${group.ids[0]}`,
        also: group.ids.slice(1).map((id) => ({ key: `onset:${id}` })),
        kind: 'onset',
        relPath: `audio/onsets/${group.ids[0]}.wav`,
        textMode: group.plan.phoneme ? 'ipa' : 'plain',
        fallbackText: group.plan.phoneme || group.plan.carrier,
        ipa: group.plan.phoneme || first.ipaWord,
        encoding: 'LINEAR16',
        ttsRate: group.plan.rate || CHIRP_ONSET_RATE,
        carrier: group.source,
        plan: group.plan,
        takes: group.plan.takes || 1,
        needsHumanCheck: group.ids.some((id) => ONSET_BY_ID[id]?.needsHumanCheck),
        articulatoryClass: first.articulatoryClass
      });
    }
  };

  const addOnsets = (list) => {
    if (chirp && onsets === CHIRP_ONSET_MODE) addCarrierGroups(list);
    else for (const onset of list) addOnset(onset);
  };

  const addRime = (rime) => {
    pushTask({
      key: `rime:${rime.id}`,
      kind: 'rime',
      relPath: `audio/rimes/${rime.id}.mp3`,
      fallbackText: rime.previewHint || rime.text,
      ipa: rime.ipa,
      textMode: 'ipa',
      // optional: a slower speed for a rime whose "long" vowel comes out no longer than the short one
      ttsRate: Number.isFinite(rime.ttsRate) ? rime.ttsRate : null,
      needsHumanCheck: false
    });
  };

  const addCard = (card) => {
    pushTask({
      key: card.audioAssets.blend,
      kind: 'word',
      status: card.status,
      relPath: `audio/words/${card.spelling}.mp3`,
      fallbackText: card.spelling,
      ipa: card.ipa,
      textMode: readsFromLetters('word', card.status, card.spelling) ? 'plain' : 'ipa',
      needsHumanCheck: false
    });
  };

  const addMultiWord = (word) => {
    pushTask({
      key: word.naturalAudioKey,
      kind: 'multi',
      relPath: `audio/multi/${word.spelling}.mp3`,
      fallbackText: word.spelling,
      ipa: word.ipa,
      textMode: readsFromLetters('multi', null, word.spelling) ? 'plain' : 'ipa',
      needsHumanCheck: false
    });
  };

  const addSyllablePart = (part) => {
    pushTask({
      key: part.key,
      kind: 'syllable',
      relPath: `audio/syllables/${part.slug}.mp3`,
      fallbackText: part.text,
      ipa: part.ipa,
      textMode: 'ipa',
      needsHumanCheck: false
    });
  };

  if (scope === 'pilot') {
    addOnsets(SINGLE_ONSETS.filter((onset) => PILOT_ONSET_IDS.has(onset.id)));
    for (const rime of RIMES) {
      if (PILOT_RIME_IDS.has(rime.id)) addRime(rime);
    }
    for (const card of APPROVED_CARDS) {
      if (card.allowedModes.modeA && PILOT_WORD_SPELLINGS.has(card.spelling)) {
        addCard(card);
      }
    }
    return tasks;
  }

  if (scope === 'slice1') {
    const sliceRimes = new Set(['am', 'ip']);
    const singleSet = new Set(SINGLE_ONSETS.map((o) => o.id));
    const sliceCards = APPROVED_CARDS.filter(
      (c) => c.allowedModes.modeA && sliceRimes.has(c.rimeId) && singleSet.has(c.onsetId)
    );
    for (const card of sliceCards) {
      addOnsets([ONSET_BY_ID[card.onsetId]]);
      addRime(RIME_BY_ID[card.rimeId]);
    }
    for (const card of sliceCards) addCard(card);
    return tasks;
  }

  if (scope === 'stage1') {
    const singleSet = new Set(SINGLE_ONSETS.map((o) => o.id));
    addOnsets(SINGLE_ONSETS);
    for (const rime of RIMES) {
      if (STAGE1_UNIT_IDS.has(rime.unitId)) addRime(rime);
    }
    for (const card of APPROVED_CARDS) {
      if (card.allowedModes.modeA && STAGE1_UNIT_IDS.has(card.unitId) && singleSet.has(card.onsetId)) {
        addCard(card);
      }
    }
    return tasks;
  }

  if (scope === 'onsets') {
    addOnsets(ONSETS);
    return tasks;
  }

  if (scope === 'rimes') {
    for (const rime of RIMES) addRime(rime);
    return tasks;
  }

  if (scope === 'stage2' || scope === 'all') {
    addOnsets(ONSETS);
    for (const rime of RIMES) addRime(rime);
    for (const card of APPROVED_CARDS) {
      if (card.allowedModes.modeA) addCard(card);
    }
  }

  if (scope === 'multi' || scope === 'all') {
    for (const part of UNIQUE_SYLLABLE_PARTS) addSyllablePart(part);
    for (const word of CURATED_MULTI_WORDS) addMultiWord(word);
  }

  return tasks;
}

export function computeTaskHash(task, { provider = 'google', voice, rate }) {
  const payload = JSON.stringify({
    provider,
    voice,
    ssml: task.ssml,
    // Chirp 3: the same string is either plain text or SSML, and a first sound arrives as PCM and is cut
    // only a Chirp 3 task carries these: an Azure or Neural2 clip keeps the hash it always had
    ...(task.encoding === 'LINEAR16' ? {
      plain: Boolean(task.plain),
      encoding: task.encoding,
      taskRate: task.ttsRate || null,
      cut: task.plan ? [CHIRP_CUT_VERSION, task.plan.rule, task.plan.lead, task.takes] : [CHIRP_TRIM_VERSION, 'trim']
    } : {}),
    speakingRate: rate,
    audioEncoding: 'MP3',
    dataVersion: DATA_VERSION
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

async function readManifest() {
  if (!existsSync(MANIFEST_PATH)) {
    return { version: 2, provider: null, dataVersion: DATA_VERSION, voice: null, generatedAt: null, files: {} };
  }
  const raw = await fs.readFile(MANIFEST_PATH, 'utf8');
  return JSON.parse(raw);
}

async function writeManifestAtomic(manifest) {
  await fs.mkdir(path.dirname(MANIFEST_PATH), { recursive: true });
  const tmp = `${MANIFEST_PATH}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  await fs.rename(tmp, MANIFEST_PATH);
}

function isValidMp3Buffer(buf) {
  if (!buf || buf.length < 512) return false;
  const hasId3 = buf.subarray(0, 3).toString('ascii') === 'ID3';
  const hasSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  return hasId3 || hasSync;
}

let cachedAzureToken = null;

function getAzureAuthHeaders({ forceRefresh = false } = {}) {
  if (process.env.AZURE_SPEECH_KEY) {
    return { 'Ocp-Apim-Subscription-Key': process.env.AZURE_SPEECH_KEY };
  }
  if (!cachedAzureToken || forceRefresh) {
    cachedAzureToken = execFileSync(
      'wsl.exe',
      [
        '-d',
        'Ubuntu',
        '--',
        '/home/light/.local/bin/az',
        'account',
        'get-access-token',
        '--resource',
        'https://cognitiveservices.azure.com',
        '--query',
        'accessToken',
        '-o',
        'tsv'
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    ).trim();
  }
  if (!cachedAzureToken) {
    throw new Error('Failed to retrieve Azure AD Speech token via WSL az CLI');
  }
  const resourceId = process.env.AZURE_SPEECH_RESOURCE_ID;
  if (!resourceId) {
    throw new Error('AZURE_SPEECH_RESOURCE_ID is not set: give the Speech resource this app may bill (in .env.local or the shell).');
  }
  return { Authorization: `Bearer aad#${resourceId}#${cachedAzureToken}` };
}

let nextGoogleStartAt = 0;

async function synthesizeGoogleWithRetry(task, { apiKey, token, project, voice, rate }) {
  // either an API key in the URL, or (as on the VM) a short-lived access token in a header; the key and the
  // token are read from the environment only and are never logged
  const auth = token
    ? { headers: { Authorization: `Bearer ${token}`, ...(project ? { 'x-goog-user-project': project } : {}) }, query: '' }
    : { headers: {}, query: `?key=${encodeURIComponent(apiKey)}` };
  const url = `https://texttospeech.googleapis.com/v1/text:synthesize${auth.query}`;
  const body = JSON.stringify({
    // Chirp 3: plain text is sent as text (the voice's own reading of the letters); everything else as SSML
    input: task.plain ? { text: task.ssml } : { ssml: task.ssml },
    voice: { languageCode: 'en-US', name: voice },
    audioConfig: { audioEncoding: task.encoding || 'MP3', speakingRate: task.ttsRate || rate }
  });

  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // at most one request starting per second
    const waitPace = nextGoogleStartAt - Date.now();
    if (waitPace > 0) await new Promise((r) => setTimeout(r, waitPace));
    nextGoogleStartAt = Date.now() + GOOGLE_MIN_INTERVAL_MS;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth.headers },
      body
    });

    if (res.ok) {
      const json = await res.json();
      if (!json.audioContent) {
        throw new Error(`Empty audioContent for ${task.key}`);
      }
      return Buffer.from(json.audioContent, 'base64');
    }

    const retryable = res.status === 429 || res.status >= 500;
    const errBody = await res.text().catch(() => '');
    if (!retryable || attempt === maxAttempts) {
      throw new Error(`Google TTS HTTP ${res.status} for ${task.key}: ${errBody.slice(0, 200)}`);
    }

    const retryAfterSec = Number(res.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
      ? retryAfterSec * 1000
      : 1000 * Math.pow(2, attempt - 1);
    await new Promise((r) => setTimeout(r, waitMs));
  }
  throw new Error(`Exhausted retries for ${task.key}`);
}

async function synthesizeAzureWithRetry(task, { region, outputFormat }) {
  const url = `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;
  const maxAttempts = 5;
  let forceRefresh = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const authHeaders = getAzureAuthHeaders({ forceRefresh });
    forceRefresh = false;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': outputFormat,
        'User-Agent': 'phonics-play-generator'
      },
      body: task.ssml
    });

    if (res.ok) {
      const arrayBuf = await res.arrayBuffer();
      return Buffer.from(arrayBuf);
    }

    if (res.status === 401 && !process.env.AZURE_SPEECH_KEY && attempt < maxAttempts) {
      forceRefresh = true;
      continue;
    }

    const retryable = res.status === 429 || res.status >= 500;
    const errBody = await res.text().catch(() => '');
    if (!retryable || attempt === maxAttempts) {
      throw new Error(`Azure TTS HTTP ${res.status} for ${task.key}: ${errBody.slice(0, 200)}`);
    }

    const retryAfterSec = Number(res.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
      ? retryAfterSec * 1000
      : 800 * Math.pow(2, attempt - 1);
    await new Promise((r) => setTimeout(r, waitMs));
  }
  throw new Error(`Exhausted retries for ${task.key}`);
}

async function main() {
  await loadEnvLocal();
  const opts = parseArgs(process.argv.slice(2));
  const manifest = await readManifest();
  // without --rate: the rate the set was made with (kept in the manifest), so that a run does not make
  // everything again by accident
  if (!opts.rateGiven && manifest.provider === opts.provider && Number.isFinite(manifest.rate)) opts.rate = manifest.rate;
  // --onsets wins; else the way the first sounds were made last time with THIS voice (kept in the manifest);
  // else the pilot way (Azure and the older voices) or, for Chirp 3, from a carrier
  const remembered = manifest.voice === opts.voice && VALID_ONSET_MODES.has(manifest.onsetMode) ? manifest.onsetMode : null;
  const onsetMode = opts.onsets || remembered || (opts.chirp ? CHIRP_ONSET_MODE : 'pilot');
  const tasks = buildTasksForScope(opts.scope, {
    provider: opts.provider,
    voice: opts.voice,
    rate: opts.rate
  }, { onsets: onsetMode, ipaFlavour: opts.ipaFlavour, chirp: opts.chirp });

  const pending = [];
  let skippedCount = 0;

  for (const task of tasks) {
    // --only: just these clips (by the start of their key), e.g. to make a few faulty ones again
    if (opts.only && !opts.only.some((prefix) => task.key.startsWith(prefix))) continue;
    const hash = computeTaskHash(task, opts);
    const existing = manifest.files?.[task.key];
    const absPath = path.resolve(PUBLIC_DIR, task.relPath);
    // a first sound made from a shared source is up to date only when every clip of that source is
    const alsoCurrent = (task.also || []).every((other) => manifest.files?.[other.key]?.hash === hash);
    if (!opts.force && existing && existing.hash === hash && alsoCurrent && existsSync(absPath)) {
      skippedCount += 1;
    } else {
      pending.push({ ...task, hash, absPath, action: existing ? 'regenerate' : 'new' });
    }
  }

  const totalChars = tasks.reduce((sum, t) => sum + t.ssml.length, 0);
  // what a run can cost at the very most: a first sound is asked for several times (takes), and a word the voice
  // got wrong up to CHIRP_RETRIES times more — every request is billed, and the ledger is booked for this figure
  const requestsOf = (t) => (t.encoding === 'LINEAR16' ? (t.plan ? (t.takes || 1) : 1 + CHIRP_RETRIES) : 1);
  const pendingChars = pending.reduce((sum, t) => sum + t.ssml.length * requestsOf(t), 0);
  const pendingRequests = pending.reduce((sum, t) => sum + requestsOf(t), 0);
  const plainTextChars = pending.reduce((sum, t) => sum + (t.plain ? t.ssml.length * requestsOf(t) : 0), 0);

  console.log('');
  console.log(`=== Phonics Play Audio Generator (provider=${opts.provider}, scope=${opts.scope}) ===`);
  console.log(`Voice: ${opts.voice} | Rate: ${opts.rate} | DataVersion: ${DATA_VERSION}${tasks.some((t) => t.kind === 'onset') ? ` | first sounds: ${onsetMode}` : ''}${opts.provider === 'google' ? ` | IPA: ${opts.ipaFlavour}` : ''}`);
  console.log(`Total scope items: ${tasks.length} (cached skip: ${skippedCount}, to synthesize: ${pending.length} in ${pendingRequests} requests)`);
  console.log(`Characters this run, at the most: ${pendingChars.toLocaleString()} / cap ${opts.maxChars.toLocaleString()} (of which plain text: ${plainTextChars.toLocaleString()})${opts.only ? ` — only ${opts.only.join(', ')}` : ''}`);
  console.log(`Full scope total characters: ${totalChars.toLocaleString()}`);

  if (opts.dryRun) {
    const humanCheckCount = tasks.filter((t) => t.needsHumanCheck).length;
    console.log(`Pilot blind-listening review flagged items: ${humanCheckCount}`);
    console.log('[Dry-run complete: no API calls made]');
    console.log(`[plan] ${pendingRequests} clips, ${pendingChars} characters`);
    return;
  }

  if (pending.length === 0) {
    if (opts.scope === 'all') {
      // what belongs to the set: every key, also the first sounds that share another's clip (c is k, wh is w)
      const validKeys = new Set(tasks.flatMap((t) => [t.key, ...(t.also || []).map((other) => other.key)]));
      let pruned = 0;
      for (const key of Object.keys(manifest.files)) {
        if (!validKeys.has(key)) {
          const staleRel = manifest.files[key]?.path || '';
          delete manifest.files[key];
          pruned += 1;
          // the file goes only when no clip that stays points at it (c and k share one file, so do w and wh)
          const stalePath = path.resolve(PUBLIC_DIR, staleRel);
          if (staleRel && !Object.values(manifest.files).some((entry) => entry?.path === staleRel) && stalePath.startsWith(PUBLIC_DIR) && existsSync(stalePath)) {
            await fs.unlink(stalePath).catch(() => {});
          }
        }
      }
      if (pruned > 0) {
        manifest.generatedAt = new Date().toISOString();
        await writeManifestAtomic(manifest);
        console.log(`Pruned ${pruned} obsolete audio entries.`);
      }
    }
    console.log('All items are already up to date.');
    return;
  }

  if (pendingChars > opts.maxChars) {
    throw new Error(
      `Aborted: pending characters (${pendingChars}) exceed --max-chars (${opts.maxChars}).`
    );
  }

  let googleApiKey = null;
  const googleToken = process.env.GOOGLE_TTS_ACCESS_TOKEN || null;
  const googleProject = process.env.GOOGLE_TTS_USER_PROJECT || null;
  if (opts.provider === 'google') {
    googleApiKey = process.env.GOOGLE_CLOUD_TTS_API_KEY || null;
    if (!googleApiKey && !googleToken) {
      throw new Error('Missing GOOGLE_CLOUD_TTS_API_KEY (or GOOGLE_TTS_ACCESS_TOKEN) in environment or .env.local');
    }
  } else {
    // Pre-fetch token synchronously once before spinning concurrent workers
    getAzureAuthHeaders();
  }

  manifest.version = 2;
  manifest.provider = opts.provider;
  manifest.dataVersion = DATA_VERSION;
  manifest.voice = opts.voice;
  manifest.rate = opts.rate;
  if (tasks.some((t) => t.kind === 'onset')) manifest.onsetMode = onsetMode;

  const CONCURRENCY = opts.provider === 'azure' ? 6 : 3;
  let cursor = 0;
  let completed = 0;
  let billed = 0;
  let billedChars = 0;
  let firstError = null;
  let warnedNoEncoder = false;

  async function worker() {
    while (cursor < pending.length) {
      const idx = cursor++;
      const item = pending[idx];
      try {
      // one request; what it was answered for is billed at once (a clip that turns out unusable all the same)
      // one request, at the given speaking rate (the voice answers the same request with the same recording in
      // a quarter of the cases, so another take is asked a touch faster or slower — takeRateFactor); what it was
      // answered for is billed at once (a clip that turns out unusable all the same)
      const requestClip = async (rate = opts.rate) => {
        const buf = opts.provider === 'azure'
          ? await synthesizeAzureWithRetry(item, {
              region: opts.region,
              outputFormat: opts.outputFormat
            })
          : await synthesizeGoogleWithRetry(item, {
              apiKey: googleApiKey,
              token: googleToken,
              project: googleProject,
              voice: opts.voice,
              rate
            });
        billed += 1;
        billedChars += item.ssml.length;
        return buf;
      };

      let clipBuf;
      let relPath = item.relPath;
      let note;
      if (item.encoding !== 'LINEAR16') {
        clipBuf = await requestClip();
        if (!isValidMp3Buffer(clipBuf)) {
          throw new Error(`Invalid MP3 buffer (${clipBuf.length}B) for ${item.key}`);
        }
      } else if (item.plan) {
        // Chirp 3 first sound: several takes of the carrier, each cut where its vowel begins; pickTake keeps the
        // one that has the right length and has not become the vowel. Every uncut take stays outside public/
        // (audio-src/), so that the cut can be done again without a new request.
        const srcDir = path.resolve(ROOT_DIR, 'audio-src', opts.voice);
        await fs.mkdir(srcDir, { recursive: true });
        const takes = [];
        const count = item.takes || 1;
        for (let n = 1; n <= count; n += 1) {
          const raw = await requestClip((item.ttsRate || opts.rate) * takeRateFactor(n));
          const { x, rate } = parseWav(raw);
          await fs.writeFile(path.join(srcDir, n === 1 ? `${item.carrier}.wav` : `${item.carrier}.${n}.wav`), raw);
          try {
            const cut = cutOnset(x, rate, item.plan);
            takes.push({ n, ...cut, full: x, lengthMs: (cut.x.length / rate) * 1000 });
          } catch (error) {
            takes.push({ n, error: error.message });
          }
        }
        const picked = pickTake(takes, item.plan);
        if (!picked.take) {
          throw new Error(`No usable take of "${item.carrier}" for ${item.key}: ${takes.map((t) => t.error).join('; ')}`);
        }
        const { take: best, cut: chosen, how } = picked;
        clipBuf = encodeWav(finishOnset(chosen), best.rate);
        const keptMs = Math.round((chosen.x.length / best.rate) * 1000);
        note = `carrier "${item.carrier}", take ${best.n} of ${takes.length}: ${keptMs} ms (${item.plan.rule}; takes ${takes.map((t) => (t.error ? 'x' : Math.round(t.lengthMs))).join('/')})${how === 'ok' ? '' : `, ${how}`}`;
        console.log(`  ${item.key}: ${note}`);
      } else {
        // Chirp 3 word, syllable or rime: the raw clip's long silences are cut, its peak brought to one level,
        // and it is encoded as MP3 (ffmpeg) — or kept as a .wav where there is no encoder. A clip the voice cut
        // short (it happens to about one in fifteen), or whose p, t or k came out without its breath, is asked
        // for again up to CHIRP_RETRIES times at slightly other rates; what there is in the end is kept and said.
        // the sound the word starts with (a stress mark may come first): a p, t or k needs its breath, a voiceless
        // fricative or affricate its noise
        const firstSound = String(item.ipa || '').replace(/^ˈ/, '')[0] || '';
        const minBreath = 'ptk'.includes(firstSound) ? MIN_BREATH_MS : 'fsʃθʧh'.includes(firstSound) ? MIN_FRICATION_MS : null;
        let first = null;
        let kept = null;
        const tries = [];
        for (let attempt = 0; attempt <= CHIRP_RETRIES; attempt += 1) {
          const pcm = parseWav(await requestClip(opts.rate * takeRateFactor(attempt + 1)));
          const ending = clipEnding(pcm.x, pcm.rate, item.ipa);
          const breath = minBreath !== null ? breathMs(pcm.x, pcm.rate) : null;
          const fault = ending.truncated
            ? `cut short by the voice (${Math.round(ending.endRelDb)} dB at its end)`
            : (breath !== null && breath < minBreath ? `${'ptk'.includes(firstSound) ? 'no breath on' : 'noise too short on'} the first sound (${Math.round(breath)} ms)` : null);
          tries.push(fault || 'ok');
          if (!first) first = { ...pcm, fault };
          if (!fault) {
            kept = { ...pcm, fault };
            break;
          }
        }
        const use = kept || first;
        const y = normalize(applyFades(trimWord(use.x, use.rate), use.rate));
        clipBuf = encodeMp3(y, use.rate);
        if (!clipBuf) {
          clipBuf = encodeWav(y, use.rate);
          relPath = relPath.replace(/\.mp3$/, '.wav');
          if (!warnedNoEncoder) {
            warnedNoEncoder = true;
            console.log('  no MP3 encoder on this machine: the clips are kept as .wav');
          }
        } else if (!isValidMp3Buffer(clipBuf)) {
          throw new Error(`Invalid MP3 buffer (${clipBuf.length}B) for ${item.key}`);
        }
        if (use.fault) {
          note = `${use.fault} in all ${tries.length} tries — kept, to be heard`;
          console.log(`  ${item.key}: ${note}`);
        } else if (tries.length > 1) {
          note = `${tries.slice(0, -1).join(', ')} — good on try ${tries.length}`;
        }
      }

      // (a .wav fallback has its own path: write there, not where the .mp3 would have gone)
      const absPath = path.resolve(PUBLIC_DIR, relPath);
      await fs.mkdir(path.dirname(absPath), { recursive: true });
      const tmpPath = `${absPath}.tmp`;
      await fs.writeFile(tmpPath, clipBuf);
      await fs.rename(tmpPath, absPath);

      manifest.files[item.key] = {
        path: relPath,
          hash: item.hash,
          ipa: item.ipa,
          kind: item.kind,
          needsHumanCheck: Boolean(item.needsHumanCheck),
          ...(note ? { note } : {})
        };
        for (const other of item.also || []) {
          manifest.files[other.key] = { ...manifest.files[item.key] };
        }
        completed += 1;
        if (completed % 25 === 0 || completed === pending.length) {
          manifest.generatedAt = new Date().toISOString();
          await writeManifestAtomic(manifest);
          console.log(`Progress: ${completed} / ${pending.length}`);
        }
      } catch (error) {
        firstError = firstError || error;
        throw error;
      }
    }
  }

  // every worker is awaited, also when one fails, so that the count of what was billed is complete
  const settled = await Promise.allSettled(Array.from({ length: Math.min(CONCURRENCY, pending.length) }, worker));
  // what the provider was asked for (billed), not only what could be saved: a free-tier ledger must know both
  const usageLine = `[usage] billed ${billed} requests, ${billedChars} SSML characters, ${completed} clips saved`;
  if (settled.some((r) => r.status === 'rejected')) {
    // a failed run says what it cost all the same: the ledger must not be told "nothing was used"
    manifest.generatedAt = new Date().toISOString();
    await writeManifestAtomic(manifest).catch(() => {});
    console.log(usageLine);
    throw firstError;
  }

  if (opts.scope === 'all') {
    const validKeys = new Set(tasks.flatMap((t) => [t.key, ...(t.also || []).map((other) => other.key)]));
    for (const key of Object.keys(manifest.files)) {
      if (!validKeys.has(key)) {
        const staleRel = manifest.files[key]?.path || '';
        delete manifest.files[key];
        const stalePath = path.resolve(PUBLIC_DIR, staleRel);
        if (staleRel && !Object.values(manifest.files).some((entry) => entry?.path === staleRel) && stalePath.startsWith(PUBLIC_DIR) && existsSync(stalePath)) {
          await fs.unlink(stalePath).catch(() => {});
        }
      }
    }
  }

  manifest.generatedAt = new Date().toISOString();
  await writeManifestAtomic(manifest);
  console.log(`Done! ${pending.length} clips synthesized. Manifest updated at ${MANIFEST_PATH}`);
  console.log(`[usage] billed ${billed} requests, ${billedChars} SSML characters, ${completed} clips saved`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error('Error:', err.message);
    process.exit(1);
  });
}
