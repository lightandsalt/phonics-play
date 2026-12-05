import {
  DATA_VERSION,
  ONSETS,
  SINGLE_ONSETS,
  BOOK4_ONSETS,
  UNITS,
  RIMES,
  ONSET_BY_ID,
  RIME_BY_ID,
  DEFAULT_ENABLED_RIMES,
  APPROVED_CARDS
} from './approved-decks.js';
import {
  getModeADeckForRime,
  getModeADeckForOnset,
  getTransferDeck,
  getTransferLine,
  getCuratedMultiDeck,
  buildDynamicTrain,
  validateAndBuildModeBQuestion,
  validateAndBuildMultiQuizQuestion,
  checkMultiQuizAnswer,
  shuffleArray,
  formatSegmentDisplay,
  formatCardWordDisplay
} from './phonics-rules.js';
import { renderMonsterSvg } from './monsters.js';
import { audioEngine } from './audio-engine.js';
import {
  STAGE_META,
  getStageNumber,
  getPronunciationTipForCard,
  PHONICS_GUIDE_TABS
} from './phonics-guide.js';

const STORAGE_KEY = 'phonics_play_v2';

// Resume records = "where the child stopped in each of the recently used decks", so a reload,
// an accidentally closed tab or a detour to another activity never wipes the ⭐ / 📌 marks.
// A record that only remembers a position is kept for the last few decks; a record with ⭐ / 📌 is never
// dropped to make room for one of those (until RESUME_MAX_MARKED of them exist — then the oldest goes).
const RESUME_MAX_DECKS = 8;
const RESUME_MAX_MARKED = 60;

const resumeHasMarks = (record) => Object.keys(record?.statuses || {}).length > 0;

function sanitizeResumeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = { currentId: null, retryPass: false, statuses: {}, ids: null, savedAt: 0 };
  if (raw.statuses && typeof raw.statuses === 'object') {
    for (const [id, st] of Object.entries(raw.statuses)) {
      if (typeof id === 'string' && (st === 'done' || st === 'retry')) out.statuses[id] = st;
    }
  }
  if (typeof raw.currentId === 'string') out.currentId = raw.currentId;
  out.retryPass = Boolean(raw.retryPass);
  if (Array.isArray(raw.ids)) out.ids = raw.ids.filter((id) => typeof id === 'string').slice(0, 60);
  out.savedAt = Number.isFinite(raw.savedAt) ? raw.savedAt : 0;
  return out;
}

function sanitizeResume(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  const entries = Object.entries(raw).filter(([key]) => typeof key === 'string' && key.length <= 600);
  // the same two limits as when saving: the newest records with ⭐ / 📌 (up to RESUME_MAX_MARKED), then the
  // newest that only remember a position (up to RESUME_MAX_DECKS). Sorting by marks alone cut the newest ones
  // first whenever there were more than the limit.
  const age = (entry) => Number(entry[1]?.savedAt) || 0;
  entries.sort((a, b) => Number(resumeHasMarks(b[1])) - Number(resumeHasMarks(a[1])) || age(b) - age(a));
  let plain = 0;
  for (const [key, rec] of entries) {
    if (resumeHasMarks(rec)) {
      if (Object.keys(out).length >= RESUME_MAX_MARKED) continue;
    } else if (plain >= RESUME_MAX_DECKS) continue;
    const clean = sanitizeResumeRecord(rec);
    if (clean) { out[key] = clean; if (!resumeHasMarks(rec)) plain += 1; }
  }
  return out;
}

function createDefaultState() {
  return {
    schemaVersion: 3,
    dataVersion: DATA_VERSION,
    appMode: 'read', // 'read' | 'quiz'
    syllableCount: 1, // 1 | 2 | 3
    subMode: 'rime-master', // 'rime-master' | 'onset-master' | 'transfer'
    trainMode: 'curated', // 'curated' | 'nonsense'
    // the four pages of the activity map and what each one is showing:
    readPage: 'fixed', // 'fixed' (소리 고정) | 'mix' (섞어 읽기) | 'nonsense' (몬스터 기차)
    readLength: 1, // 1 | 2 | 3 — cards per word on the reading pages
    // each reading page that can have one-card words remembers its own word length (saved): the monster
    // trains start at two cards and must not turn "소리 고정" into a train when the child comes back
    readLengths: { fixed: 1, mix: 1 },
    fixedIndex: 1, // 0 | 1 | 2 — the card that stays fixed on "소리 고정" (the third: three-card words only)
    quizLength: 1, // 1 | 2 | 3 — cards per word in the sound quiz
    quizFocus: 'onset', // 'onset' | 'rime' | 'mixed'
    includeBook4Onsets: false,
    selectedRimeId: 'am',
    selectedOnsetId: 'b',
    enabledRimes: [...DEFAULT_ENABLED_RIMES],
    masterOrder: 'ordered', // 'ordered' | 'shuffle'
    trainOrder: 'ordered', // 'ordered' | 'shuffle' — the lists of the two/three-card real-word trains
    mixOrder: 'shuffle', // 'ordered' | 'shuffle' — how the endless one-card line of "섞어 읽기" deals
    uppercase: false,
    wordFilter: 'all', // 'all' | 'real' | 'nonsense'
    deckStrictness: 'full', // 'full' | 'strict'
    showParentTips: true,
    sfxEnabled: true,
    parentPreviewEnabled: false,
    resume: {}, // deckKey -> { currentId, retryPass, statuses, ids, savedAt }
    totalStars: 0,
    transferClearedCount: 0,
    masteredRimes: [],
    masteredOnsets: [],
    masteredMultiIds: [],
    quizCorrectCount: 0,
    quizStreak: 0,
    bestQuizStreak: 0
  };
}

function loadState() {
  const defaults = createDefaultState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    const validRimes = new Set(RIMES.map((r) => r.id));
    const enabledRimes = Array.isArray(parsed.enabledRimes)
      ? parsed.enabledRimes.filter((id) => validRimes.has(id))
      : defaults.enabledRimes;
    const safeEnabled = enabledRimes.length > 0 ? enabledRimes : defaults.enabledRimes;

    const includeBook4Onsets = Boolean(parsed.includeBook4Onsets);
    const validOnset = ONSET_BY_ID[parsed.selectedOnsetId];
    const safeOnsetId =
      validOnset && (includeBook4Onsets || validOnset.book === 2)
        ? parsed.selectedOnsetId
        : defaults.selectedOnsetId;

    const appMode = parsed.appMode === 'quiz' ? 'quiz' : 'read';
    const syllableCount = [1, 2, 3].includes(Number(parsed.syllableCount)) ? Number(parsed.syllableCount) : 1;
    const subMode = ['rime-master', 'onset-master', 'transfer'].includes(parsed.subMode)
      ? parsed.subMode
      : defaults.subMode;
    const trainMode = parsed.trainMode === 'nonsense' ? 'nonsense' : 'curated';
    const lengthOf = (value, fallback) => [1, 2, 3].includes(Number(value)) ? Number(value) : fallback;
    // records saved before the four-page map: work out which page and options they belong to
    const legacyPage =
      appMode === 'quiz' ? 'fixed' // a record saved on the quiz page says nothing about the reading page
        : syllableCount === 1 ? (subMode === 'transfer' ? 'mix' : 'fixed')
          : trainMode === 'nonsense' ? 'nonsense' : 'mix';
    // …and the quiz's own length: what they were quizzed on if the record was saved on the quiz, else one card
    const legacyQuizLength = appMode === 'quiz' ? syllableCount : 1;
    const page = ['fixed', 'mix', 'nonsense'].includes(parsed.readPage) ? parsed.readPage : legacyPage;
    const readLength = parsed.readLength === undefined ? syllableCount : lengthOf(parsed.readLength, syllableCount);
    // records saved before each page kept its own length: the saved length belongs to the page it was saved on
    const savedLengths = parsed.readLengths && typeof parsed.readLengths === 'object' ? parsed.readLengths : {};

    return {
      ...defaults,
      appMode,
      syllableCount,
      subMode,
      trainMode,
      readPage: page,
      readLength,
      readLengths: {
        fixed: lengthOf(savedLengths.fixed, page === 'fixed' ? readLength : 1),
        mix: lengthOf(savedLengths.mix, page === 'mix' ? readLength : 1)
      },
      fixedIndex: parsed.fixedIndex === undefined ? (subMode === 'onset-master' ? 0 : 1) : lengthOf(Number(parsed.fixedIndex) + 1, 2) - 1,
      quizLength: parsed.quizLength === undefined ? legacyQuizLength : lengthOf(parsed.quizLength, legacyQuizLength),
      quizFocus: ['onset', 'rime', 'mixed'].includes(parsed.quizFocus) ? parsed.quizFocus : 'onset',
      includeBook4Onsets,
      selectedRimeId: safeEnabled.includes(parsed.selectedRimeId)
        ? parsed.selectedRimeId
        : safeEnabled[0],
      selectedOnsetId: safeOnsetId,
      enabledRimes: safeEnabled,
      masterOrder: parsed.masterOrder === 'shuffle' ? 'shuffle' : 'ordered',
      trainOrder: parsed.trainOrder === 'shuffle' ? 'shuffle' : 'ordered',
      mixOrder: parsed.mixOrder === 'ordered' ? 'ordered' : 'shuffle',
      uppercase: Boolean(parsed.uppercase),
      wordFilter: ['all', 'real', 'nonsense'].includes(parsed.wordFilter) ? parsed.wordFilter : 'all',
      deckStrictness: parsed.deckStrictness === 'strict' ? 'strict' : 'full',
      showParentTips: parsed.showParentTips === undefined ? true : Boolean(parsed.showParentTips),
      resume: sanitizeResume(parsed.resume),
      sfxEnabled: parsed.sfxEnabled !== undefined ? Boolean(parsed.sfxEnabled) : true,
      parentPreviewEnabled: Boolean(parsed.parentPreviewEnabled),
      totalStars: Number.isFinite(parsed.totalStars) && parsed.totalStars >= 0 ? parsed.totalStars : 0,
      transferClearedCount:
        Number.isFinite(parsed.transferClearedCount) && parsed.transferClearedCount >= 0
          ? parsed.transferClearedCount
          : 0,
      masteredRimes: Array.isArray(parsed.masteredRimes)
        ? [...new Set(parsed.masteredRimes.filter((id) => validRimes.has(id)))]
        : [],
      masteredOnsets: Array.isArray(parsed.masteredOnsets)
        ? [...new Set(parsed.masteredOnsets.filter((id) => Boolean(ONSET_BY_ID[id])))]
        : [],
      masteredMultiIds: Array.isArray(parsed.masteredMultiIds)
        ? [...new Set(parsed.masteredMultiIds.filter((id) => typeof id === 'string'))]
        : [],
      quizCorrectCount:
        Number.isFinite(parsed.quizCorrectCount) && parsed.quizCorrectCount >= 0
          ? parsed.quizCorrectCount
          : 0,
      quizStreak: Number.isFinite(parsed.quizStreak) && parsed.quizStreak >= 0 ? parsed.quizStreak : 0,
      bestQuizStreak:
        Number.isFinite(parsed.bestQuizStreak) && parsed.bestQuizStreak >= 0
          ? parsed.bestQuizStreak
          : 0
    };
  } catch {
    return defaults;
  }
}

// Some embedded / locked-down browsers deny storage. The app still works, but the parent
// must be told instead of silently losing every setting on the next load.
function detectStorageAvailable() {
  try {
    const probe = `${STORAGE_KEY}__probe`;
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

let storageAvailable = detectStorageAvailable();
let storageWarned = false;

function showStorageWarning() {
  if (storageWarned) return;
  storageWarned = true;
  if (el.storageWarnBox) el.storageWarnBox.hidden = false;
  showToast('이 브라우저에서는 기록 저장이 막혀 있어요. 설정이 유지되지 않습니다.', 5200);
}

function saveState(nextState) {
  snapshotResume(nextState);
  if (!storageAvailable) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    storageAvailable = false;
    showStorageWarning();
  }
}

// A deck's identity, built from the settings that determine its cards. Computed ONLY when a deck is
// built; the built deck then remembers its own key (session.resumeKey), so a save can never file one
// deck's marks under another deck's key (e.g. right after the parent picks a different sound).
// Which sounds are switched on is part of it for every deck that draws from all of them (섞어 읽기,
// trains, and "소리 고정" on one onset, whose cards come from every enabled rime). The deck of "소리 고정"
// on one RIME takes its cards from that rime and the onsets only, so for it the list is left out: until
// 2026-11-30 it was in the key, and switching one unrelated sound on or off hid every ⭐ / 📌 of the deck.
function deckScope({ rimes = true } = {}) {
  const base = `${state.wordFilter}|${state.deckStrictness}|${state.includeBook4Onsets ? 'b4' : 'b2'}`;
  return rimes ? `${base}|${getOrderedEnabledRimes().join(',')}` : base;
}

function deckResumeKey() {
  if (state.appMode === 'read' && state.syllableCount === 1) {
    if (state.subMode === 'rime-master') return `s1|rime|${state.selectedRimeId}|${deckScope({ rimes: false })}`;
    if (state.subMode === 'onset-master') return `s1|onset|${state.selectedOnsetId}|${deckScope()}`;
    return mixResumeKey(Boolean(session.transferFocused));
  }
  if (state.appMode === 'read' && state.syllableCount >= 2) {
    return state.trainMode === 'curated' ? `train|${state.syllableCount}|${deckScope()}` : null;
  }
  return null;
}

function mixResumeKey(focused) {
  return `s1|mix|${focused ? 'focus' : 'line'}|${deckScope()}`;
}

// Records of a rime deck saved before its key lost the list of enabled sounds ("s1|rime|am|…|am,ap,…"):
// the newest of them is moved to the key the deck has now, so the marks made before are found again.
function takeLegacyResumeRecord(key) {
  if (typeof key !== 'string' || !key.startsWith('s1|rime|') || !state.resume) return null;
  const prefix = `${key}|`;
  const olds = Object.keys(state.resume).filter((k) => k.startsWith(prefix));
  if (olds.length === 0) return null;
  // Every record kept under an earlier key of this deck goes into one. The marks are united — a card marked in
  // any of them stays marked — and the position comes from the newest record that has one. (Keeping only the
  // newest record lost the ⭐ when the newest one merely remembered a position.)
  const byAge = (a, b) => (state.resume[a]?.savedAt || 0) - (state.resume[b]?.savedAt || 0);
  const merged = { currentId: null, retryPass: false, statuses: {}, ids: null, savedAt: 0 };
  for (const k of [...olds].sort(byAge)) {
    const rec = state.resume[k] || {};
    Object.assign(merged.statuses, rec.statuses || {});
    if (rec.currentId) {
      merged.currentId = rec.currentId;
      merged.retryPass = Boolean(rec.retryPass);
      merged.ids = Array.isArray(rec.ids) ? rec.ids : null;
    }
    merged.savedAt = Math.max(merged.savedAt, rec.savedAt || 0);
  }
  const map = { ...state.resume };
  for (const k of olds) delete map[k];
  map[key] = merged;
  state.resume = map;
  return merged;
}

/**
 * File the marks of every deck that currently lives in memory under ITS OWN key.
 * Both the 1-syllable deck and the word-train deck keep their records even while the
 * child is playing another activity.
 */
function snapshotResume(nextState) {
  const map = { ...(nextState.resume && typeof nextState.resume === 'object' ? nextState.resume : {}) };
  let changed = false;

  const upsert = (key, deck, statusMap, currentIndex, retryPass, ids) => {
    if (!key || !deck || !deck.length) return;
    const statuses = {};
    for (const [id, st] of statusMap) {
      if (st === 'done' || st === 'retry') statuses[id] = st;
    }
    const endlessLine = typeof key === 'string' && key.startsWith('s1|mix|line');
    // Nothing to resume — no ⭐ / 📌 and still on the first card — drop the record instead of storing an
    // empty one. Otherwise the position is kept on its own (a reload must not send the child back to the
    // first card), and the endless line always keeps its dealt cards: a fresh deal would be a different line.
    if (Object.keys(statuses).length === 0 && currentIndex === 0 && !endlessLine) {
      if (map[key]) {
        delete map[key];
        changed = true;
      }
      return;
    }
    map[key] = {
      currentId: deck[currentIndex]?.id || null,
      retryPass: Boolean(retryPass),
      statuses,
      ids: ids ? ids.slice(-60) : null,
      savedAt: Date.now()
    };
    changed = true;
  };

  const s1Key = session.resumeKey;
  upsert(
    s1Key,
    session.deck,
    session.cardStatuses,
    session.currentIndex,
    session.retryPassActive,
    typeof s1Key === 'string' && s1Key.startsWith('s1|mix|') ? session.deck.map((c) => c.id) : null
  );
  upsert(
    session.train.resumeKey,
    session.train.deck,
    session.train.statuses,
    session.train.currentIndex,
    session.train.retryPassActive,
    null
  );

  if (!changed) return;
  const keys = Object.keys(map);
  // two limits, each by age (oldest go first): position-only records are kept for the last RESUME_MAX_DECKS
  // decks; records with ⭐ / 📌 are never dropped for a position-only one and only go when more than
  // RESUME_MAX_MARKED of them exist
  const byAge = (a, b) => (map[a]?.savedAt || 0) - (map[b]?.savedAt || 0);
  const plain = keys.filter((k) => !resumeHasMarks(map[k])).sort(byAge);
  while (plain.length > RESUME_MAX_DECKS) delete map[plain.shift()];
  const markedKeys = keys.filter((k) => resumeHasMarks(map[k])).sort(byAge);
  while (markedKeys.length > RESUME_MAX_MARKED) delete map[markedKeys.shift()];
  nextState.resume = map;
}

/** Restore the marks saved for `key` into the deck on screen; returns the record (or null). */
function applyResume(statusMap, deck, key) {
  const record = key ? state.resume?.[key] : null;
  if (!record) return null;
  for (const item of deck) {
    const st = record.statuses[item.id];
    statusMap.set(item.id, st === 'done' || st === 'retry' ? st : 'pending');
  }
  return record;
}

function deleteResumeRecord(key) {
  if (!key || !state.resume) return;
  const map = { ...state.resume };
  // a rime deck's records under its earlier keys go with it
  const olds = typeof key === 'string' && key.startsWith('s1|rime|')
    ? Object.keys(map).filter((k) => k.startsWith(`${key}|`))
    : [];
  if (!map[key] && olds.length === 0) return;
  delete map[key];
  for (const k of olds) delete map[k];
  state.resume = map;
}

let state = loadState();
audioEngine.sfxEnabled = state.sfxEnabled;
const CARD_INDEX = new Map(APPROVED_CARDS.map((c) => [c.id, c]));

const session = {
  // Mode A 1-syllable
  deck: [],
  currentIndex: 0,
  cardStatuses: new Map(), // cardId -> 'pending' | 'done' | 'retry'
  retryPassActive: false,
  revealed: false,
  transferFocused: null, // { rimeId, onsetId } during the 5-card "전이 확인"; null = endless 섞어 읽기
  resumeKey: null, // identity of the deck on screen; its marks are always saved under this key

  // Mode A 2/3-syllable train
  train: {
    deck: [],
    currentIndex: 0,
    statuses: new Map(),
    retryPassActive: false,
    revealed: false,
    resumeKey: null, // identity of the curated word-train deck (null during monster play)
    dynamicTrain: null,
    history: [] // monster / fixed trains shown before the one on screen (for "이전")
  },

  // Mode B quiz
  quiz: {
    s1Question: null,
    wrongOptionIds: new Set(),
    multiQuestion: null,
    placedSlots: [],
    usedTileIds: new Set(),
    isSolved: false,
    hadMistake: false,
    lastTargetId: null,
    mixedCounter: 0
  },

  toastMessage: '',
  toastTimer: null
};

const el = {
  // top bar
  totalStarsVal: document.getElementById('totalStarsVal'),
  appModeBtn: document.getElementById('appModeBtn'),
  appModeBtnIcon: document.getElementById('appModeBtnIcon'),
  appModeBtnText: document.getElementById('appModeBtnText'),
  readModeSeg: document.getElementById('readModeSeg'),
  anchorMenuBtn: document.getElementById('anchorMenuBtn'),
  anchorMenuLabel: document.getElementById('anchorMenuLabel'),
  anchorPopover: document.getElementById('anchorPopover'),
  anchorBarTitle: document.getElementById('anchorBarTitle'),
  anchorChipList: document.getElementById('anchorChipList'),
  orderSeg: document.getElementById('orderSeg'),
  readLenSeg: document.getElementById('readLenSeg'),
  fixedPosSeg: document.getElementById('fixedPosSeg'),
  trainOrderSeg: document.getElementById('trainOrderSeg'),
  quizLenSeg: document.getElementById('quizLenSeg'),
  quizScorePills: document.getElementById('quizScorePills'),
  quizFocusWrap: document.getElementById('quizFocusWrap'),
  trainTagBadge: document.getElementById('trainTagBadge'),
  deckProgressCounter: document.getElementById('deckProgressCounter'),

  // read view — 1-syllable
  readModeView: document.getElementById('readModeView'),
  s1PlayStage: document.getElementById('s1PlayStage'),
  s1StripZone: document.getElementById('s1StripZone'),
  s1CardBox: document.getElementById('s1CardBox'),

  progressStrip: document.getElementById('progressStrip'),
  retryFilterToggleBtn: document.getElementById('retryFilterToggleBtn'),

  cardPair: document.getElementById('cardPair'),
  onsetCardBtn: document.getElementById('onsetCardBtn'),
  rimeCardBtn: document.getElementById('rimeCardBtn'),
  onsetGlyph: document.getElementById('onsetGlyph'),
  rimeGlyph: document.getElementById('rimeGlyph'),
  revealPanel: document.getElementById('revealPanel'),

  blendHearBtn: document.getElementById('blendHearBtn'),
  slowHearBtn: document.getElementById('slowHearBtn'),
  revealOnlyBtn: document.getElementById('revealOnlyBtn'),

  prevCardBtn: document.getElementById('prevCardBtn'),
  toggleRetryBtn: document.getElementById('toggleRetryBtn'),
  toggleDoneBtn: document.getElementById('toggleDoneBtn'),
  nextCardBtn: document.getElementById('nextCardBtn'),

  // read view — 2/3-syllable train
  trainPlayStage: document.getElementById('trainPlayStage'),
  trainStripZone: document.getElementById('trainStripZone'),
  trainCardBox: document.getElementById('trainCardBox'),
  trainProgressStrip: document.getElementById('trainProgressStrip'),
  trainRetryToggleBtn: document.getElementById('trainRetryToggleBtn'),

  trainCarsRow: document.getElementById('trainCarsRow'),
  trainRevealPanel: document.getElementById('trainRevealPanel'),
  trainBlendBtn: document.getElementById('trainBlendBtn'),
  trainSlowBtn: document.getElementById('trainSlowBtn'),
  trainRevealBtn: document.getElementById('trainRevealBtn'),
  trainPrevBtn: document.getElementById('trainPrevBtn'),
  trainRetryBtn: document.getElementById('trainRetryBtn'),
  trainDoneBtn: document.getElementById('trainDoneBtn'),
  trainNextBtn: document.getElementById('trainNextBtn'),

  // quiz view
  quizModeView: document.getElementById('quizModeView'),
  quizStreakVal: document.getElementById('quizStreakVal'),
  quizCorrectVal: document.getElementById('quizCorrectVal'),
  quizFocusTabs: document.getElementById('quizFocusTabs'),
  quizMultiHintBar: document.getElementById('quizMultiHintBar'),
  quizListenBtn: document.getElementById('quizListenBtn'),
  quizSlowBtn: document.getElementById('quizSlowBtn'),
  quizS1Puzzle: document.getElementById('quizS1Puzzle'),
  quizOnsetBox: document.getElementById('quizOnsetBox'),
  quizOnsetGlyph: document.getElementById('quizOnsetGlyph'),
  quizRimeBox: document.getElementById('quizRimeBox'),
  quizRimeGlyph: document.getElementById('quizRimeGlyph'),
  quizMultiPuzzle: document.getElementById('quizMultiPuzzle'),
  quizMultiSlotsRow: document.getElementById('quizMultiSlotsRow'),
  quizClearSlotsBtn: document.getElementById('quizClearSlotsBtn'),
  quizUnavailableMsg: document.getElementById('quizUnavailableMsg'),
  quizPuzzleArea: document.getElementById('quizPuzzleArea'),
  quizRevealPanel: document.getElementById('quizRevealPanel'),
  quizChoicesGrid: document.getElementById('quizChoicesGrid'),
  quizNextBtn: document.getElementById('quizNextBtn'),
  quizNextLabel: document.getElementById('quizNextLabel'),

  honestyToast: document.getElementById('honestyToast'),

  celebrationBackdrop: document.getElementById('celebrationBackdrop'),
  celebrationTitle: document.getElementById('celebrationTitle'),
  celebrationBody: document.getElementById('celebrationBody'),
  celebrationStats: document.getElementById('celebrationStats'),
  celebrationTransferBtn: document.getElementById('celebrationTransferBtn'),
  celebrationNextBtn: document.getElementById('celebrationNextBtn'),
  celebrationReplayBtn: document.getElementById('celebrationReplayBtn'),

  // parent guide
  openGuideBtn: document.getElementById('openGuideBtn'),
  closeGuideBtn: document.getElementById('closeGuideBtn'),
  guideBackdrop: document.getElementById('guideBackdrop'),
  guideTabBar: document.getElementById('guideTabBar'),
  guideBody: document.getElementById('guideBody'),

  // settings drawer (parent)
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  openUsageBtn: document.getElementById('openUsageBtn'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  storageWarnBox: document.getElementById('storageWarnBox'),
  book4OnsetsToggle: document.getElementById('book4OnsetsToggle'),
  unitCheckboxesContainer: document.getElementById('unitCheckboxesContainer'),
  caseLowerBtn: document.getElementById('caseLowerBtn'),
  caseUpperBtn: document.getElementById('caseUpperBtn'),
  deckFullBtn: document.getElementById('deckFullBtn'),
  deckStrictBtn: document.getElementById('deckStrictBtn'),
  parentTipToggle: document.getElementById('parentTipToggle'),
  sfxToggle: document.getElementById('sfxToggle'),
  parentPreviewToggle: document.getElementById('parentPreviewToggle'),
  drawerAudioInfo: document.getElementById('drawerAudioInfo'),
  resetProgressBtn: document.getElementById('resetProgressBtn'),
  resetCurrentDeckBtn: document.getElementById('resetCurrentDeckBtn')
};

function getEnabledOnsetObjs() {
  return state.includeBook4Onsets ? ONSETS : SINGLE_ONSETS;
}

function getEnabledOnsets() {
  return getEnabledOnsetObjs().map((o) => o.id);
}

function getOrderedEnabledRimes() {
  const enabledSet = new Set(state.enabledRimes);
  return RIMES.filter((r) => enabledSet.has(r.id)).map((r) => r.id);
}

function currentCard() {
  return session.deck[session.currentIndex] || null;
}

// "섞어 읽기" on the reading page is an endless line: reaching the last card deals a new one.
// Only the 5-card "전이 확인" that follows a finished deck (celebration dialog) has a fixed length.
const MIX_MAX_STRIP = 40;   // oldest cards fall off the strip's front so it stays readable
const DONE_TAP_GUARD_MS = 350; // ⭐ auto-advances: a second tap within this window is a double tap
let lastDoneTapAt = 0;

function isEndlessMix() {
  return (
    state.appMode === 'read' &&
    state.syllableCount === 1 &&
    state.subMode === 'transfer' &&
    !session.transferFocused
  );
}

// How the endless line deals its cards — "섞어 읽기" has the same choice at every word length, switched
// with one tap in the top bar: in reading order ("차례대로": one sound family after another, the line
// starts over at its end) or at random ("무작위", the default of the one-card line — it is what makes it
// "섞어"). The choice of the one-card line is kept on its own (`mixOrder`), so it never changes the lists
// of the two/three-card trains (`trainOrder`).
function mixInOrder() {
  return state.mixOrder === 'ordered';
}

/** every card the line can deal right now, in reading order */
function mixLine(options = {}) {
  return getTransferLine(getEnabledOnsets(), getOrderedEnabledRimes(), {
    wordFilter: state.wordFilter,
    deckStrictness: state.deckStrictness,
    ...options
  });
}

/** the card after `after` on that line (starting over at its end) that is not excluded */
function nextInLine(line, after, excludeIds) {
  const excluded = new Set(excludeIds || []);
  const start = after ? line.findIndex((c) => c.id === after.id) : -1;
  for (let step = 1; step <= line.length; step += 1) {
    const card = line[(start + step + line.length) % line.length];
    if (!excluded.has(card.id)) return [card];
  }
  return [];
}

/** The cards of the endless line that may leave it to make room, in that order — never the card on
 *  screen, the oldest ones without a mark first, read (⭐) ones before pinned (📌) ones. */
function mixLeaveOrder() {
  const rank = { pending: 0, done: 1, retry: 2 };
  const current = session.deck.length - 1; // cards are always dealt at the end
  return session.deck
    .map((card, i) => ({ card, i }))
    .filter((x) => x.i !== current)
    .sort((a, b) => (rank[session.cardStatuses.get(a.card.id)] ?? 0) - (rank[session.cardStatuses.get(b.card.id)] ?? 0) || a.i - b.i);
}

function appendMixCard() {
  const last = session.deck[session.deck.length - 1] || null;
  const options = { wordFilter: state.wordFilter, deckStrictness: state.deckStrictness, count: 1, avoidCard: last };
  const deal = (excludeIds) =>
    mixInOrder()
      ? nextInLine(mixLine(), last, excludeIds) // reading order: the next card of the line after the one on screen
      : getTransferDeck(getEnabledOnsets(), getOrderedEnabledRimes(), { ...options, excludeIds });
  // The line never shows a card twice: every card on the strip is left out (a second copy would share the
  // first one's ⭐ / 📌, which are kept by card, and a reload would find the earlier copy). Only when the
  // whole pool is on the strip do cards leave to make room — see mixLeaveOrder().
  const leaveOrder = mixLeaveOrder();
  let next = [];
  let drop = 0;
  for (; drop <= leaveOrder.length; drop += 1) {
    const leaving = new Set(leaveOrder.slice(0, drop).map((x) => x.i));
    next = deal(session.deck.filter((_, i) => !leaving.has(i)).map((c) => c.id));
    if (next.length > 0) break;
  }
  if (next.length === 0 && !mixInOrder()) {
    // tiny unit sets: fall back to "not the card just read"
    next = getTransferDeck(getEnabledOnsets(), getOrderedEnabledRimes(), options);
  }
  // a unit with a single card: the fallback would hand back the card on screen — a second copy of it
  // would double it on the strip (and let ⭐ be collected on it without end), so the line waits instead
  if (next.length === 0 || next[0].id === last?.id) return false;

  // the cards that had to go leave before the new one is added (highest index first, so indexes hold)
  for (const x of leaveOrder.slice(0, drop).sort((a, b) => b.i - a.i)) {
    session.deck.splice(x.i, 1);
    session.currentIndex = Math.max(0, session.currentIndex - 1);
  }
  session.deck.push(next[0]);
  // a card that comes round again is a NEW card to read: it starts without a mark (otherwise a line whose
  // every card was read ★ would have no card left to go on to)
  session.cardStatuses.set(next[0].id, 'pending');
  // the strip keeps its length: the same order decides which cards fall off its front
  while (session.deck.length > MIX_MAX_STRIP) {
    const first = mixLeaveOrder()[0];
    if (!first) break;
    session.deck.splice(first.i, 1);
    session.currentIndex = Math.max(0, session.currentIndex - 1);
  }
  return true;
}

function currentTrainItem() {
  if (state.trainMode === 'nonsense') {
    return session.train.dynamicTrain;
  }
  return session.train.deck[session.train.currentIndex] || null;
}

function showToast(msg, durationMs = 2800) {
  if (session.toastTimer) {
    clearTimeout(session.toastTimer);
    session.toastTimer = null;
  }
  session.toastMessage = msg;
  el.honestyToast.textContent = msg;
  // in the quiz the message must clear the answer tiles, however many rows they take just now
  if (state.appMode === 'quiz') {
    const answerH = el.quizChoicesGrid.parentElement?.offsetHeight || 0;
    document.documentElement.style.setProperty('--answer-h', `${answerH + 10}px`);
  }
  el.honestyToast.hidden = false;
  session.toastTimer = setTimeout(() => {
    session.toastMessage = '';
    el.honestyToast.hidden = true;
    el.honestyToast.textContent = '';
  }, durationMs);
}

// ===== Top Bar & Activity Synchronization =====

// There are two entries — 읽기 and 소리 퀴즈 — switched by ONE button at the left of the top bar (it shows
// where a tap takes you). What exactly is on screen is set on the page itself with one-tap controls in the
// top bar: the reading mode, the number of cards per word and the fixed card.

/** "소리 고정" with two- or three-card words: a train whose fixed car comes from one sound family. */
function isFixedTrain() {
  return state.appMode === 'read' && state.readPage === 'fixed' && state.syllableCount >= 2;
}

function renderTopBar() {
  const isRead = state.appMode === 'read';
  const isOne = state.syllableCount === 1;
  const isTrain = isRead && !isOne;
  const isNonsense = isTrain && state.trainMode === 'nonsense';
  // the button at the left shows where a tap takes you: 🎧 to the quiz, 📖 back to reading
  el.appModeBtnIcon.textContent = isRead ? '🎧' : '📖';
  el.appModeBtnText.textContent = isRead ? '퀴즈' : '읽기';
  el.appModeBtn.setAttribute('aria-label', isRead ? '소리 퀴즈로 가기' : '읽기로 가기');

  el.readModeView.hidden = !isRead;
  el.quizModeView.hidden = isRead;
  el.s1PlayStage.hidden = !isRead || !isOne;
  el.s1StripZone.hidden = !isRead || !isOne;
  el.trainPlayStage.hidden = !isTrain;
  el.trainPlayStage.classList.toggle('is-nonsense', isNonsense);
  el.trainStripZone.hidden = !isTrain; // monster / fixed trains too: it carries their 다음 / 이전

  // 읽기: which kind of reading is on screen — switched right here, on the page
  el.readModeSeg.hidden = !isRead;
  setSegment(el.readModeSeg, state.readPage);

  const page = isRead ? state.readPage : null;
  const curatedTrain = isTrain && !isNonsense;
  document.body.classList.toggle('is-quiz', !isRead); // the quiz shows its score instead of the star total
  document.body.classList.toggle('is-train', isTrain);

  // reading pages: how many cards a word has (monster trains start at two)
  el.readLenSeg.hidden = !isRead;
  el.readLenSeg.querySelector('[data-len="1"]').hidden = page === 'nonsense';
  setSegment(el.readLenSeg, String(state.syllableCount));

  // 소리 고정: which card stays fixed — a third card only exists on three-card words. (A one-card word
  // still has two cards: its onset and its rime.)
  const cardCount = isOne ? 2 : state.syllableCount;
  el.fixedPosSeg.hidden = page !== 'fixed';
  el.fixedPosSeg.querySelector('[data-pos="3"]').disabled = cardCount < 3;
  setSegment(el.fixedPosSeg, String(Math.min(state.fixedIndex, cardCount - 1) + 1));

  // the sound that is fixed: an onset or a rime on one-card words, a rime family on the trains
  const fixedOnset = page === 'fixed' && isOne && state.subMode === 'onset-master';
  const fixedSound = page === 'fixed' && !isOne ? (session.train.fixedRimeId || state.selectedRimeId) : null;
  el.anchorMenuBtn.hidden = page !== 'fixed';
  el.anchorMenuBtn.classList.toggle('is-onset', fixedOnset);
  el.anchorMenuLabel.textContent =
    page !== 'fixed'
      ? ''
      : fixedOnset
        ? formatSegmentDisplay(state.selectedOnsetId, { uppercase: state.uppercase })
        : `-${formatSegmentDisplay(fixedSound || state.selectedRimeId, { uppercase: state.uppercase })}`;

  // 섞어 읽기: how its cards are dealt — switched right here at every word length (the endless one-card
  // line keeps its own choice, the real-word lists theirs)
  el.trainOrderSeg.hidden = page !== 'mix';
  setSegment(el.trainOrderSeg, state.syllableCount === 1 ? state.mixOrder : state.trainOrder);

  // 소리 퀴즈: how many cards the answer word has
  el.quizLenSeg.hidden = isRead;
  if (!isRead) setSegment(el.quizLenSeg, String(state.syllableCount));

  el.quizScorePills.hidden = isRead;
  el.quizFocusWrap.hidden = isRead || !isOne;
  if (!isRead) setSegment(el.quizFocusTabs, state.quizFocus);

  el.trainTagBadge.hidden = !curatedTrain;
  el.deckProgressCounter.hidden = !isRead || isNonsense;
}

/** The top bar's sound list (fixed-sound drills only). */
function openAnchorPopover() {
  renderSubmodeAndAnchors();
  el.anchorPopover.hidden = false;
  el.anchorMenuBtn.setAttribute('aria-expanded', 'true');
  fitAnchorPopover();
}

const shortLandscapeQuery = window.matchMedia('(orientation: landscape) and (max-height: 420px)');

/**
 * Label and state of the quiz's "next" control. In landscape it is the tall tile at the right, and it
 * waits for the answer: then it is aria-disabled too, so a keyboard or a screen reader cannot skip the
 * question any more than a thumb can.
 */
/**
 * The quiz's "next" control waits for the right answer in every screen shape — the tall tile in
 * landscape (where the thumb rests) no less than the wide button in portrait. While it waits it is
 * aria-disabled and skipped by Tab, so a keyboard or a screen reader cannot skip the question either.
 * The lock depends on the screen's shape only through its looks, so it is re-applied whenever the
 * screen turns or is resized.
 */
function setQuizNext(icon, full, short = full) {
  setBtnLabel(el.quizNextBtn, icon, full, short);
  syncQuizNextLock();
  el.quizNextBtn.setAttribute('aria-label', full);
}

function syncQuizNextLock() {
  const cls = el.quizNextBtn.classList;
  // A ONE-card quiz can always be finished: every wrong choice is switched off, so the right one is left
  // in the end — there "next" waits for the answer. A two/three-card quiz has no such net (a word of
  // three cards can be put together sixty ways), so its "다른 문제" stays open: a child who does not know
  // the word must not be trapped in the question.
  const waits = state.syllableCount === 1 && !cls.contains('is-solved') && !cls.contains('is-retry');
  cls.toggle('is-waiting', waits); // its looks (dimmed, takes no tap) follow the same rule
  el.quizNextBtn.setAttribute('aria-disabled', String(waits));
  el.quizNextBtn.tabIndex = waits ? -1 : 0; // while it waits, Tab passes over it
}

/**
 * The quiz card's header row holds 🔊 / 🐌 at the left and the question type at the right. On short
 * landscape screens the card gives its whole height to the question instead: the buttons then move down
 * to the left of the answer row, and the question type up into the top bar's option line.
 */
function placeQuizChrome() {
  const stage = el.quizPuzzleArea.parentElement;
  const tools = document.querySelector('.stage-quiz > .tools, #quizPuzzleArea > .tools');
  if (!stage || !tools) return;
  if (shortLandscapeQuery.matches) {
    stage.insertAdjacentElement('afterbegin', tools);
    document.querySelector('.top-options').appendChild(el.quizFocusWrap);
  } else {
    el.quizPuzzleArea.prepend(tools);
    tools.appendChild(el.quizFocusWrap);
  }
}

/** The sound list may use the height left under the bar (the bar is 1–2 rows tall), never more. */
function fitAnchorPopover() {
  if (el.anchorPopover.hidden) return;
  const top = el.anchorPopover.getBoundingClientRect().top;
  if (top > 0) el.anchorPopover.style.maxHeight = `${Math.max(96, window.innerHeight - top - 8)}px`;
}

function closeAnchorPopover() {
  el.anchorPopover.hidden = true;
  el.anchorMenuBtn.setAttribute('aria-expanded', 'false');
}

/** 읽기 ↔ 소리 퀴즈: the one button at the left of the top bar. */
function toggleAppMode() {
  audioEngine.unlockSync();
  audioEngine.sfxTap();
  closeAnchorPopover();
  if (state.appMode === 'quiz') {
    state.appMode = 'read';
    saveState(state);
    applyReadPage();
    return;
  }
  state.appMode = 'quiz';
  state.syllableCount = state.quizLength;
  saveState(state);
  buildQuizQuestion({ autoPlay: true });
}

/** Each reading page that can have one-card words (소리 고정 · 섞어 읽기) keeps the word length it was last
 *  used with (`state.readLengths`, saved). Call it whenever that length is chosen or the page is left. */
function rememberPageLength() {
  if (state.appMode === 'read' && (state.readPage === 'fixed' || state.readPage === 'mix')) {
    state.readLengths[state.readPage] = state.readLength;
  }
}

/**
 * Bring the screen in line with the reading page that is selected (소리 고정 · 섞어 읽기 · 몬스터 기차)
 * and its options. Called whenever the page, the word length or the fixed card is switched.
 */
function applyReadPage() {
  closeAnchorPopover(); // the sound list belongs to the page that is being left
  const page = state.readPage;
  if (page !== 'nonsense' && state.readLengths[page]) state.readLength = state.readLengths[page]; // its own length comes back with it
  const wasRead = state.appMode === 'read' && state.syllableCount === 1;
  const wasFixedOne = wasRead && state.subMode !== 'transfer';
  const wasMixOne = wasRead && state.subMode === 'transfer';
  state.appMode = 'read';

  if (page === 'fixed') {
    if (state.readLength === 1) {
      // one-card words: 첫 칸 고정 = the onset is fixed, 둘째 칸 고정 = the rime is fixed
      state.syllableCount = 1;
      state.subMode = state.fixedIndex === 0 ? 'onset-master' : 'rime-master';
      rebuildDeck({ preserveOpposite: wasFixedOne }); // b+am → am fixed on b: the card keeps its other letter
      return;
    }
    state.syllableCount = state.readLength;
    state.fixedIndex = Math.min(state.fixedIndex, state.readLength - 1);
    state.trainMode = 'nonsense'; // a fixed train is a monster train with one car held to a sound family
    session.train.history = [];
    rebuildTrainDeck();
    return;
  }

  if (page === 'mix') {
    if (state.readLength === 1) {
      state.syllableCount = 1;
      state.subMode = 'transfer';
      session.transferFocused = false;
      rebuildDeck({ keepCurrentIndex: wasMixOne });
      return;
    }
    state.syllableCount = state.readLength;
    state.trainMode = 'curated';
    rebuildTrainDeck();
    return;
  }

  state.readLength = Math.max(2, state.readLength); // monster trains have at least two cars
  state.syllableCount = state.readLength;
  state.trainMode = 'nonsense';
  session.train.history = [];
  rebuildTrainDeck();
}

function renderHeaderStats() {
  el.totalStarsVal.textContent = String(state.totalStars);
}

function renderAudioStatus() {
  const status = audioEngine.getStatus();

  if (state.appMode === 'read' && state.syllableCount === 1) {
    const card = currentCard();
    const hasWordMp3 = card ? audioEngine.hasVerifiedAudio(card.audioAssets.blend) : false;
    const canPlaySound = hasWordMp3 || state.parentPreviewEnabled;
    el.blendHearBtn.disabled = !canPlaySound;
    el.slowHearBtn.disabled = !canPlaySound;
  } else if (state.appMode === 'read' && state.syllableCount >= 2) {
    const item = currentTrainItem();
    const hasNatural = item?.naturalAudioKey
      ? audioEngine.hasVerifiedAudio(item.naturalAudioKey)
      : false;
    const canNatural = hasNatural || state.parentPreviewEnabled;

    el.trainBlendBtn.disabled = !canNatural;
    el.trainSlowBtn.disabled = !canNatural;
  }

  const providerLabel =
    status.provider === 'azure'
      ? 'Azure 신경망 음성'
      : status.provider === 'google'
        ? 'Google 신경망 음성'
        : '기기 음성';
  const aiNote = status.verifiedCount > 0
    ? '<br><small>AI 원어민 합성 음성</small>'
    : '';
  el.drawerAudioInfo.innerHTML = !status.manifestLoaded
    ? '<strong>단어 소리를 불러오는 중입니다.</strong>'
    : status.manifestError
    // the list of sounds did not arrive (no connection, server down): say so and offer to try again
    ? '<strong>단어 소리를 불러오지 못했어요.</strong> 연결을 확인한 뒤 다시 시도해 주세요. <button type="button" class="preset-btn" data-audio-retry>다시 시도</button>'
    : status.verifiedCount > 0
      ? `<strong>단어 소리 ${status.verifiedCount}개가 준비되었습니다.</strong> (${escapeHtml(status.voice || '')} · ${providerLabel})${aiNote}`
      : `<strong>단어 소리 파일이 없습니다.</strong> 소리를 다시 만들려면 README의 음성 생성 안내를 따라 하세요.`;
}

// ===== Shared Compact Reveal HTML Helper =====

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Update an .act-btn (icon + full/short label) without wiping its structure. */
function setBtnLabel(btn, icon, full, short = full) {
  const iconEl = btn.querySelector('.act-icon');
  const labelEl = btn.querySelector('.act-label');
  if (iconEl) iconEl.textContent = icon;
  if (labelEl) {
    labelEl.innerHTML = `<span class="label-full"> ${escapeHtml(full)}</span><span class="label-short"> ${escapeHtml(short)}</span>`;
  }
}

/** Mark the chosen option of a segmented control (its buttons carry the choice in a data attribute). */
const SEG_ATTRS = ['data-order', 'data-len', 'data-pos', 'data-page', 'data-quizfocus'];
function setSegment(container, value) {
  if (!container) return;
  const selector = `:scope > [${SEG_ATTRS.join('], :scope > [')}]`; // :scope > [data-order], :scope > [data-len], …
  container.querySelectorAll(selector).forEach((btn) => {
    const own = SEG_ATTRS.map((attr) => btn.getAttribute(attr)).find((attr) => attr !== null);
    const on = own === String(value);
    btn.classList.toggle('is-active', on);
    if (btn.getAttribute('role') === 'tab') btn.setAttribute('aria-selected', String(on));
    else btn.setAttribute('aria-pressed', String(on));
  });
}

function parentTipHtml(card) {
  if (!state.showParentTips || !card) return '';
  const tip = getPronunciationTipForCard(card);
  return tip ? `<div class="reveal-tip">💡 ${escapeHtml(tip)}</div>` : '';
}

/** Update the little flag pill on the card corner (icon + tiny label). */
function setCorner(btn, pressed, text) {
  btn.setAttribute('aria-pressed', String(pressed));
  const label = btn.querySelector('.corner-text');
  if (label) label.textContent = text;
}

const letterCount = (...parts) => parts.join('').replace(/[^A-Za-z]/g, '').length || 1;

const landscapeQuery = window.matchMedia('(orientation: landscape)');

/**
 * Give the word's tiles their height for the card they are in — measured, never estimated: the card's own
 * height minus what its other rows really take (the header row, which may have wrapped to two lines; the
 * meaning band; the quiz hint) and some air — and never wider than the card allows. So nothing the card
 * shows can ever push the word out of it.
 * With the meaning BESIDE the word (landscape) the band takes no height; with it UNDER the word (portrait)
 * the tiles also come down a little, as the student asked.
 */
function sizeTiles(card) {
  if (!card || card.getClientRects().length === 0) return;
  const row = (sel) => card.querySelector(`:scope > ${sel}`);
  const shown = (node) => node && !node.hidden && node.getClientRects().length > 0;
  const band = row('.reveal-panel');
  // Where the meaning band sits is the stylesheet's decision (its --band on the card): "beside" the word
  // on short landscape screens (it takes no height but shares the width), "below" the word in portrait
  // (the tiles come down a little, as the student asked) or "above" it on tall landscape screens.
  const bandMode = getComputedStyle(card).getPropertyValue('--band').trim();
  const bandBeside = shown(band) && bandMode === 'beside';
  // "above": the word must not move when the meaning is shown — under it as much room is kept as the band
  // takes above it (the stylesheet reads --band-h), so the band's height counts twice
  const bandAbove = shown(band) && bandMode === 'above';
  if (bandAbove) card.style.setProperty('--band-h', `${band.offsetHeight + 8}px`);
  const bandBelow = shown(band) && !bandBeside && !landscapeQuery.matches;
  const bandStacked = shown(band) && !bandBeside;

  // start from the small first-paint size, so a tile left over from a taller screen cannot inflate the card
  card.style.setProperty('--tile-h', '48px');
  const style = getComputedStyle(card);
  const used = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
    + (shown(row('.tools')) ? row('.tools').offsetHeight : 0)
    + (bandStacked ? (band.offsetHeight + 8) * (bandAbove ? 2 : 1) : 0)
    + (shown(row('.quiz-multi-hint')) ? row('.quiz-multi-hint').offsetHeight : 0);
  const innerW = card.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  // the word may fill most of the card's width (a little less with the meaning band under it); the old
  // fixed ceiling of 260px left three quarters of a PC or tablet card empty
  const cap = Math.min(innerW * (bandBelow ? 0.48 : 0.56), 440);
  const room = card.clientHeight - used - 24; // 24: air above and below the word
  card.style.setProperty('--tile-h', `${Math.round(Math.max(48, Math.min(cap, room)))}px`);
  card.style.setProperty('--word-w', `${Math.round(innerW)}px`); // the letters' first estimate uses it
}

/**
 * The word keeps one letter size and every card is as wide as its own letters.
 * CSS estimates a letter size from the card's width and the tile's height. This corrects the estimate against
 * the real font — down when the word is wider than its box, up when the estimate was too careful —
 * so the word is always the largest that fits, and never taller than its card.
 */
function fitWord(inner) {
  if (!inner || inner.hidden || !inner.isConnected) return;
  const wrap = inner.closest('.word-wrap') || inner.parentElement;
  const glyph = inner.querySelector('.tile-glyph, .train-car-glyph');
  const tile = inner.querySelector('.phonics-tile, .train-car');
  if (!wrap || !glyph || !tile || wrap.clientWidth === 0) return;
  const card = inner.closest('.card-box');
  sizeTiles(card);
  // the letters' first estimate is divided by the width the word really has here (the meaning band
  // beside it, the quiz's button column…), not by the card or the screen
  card.style.setProperty('--word-w', `${Math.round(wrap.clientWidth)}px`);

  // The gaps between the tiles are animated when a word blends or comes apart. The letters have to fit
  // once the tiles have STOPPED moving, so every width below is read at that point.
  try {
    withTilesAtRest(inner, () => {
      inner.style.setProperty('--fit', '1');
      const estimate = parseFloat(getComputedStyle(glyph).fontSize); // letter size at --fit = 1
      if (!(estimate > 0)) return;
      // a letter may fill this share of its card's height (same shares as the CSS estimate)
      const heightBound = tile.getBoundingClientRect().height * (tile.classList.contains('train-car') ? 0.64 : 0.76);
      const maxFit = Math.max(0.25, heightBound / estimate);
      const fits = (fit) => {
        inner.style.setProperty('--fit', String(fit));
        return inner.scrollWidth <= wrap.clientWidth + 1;
      };

      // smallest letter we go down to: a quarter of the estimate, but never under 14 px (long words)
      let low = Math.min(0.25, Math.max(0.08, 14 / estimate));
      let high = Math.max(low, maxFit);
      if (!fits(low)) {
        // a very long train on a very small screen: smaller still, rather than letters outside the card
        for (const fit of [low * 0.75, low * 0.55, low * 0.4]) {
          if (fits(fit)) return;
        }
        return; // even that is too wide for the box (keep the smallest size)
      }
      if (!fits(high)) {
        for (let pass = 0; pass < 8; pass += 1) { // bisect: 8 passes narrow the gap to under 0.5 %
          const mid = (low + high) / 2;
          if (fits(mid)) low = mid;
          else high = mid;
        }
        inner.style.setProperty('--fit', String(low * 0.995)); // a hair of slack for rounding
      }
    });
  } catch { /* measuring failed (no Web Animations, a detached node): the word keeps its CSS estimate */ }
}

/**
 * Run `measure` with the tiles' own animations (the gap between them opening or closing) held at their
 * end — a word has to fit once its tiles have stopped moving. Afterwards the animations go on from where
 * they were; nothing of this is ever painted.
 */
function withTilesAtRest(inner, measure) {
  const held = [];
  for (const animation of inner.getAnimations({ subtree: true })) {
    if (!('transitionProperty' in animation)) continue; // only the moving tiles — never a running effect
    held.push({ animation, time: animation.currentTime });
    animation.pause();
    animation.currentTime = animation.effect.getComputedTiming().endTime;
  }
  void inner.offsetWidth; // apply the held positions before the first measurement
  try {
    return measure();
  } finally {
    for (const { animation, time } of held) {
      try {
        animation.currentTime = time;
        animation.play();
      } catch { /* it ended on its own meanwhile */ }
    }
  }
}

/**
 * The quiz's syllable slots — the "cars" the answer goes into — take their size from the card like the
 * train cars do. Their letters start from the car's height; a syllable too long (or too tall) for its
 * slot brings them down until every slot's text fits its own box.
 */
function fitQuizSlots() {
  const row = el.quizMultiSlotsRow;
  if (!row || row.hidden || !row.isConnected || row.clientWidth === 0) return;
  try {
    withTilesAtRest(row, () => {
      row.style.setProperty('--slot-fit', '1');
      let fit = 1;
      for (const slot of row.querySelectorAll('.quiz-slot-car')) {
        const text = slot.firstElementChild;
        if (!text) continue;
        const style = getComputedStyle(slot);
        const roomW = slot.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 2;
        const roomH = slot.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 2;
        const box = text.getBoundingClientRect();
        const over = Math.max(box.width / roomW, box.height / roomH);
        if (over > 1) fit = Math.min(fit, 1 / over);
      }
      row.style.setProperty('--slot-fit', String(fit * 0.985)); // a hair of slack for rounding
    });
  } catch { /* keep the CSS estimate */ }
}

/**
 * The answer tiles under the question. When a label is wider than its tile (a five-letter syllable in
 * capitals on a narrow phone), the letters of every tile come down until each label fits.
 */
function fitQuizChoices() {
  const grid = el.quizChoicesGrid;
  if (!grid || !grid.isConnected || grid.clientWidth === 0) return;
  grid.style.setProperty('--choice-fit', '1');
  let fit = 1;
  for (const btn of grid.querySelectorAll('button')) {
    const text = btn.firstElementChild;
    if (!text || btn.clientWidth === 0) continue;
    const style = getComputedStyle(btn);
    const room = btn.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 1;
    const over = text.getBoundingClientRect().width / room;
    if (over > 1) fit = Math.min(fit, 1 / over);
  }
  grid.style.setProperty('--choice-fit', String(fit * 0.985));
}

/** How many letters the word on screen has — the stylesheet's letter-size estimate divides by it
 *  (inline, because the stylesheet itself only lists the lengths 2–9). */
function setWordLength(row, parts) {
  const n = letterCount(...parts);
  row.dataset.len = String(n);
  row.style.setProperty('--len', String(n));
}

function refitVisibleWord() {
  if (state.appMode === 'read' && state.syllableCount === 1) {
    fitWord(el.cardPair);
  } else if (state.appMode === 'read') {
    fitWord(el.trainCarsRow);
  } else {
    sizeTiles(el.quizPuzzleArea); // the syllable slots of a word-train quiz are sized like the train cars
    if (state.syllableCount === 1) fitWord(el.quizS1Puzzle);
    else fitQuizSlots();
    fitQuizChoices();
  }
}
function renderRevealCardInner(panelEl, item, { uppercase = false, isTrain = false } = {}) {
  panelEl.hidden = false;

  if (isTrain && !item.isDynamicNonsense) {
    const rawWord = item.displaySpelling || item.spelling;
    const wordText = uppercase
      ? rawWord.toUpperCase()
      : rawWord;
    panelEl.className = 'reveal-panel is-real';
    panelEl.innerHTML = `
      <div class="reveal-visual"><div class="reveal-emoji" aria-hidden="true">${item.emoji}</div></div>
      <div class="reveal-info">
        <span class="reveal-badge">🚂 ${item.syllableCount}음절 진짜 단어!</span>
        <div class="reveal-meaning">${wordText} · ${item.ko}</div>
        <div class="reveal-sub">💡 ${item.stressNote}</div>
      </div>
    `;
    return;
  }

  if (isTrain && item.isDynamicNonsense) {
    const wordText = formatSegmentDisplay(item.displayParts.join('-'), { uppercase });
    const monster = renderMonsterSvg(item.spelling);
    panelEl.className = 'reveal-panel is-monster';
    panelEl.innerHTML = `
      <div class="reveal-visual">${monster.svg}</div>
      <div class="reveal-info">
        <span class="reveal-badge">👾 몬스터 분절 기차!</span>
        <div class="reveal-meaning">${wordText} (${monster.nickname})</div>
        <div class="reveal-sub">기차 칸을 하나씩 차례로 잘 읽었어요!</div>
      </div>
    `;
    return;
  }

  const wordDisplay = formatCardWordDisplay(item, uppercase);
  if (item.status === 'regular-real') {
    panelEl.className = 'reveal-panel is-real';
    const badge = item.properName ? '📛 이름 · 진짜 단어!' : '✅ 진짜 단어!';
    panelEl.innerHTML = `
      <div class="reveal-visual"><div class="reveal-emoji" aria-hidden="true">${item.realInfo.emoji}</div></div>
      <div class="reveal-info">
        <span class="reveal-badge">${badge}</span>
        <div class="reveal-meaning">${wordDisplay} · ${item.realInfo.ko}</div>
        ${item.textbookWord ? '<div class="reveal-sub">📘 기초 필수 단어</div>' : ''}
        ${parentTipHtml(item)}
      </div>
    `;
  } else if (item.status === 'practice-word') {
    panelEl.className = 'reveal-panel is-practice';
    panelEl.innerHTML = `
      <div class="reveal-visual"><div class="reveal-emoji" aria-hidden="true">${item.practiceInfo.emoji}</div></div>
      <div class="reveal-info">
        <span class="reveal-badge">🎈 소리 연습 단어</span>
        <div class="reveal-meaning">${wordDisplay} · ${item.practiceInfo.ko}</div>
        <div class="reveal-sub">규칙대로 정확히 소리 내어 읽어요!</div>
        ${parentTipHtml(item)}
      </div>
    `;
  } else {
    const monster = renderMonsterSvg(item.spelling);
    panelEl.className = 'reveal-panel is-monster';
    panelEl.innerHTML = `
      <div class="reveal-visual">${monster.svg}</div>
      <div class="reveal-info">
        <span class="reveal-badge">👾 몬스터 단어!</span>
        <div class="reveal-meaning">${wordDisplay} (${monster.nickname})</div>
        <div class="reveal-sub">없는 단어지만 규칙대로 읽었어요!</div>
        ${parentTipHtml(item)}
      </div>
    `;
  }
}

// ============================================================================
// MODE A — 1-SYLLABLE CONTROLLER
// ============================================================================

function rebuildDeck({ keepCurrentIndex = false, preserveOpposite = false, fresh = false } = {}) {
  audioEngine.cancelAll();
  if (state.subMode === 'transfer' && session.transferFocused && !fresh) {
    startFocusedCheck(session.transferFocused);
    return;
  }
  if (state.subMode === 'transfer') session.transferFocused = null;
  const prevCard = currentCard();
  const prevCardId = keepCurrentIndex ? prevCard?.id : null;
  // an interrupted "전이 확인" is not resumed after a reload: drop its record once an endless line is dealt
  if (state.subMode === 'transfer') deleteResumeRecord(mixResumeKey(true));

  const enabledOnsets = getEnabledOnsets();
  if (!enabledOnsets.includes(state.selectedOnsetId)) {
    state.selectedOnsetId = enabledOnsets[0] || 'b';
  }

  const enabledRimes = getOrderedEnabledRimes();
  if (!enabledRimes.includes(state.selectedRimeId)) {
    state.selectedRimeId = enabledRimes[0];
  }

  const currentAnchor = () =>
    state.subMode === 'rime-master' ? state.selectedRimeId : state.selectedOnsetId;
  const buildFor = (anchorId, overrides = {}) => {
    const options = { wordFilter: state.wordFilter, deckStrictness: state.deckStrictness, ...overrides };
    if (state.subMode === 'rime-master') return getModeADeckForRime(anchorId, enabledOnsets, options);
    if (state.subMode === 'onset-master') return getModeADeckForOnset(anchorId, enabledRimes, options);
    // an endless line in reading order starts with the first cards of that order
    if (isEndlessMix() && mixInOrder()) return mixLine(options).slice(0, 5);
    return getTransferDeck(enabledOnsets, enabledRimes, { ...options, count: 5 });
  };

  let baseDeck = buildFor(currentAnchor());

  // The fixed sound itself may have no readable card with the chosen units (e.g. c before e/i).
  // Move to the first fixed sound that has cards rather than showing an empty card.
  if (baseDeck.length === 0 && state.subMode !== 'transfer') {
    const candidates = state.subMode === 'rime-master' ? enabledRimes : enabledOnsets;
    const alternative = candidates.find((id) => id !== currentAnchor() && buildFor(id).length > 0);
    if (alternative) {
      if (state.subMode === 'rime-master') {
        state.selectedRimeId = alternative;
      } else {
        state.selectedOnsetId = alternative;
      }
      baseDeck = buildFor(alternative);
      showToast('이 소리로 읽을 카드가 없어서 다른 소리로 넘어갔어요.');
    }
  }

  if (baseDeck.length === 0 && state.wordFilter !== 'all') {
    baseDeck = buildFor(currentAnchor(), { wordFilter: 'all' });
    if (baseDeck.length > 0) showToast('선택한 필터 조건의 카드가 없어 전체 단어로 표시합니다.');
  }

  // The deck's own key is fixed here; every later save files this deck's marks under it.
  if (fresh) deleteResumeRecord(deckResumeKey());
  const deckKey = deckResumeKey();
  const record = fresh ? null : state.resume?.[deckKey] || takeLegacyResumeRecord(deckKey) || null;
  session.resumeKey = deckKey;

  session.deck =
    state.subMode !== 'transfer' && state.masterOrder === 'shuffle'
      ? shuffleArray(baseDeck)
      : baseDeck;

  // An endless "섞어 읽기" line that was already started keeps its cards instead of a fresh random draw.
  if (record && state.subMode === 'transfer' && Array.isArray(record.ids) && record.ids.length) {
    const same = record.ids.map((id) => CARD_INDEX.get(id)).filter(Boolean);
    if (same.length === record.ids.length) session.deck = same;
  }

  session.cardStatuses.clear();
  for (const card of session.deck) {
    session.cardStatuses.set(card.id, 'pending');
  }
  if (record) applyResume(session.cardStatuses, session.deck, deckKey);
  session.retryPassActive = Boolean(
    record && record.retryPass && [...session.cardStatuses.values()].includes('retry')
  );

  let restoredIdx = -1;
  if (prevCardId) {
    restoredIdx = session.deck.findIndex((c) => c.id === prevCardId);
  } else if (preserveOpposite && prevCard) {
    if (state.subMode === 'rime-master') {
      restoredIdx = session.deck.findIndex((c) => c.onsetId === prevCard.onsetId);
    } else if (state.subMode === 'onset-master') {
      restoredIdx = session.deck.findIndex((c) => c.rimeId === prevCard.rimeId);
    }
  } else if (record && record.currentId) {
    restoredIdx = session.deck.findIndex((c) => c.id === record.currentId);
  }
  session.currentIndex = restoredIdx >= 0 ? restoredIdx : 0;
  resetCardViewState();
  renderAll();
  saveState(state);
}

function resetCardViewState() {
  audioEngine.cancelAll();
  session.revealed = false;
  el.onsetCardBtn.classList.remove('is-speaking');
  el.rimeCardBtn.classList.remove('is-speaking');
  el.cardPair.classList.remove('is-blended');
  el.s1CardBox.classList.remove('is-revealed');
  el.revealPanel.hidden = true;
  el.revealPanel.className = 'reveal-panel';
  el.revealPanel.innerHTML = '';
}

/** Scroll only the strip itself (never the page) so the current card stays centered. */
function centerInStrip(container, item) {
  if (!container || !item) return;
  const target = item.offsetLeft - (container.clientWidth - item.offsetWidth) / 2;
  container.scrollTo({ left: Math.max(0, target), behavior: 'auto' });
}

/** The sound list of a fixed-sound drill: which sound, and in which order its cards come. */
function syncDeckTools() {
  setSegment(el.orderSeg, state.masterOrder);
  // the card order belongs to one-card words only (on the trains this list holds the sound family)
  el.orderSeg.hidden = state.syllableCount !== 1;
  const listsOnsets = state.syllableCount === 1 && state.subMode === 'onset-master';
  el.anchorBarTitle.textContent = listsOnsets
    ? '고정할 앞 소리'
    : state.syllableCount === 1
      ? '고정할 뒤 소리'
      : '고정할 소리 가족 (같은 뒷소리)';
}

/** The sound list of "소리 고정": which onset / rime / rime family the fixed card comes from. */
function renderSubmodeAndAnchors() {
  syncDeckTools();
  if (state.syllableCount === 1) {
    el.deckProgressCounter.textContent =
      session.deck.length === 0
        ? '0 / 0'
        : isEndlessMix()
          ? `${session.currentIndex + 1}장째`
          : `${session.currentIndex + 1} / ${session.deck.length}`;
  }
  el.anchorChipList.innerHTML = '';
  if (state.readPage !== 'fixed') return;

  const isRime = !(state.syllableCount === 1 && state.subMode === 'onset-master');
  const masteredSet = new Set(
    state.syllableCount === 1 ? (isRime ? state.masteredRimes : state.masteredOnsets) : []
  );
  const options = isRime
    ? getOrderedEnabledRimes().map((id) => RIME_BY_ID[id])
    : getEnabledOnsetObjs();

  for (const opt of options) {
    const id = opt.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'option');
    const selected = id === (isRime ? state.selectedRimeId : state.selectedOnsetId);
    const mastered = masteredSet.has(id);
    btn.className = `anchor-chip ${isRime ? '' : 'is-onset'} ${selected ? 'is-selected' : ''} ${mastered ? 'is-mastered' : ''}`;
    btn.setAttribute('aria-selected', String(selected));
    btn.textContent = isRime
      ? `-${formatSegmentDisplay(id, { uppercase: state.uppercase })}`
      : formatSegmentDisplay(id, { uppercase: state.uppercase });
    if (mastered) {
      const check = document.createElement('span');
      check.className = 'anchor-check';
      check.setAttribute('aria-label', '정복 완료');
      check.textContent = '✓';
      btn.appendChild(check);
    }
    btn.addEventListener('click', () => {
      audioEngine.unlockSync();
      audioEngine.sfxTap();
      if (isRime) {
        state.selectedRimeId = id;
      } else {
        state.selectedOnsetId = id;
      }
      closeAnchorPopover();
      saveState(state);
      if (state.syllableCount === 1) rebuildDeck({ preserveOpposite: true });
      else rebuildTrainDeck(); // a fixed train: the next train of the new sound family
    });
    el.anchorChipList.appendChild(btn);
  }
}

function renderProgressStrip() {
  el.progressStrip.innerHTML = '';

  let retryCount = 0;
  for (const card of session.deck) {
    if (session.cardStatuses.get(card.id) === 'retry') retryCount += 1;
  }

  if (retryCount > 0) {
    el.retryFilterToggleBtn.hidden = false;
    el.retryFilterToggleBtn.textContent = session.retryPassActive
      ? `📌 ${retryCount}장 · 전체 보기`
      : `📌 ${retryCount}장 · 모아보기`;
    el.retryFilterToggleBtn.setAttribute('aria-pressed', String(session.retryPassActive));
  } else {
    session.retryPassActive = false;
    el.retryFilterToggleBtn.hidden = true;
  }

  session.deck.forEach((card, idx) => {
    const status = session.cardStatuses.get(card.id) || 'pending';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `strip-pill ${idx === session.currentIndex ? 'is-current' : ''} status-${status}`;

    let chipText = '';
    if (state.subMode === 'rime-master') {
      chipText = formatSegmentDisplay(card.onsetId, { uppercase: state.uppercase });
    } else if (state.subMode === 'onset-master') {
      chipText = `-${formatSegmentDisplay(card.rimeId, { uppercase: state.uppercase })}`;
    } else {
      chipText = formatSegmentDisplay(card.spelling, { uppercase: state.uppercase });
    }

    const badge = status === 'done' ? '⭐' : status === 'retry' ? '📌' : '';
    btn.innerHTML = `<span>${chipText}</span>${badge ? `<span class="strip-badge" aria-hidden="true">${badge}</span>` : ''}`;
    btn.setAttribute('aria-label', `${formatSegmentDisplay(card.spelling, { uppercase: state.uppercase })} 카드 이동`);
    btn.setAttribute('aria-current', idx === session.currentIndex ? 'true' : 'false');

    btn.addEventListener('click', () => {
      audioEngine.unlockSync();
      audioEngine.sfxTap();
      session.currentIndex = idx;
      resetCardViewState();
      renderStage();
      renderProgressStrip();
      renderSubmodeAndAnchors();
      saveState(state);
    });

    el.progressStrip.appendChild(btn);
  });

  centerInStrip(el.progressStrip, el.progressStrip.querySelector('.is-current'));
}

function renderActionButtons() {
  const card = currentCard();
  const status = card ? session.cardStatuses.get(card.id) || 'pending' : 'pending';

  if (session.revealed) {
    setBtnLabel(el.revealOnlyBtn, '🙈', '가리기', '가리기');
  } else {
    setBtnLabel(el.revealOnlyBtn, '👀', '뜻 보기', '뜻');
  }
  el.revealOnlyBtn.setAttribute('aria-pressed', String(session.revealed));
  el.revealOnlyBtn.classList.toggle('btn-reveal-active', session.revealed);

  const isRetry = status === 'retry';
  el.toggleRetryBtn.setAttribute('aria-label', isRetry ? '다시 보기 표시 취소' : '다시 보기 표시');
  setCorner(el.toggleRetryBtn, isRetry, isRetry ? '취소' : '다시');

  const isDone = status === 'done';
  setCorner(el.toggleDoneBtn, isDone, isDone ? '취소' : '읽었어요');
  el.toggleDoneBtn.setAttribute('aria-label', isDone ? '읽었어요 표시 취소' : '읽었어요 표시');

  const hasMultiple = session.deck.length > 1;
  el.prevCardBtn.disabled = !hasMultiple;
  el.nextCardBtn.disabled = !hasMultiple;
}

function renderStage() {
  const card = currentCard();
  if (!card) {
    el.onsetGlyph.textContent = '-';
    el.rimeGlyph.textContent = '--';
    el.cardPair.dataset.len = '3';
    renderAudioStatus();
    renderActionButtons();
    fitWord(el.cardPair);
    return;
  }

  const onsetText = formatSegmentDisplay(ONSET_BY_ID[card.onsetId].text, {
    uppercase: state.uppercase
  });
  const rimeText = formatSegmentDisplay(RIME_BY_ID[card.rimeId].text, {
    uppercase: state.uppercase
  });

  el.onsetGlyph.textContent = onsetText;
  el.rimeGlyph.textContent = rimeText;
  setWordLength(el.cardPair, [onsetText, rimeText]);
  // "소리 고정" on a one-card word: the card that is fixed carries the little pin
  const fixedOne = state.readPage === 'fixed' && state.subMode !== 'transfer';
  el.onsetCardBtn.classList.toggle('is-fixed', fixedOne && state.fixedIndex === 0);
  el.rimeCardBtn.classList.toggle('is-fixed', fixedOne && state.fixedIndex !== 0);

  if (session.revealed) {
    el.cardPair.classList.add('is-blended');
    el.s1CardBox.classList.add('is-revealed');
    renderRevealCardInner(el.revealPanel, card, { uppercase: state.uppercase });
  } else {
    el.cardPair.classList.remove('is-blended');
    el.s1CardBox.classList.remove('is-revealed');
    el.revealPanel.hidden = true;
    el.revealPanel.innerHTML = '';
  }

  renderAudioStatus();
  renderActionButtons();
  fitWord(el.cardPair);
}

function revealCurrentCard() {
  const card = currentCard();
  if (!card) return;
  session.revealed = true;
  el.cardPair.classList.add('is-blended');
  el.s1CardBox.classList.add('is-revealed');
  renderRevealCardInner(el.revealPanel, card, { uppercase: state.uppercase });
  renderAudioStatus();
  renderActionButtons();
  fitWord(el.cardPair); // the tiles may get lower (portrait): the letters are fitted against their new height
}

function hideCurrentCard() {
  session.revealed = false;
  el.cardPair.classList.remove('is-blended');
  el.s1CardBox.classList.remove('is-revealed');
  el.revealPanel.hidden = true;
  el.revealPanel.className = 'reveal-panel';
  el.revealPanel.innerHTML = '';
  renderAudioStatus();
  renderActionButtons();
  fitWord(el.cardPair);
}

function toggleRevealCard() {
  if (session.revealed) {
    hideCurrentCard();
  } else {
    audioEngine.sfxBlend();
    revealCurrentCard();
  }
}

// Marks an element as speaking for one playback. Only the playback that owns the mark may end it: when the
// same button is tapped again while it is still speaking, the first playback is cancelled by the second, and
// the mark used to go off although the second sound was just beginning.
function markSpeaking(element) {
  if (!element) return () => {};
  const token = (element._speakToken = (element._speakToken || 0) + 1);
  element.classList.add('is-speaking');
  return () => {
    if (element._speakToken === token) element.classList.remove('is-speaking');
  };
}

// What to say when a card has no sound: while the list of sounds is still on its way it is only a moment
// (and the settings cannot help), otherwise the parent can switch the preview on
function noSoundMessage(withWord = true) {
  return audioEngine.manifestLoaded
    ? (withWord ? '이 단어의 소리가 아직 없어요. 설정에서 미리듣기를 켤 수 있어요.' : '이 단어의 소리가 없어요. 설정에서 미리듣기를 켤 수 있어요.')
    : '단어 소리를 불러오는 중이에요. 조금만 기다려 주세요.';
}

// Every sound button plays through here. A clip that is listed but cannot be played (file missing on the
// server, decoder error) is told to the child, instead of nothing happening.
async function playSound(key, options) {
  const res = await audioEngine.playVerifiedAsset(key, options);
  if (res && !res.ok && res.reason === 'failed') {
    showToast('소리를 불러오지 못했어요. 다시 한 번 눌러 주세요.');
  }
  return res;
}

async function handlePlayPiece(type) {
  audioEngine.unlockSync();
  const card = currentCard();
  if (!card) return;
  const onset = ONSET_BY_ID[card.onsetId];
  const rime = RIME_BY_ID[card.rimeId];
  const key = type === 'onset' ? card.audioAssets.onset : card.audioAssets.rime;
  const tileEl = type === 'onset' ? el.onsetCardBtn : el.rimeCardBtn;

  const endSpeaking = markSpeaking(tileEl);
  let res;
  if (audioEngine.hasVerifiedAudio(key)) {
    res = await playSound(key);
  } else if (state.parentPreviewEnabled) {
    res = await audioEngine.playParentPreview(type === 'onset' ? onset.previewHint : rime.previewHint);
  } else {
    audioEngine.sfxTap();
    showToast(noSoundMessage(true));
  }
  endSpeaking();
  return res;
}

async function handleBlendHear({ slow = false } = {}) {
  audioEngine.unlockSync();
  const card = currentCard();
  if (!card) return;
  // sound only: the meaning stays hidden until "뜻 보기" is tapped (read first, check by listening)

  if (audioEngine.hasVerifiedAudio(card.audioAssets.blend)) {
    await playSound(card.audioAssets.blend, { slow });
  } else if (state.parentPreviewEnabled) {
    await audioEngine.playParentPreview(card.spelling, { rate: slow ? 0.65 : 0.85 });
  }
}

function findNextIndexInStatuses(targetStatuses, direction = 1, deck = session.deck, curIdx = session.currentIndex, statusMap = session.cardStatuses) {
  const n = deck.length;
  if (n === 0) return -1;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (curIdx + offset * direction + n) % n;
    const status = statusMap.get(deck[idx].id);
    if (targetStatuses.has(status)) return idx;
  }
  return -1;
}

function stepCard(direction) {
  audioEngine.unlockSync();
  if (isEndlessMix() && direction === 1 && session.currentIndex >= session.deck.length - 1) {
    if (!appendMixCard()) {
      showToast('아직 안 나온 새 카드가 없어요. 설정에서 단원을 더 선택하면 계속할 수 있어요.');
      return;
    }
  }
  const n = session.deck.length;
  if (n <= 1) return;
  audioEngine.sfxTap();

  let nextIdx = (session.currentIndex + direction + n) % n;
  if (session.retryPassActive) {
    const retryIdx = findNextIndexInStatuses(new Set(['retry']), direction);
    if (retryIdx !== -1) nextIdx = retryIdx;
  }

  session.currentIndex = nextIdx;
  resetCardViewState();
  renderSubmodeAndAnchors();
  renderProgressStrip();
  renderStage();
  saveState(state);
}

function handleToggleRetry() {
  audioEngine.unlockSync();
  const card = currentCard();
  if (!card) return;
  const prevStatus = session.cardStatuses.get(card.id) || 'pending';

  if (prevStatus === 'retry') {
    session.cardStatuses.set(card.id, 'pending');
    audioEngine.sfxTap();
  } else {
    if (prevStatus === 'done') {
      state.totalStars = Math.max(0, state.totalStars - 1);
      saveState(state);
    }
    session.cardStatuses.set(card.id, 'retry');
    audioEngine.sfxRetry();
  }

  renderHeaderStats();
  renderProgressStrip();
  renderActionButtons();
  saveState(state);
}

function handleToggleDone() {
  audioEngine.unlockSync();
  const card = currentCard();
  if (!card) return;
  const prevStatus = session.cardStatuses.get(card.id) || 'pending';

  if (prevStatus === 'done') {
    session.cardStatuses.set(card.id, 'pending');
    state.totalStars = Math.max(0, state.totalStars - 1);
    saveState(state);
    audioEngine.sfxTap();
    renderHeaderStats();
    renderProgressStrip();
    renderActionButtons();
    return;
  }

  // A quick second tap (double tap) must not star the NEXT card, which the child has not read yet.
  const tappedAt = Date.now();
  if (tappedAt - lastDoneTapAt < DONE_TAP_GUARD_MS) return;
  lastDoneTapAt = tappedAt;

  session.cardStatuses.set(card.id, 'done');
  state.totalStars += 1;
  saveState(state);
  audioEngine.sfxIndependentStar();
  renderHeaderStats();

  const endless = isEndlessMix();
  if (!endless && session.deck.every((c) => session.cardStatuses.get(c.id) === 'done')) {
    session.retryPassActive = false;
    renderProgressStrip();
    openCelebrationModal('s1');
    return;
  }
  if (endless && session.currentIndex >= session.deck.length - 1 && !appendMixCard()) {
    showToast('아직 안 나온 새 카드가 없어요. 설정에서 단원을 더 선택하면 계속할 수 있어요.');
  }

  let nextIdx = -1;
  if (session.retryPassActive) {
    nextIdx = findNextIndexInStatuses(new Set(['retry']), 1);
    if (nextIdx === -1) {
      session.retryPassActive = false;
      nextIdx = findNextIndexInStatuses(new Set(['pending', 'retry']), 1);
    }
  } else {
    nextIdx = findNextIndexInStatuses(new Set(['pending']), 1);
    if (nextIdx === -1) nextIdx = findNextIndexInStatuses(new Set(['retry']), 1);
  }

  if (nextIdx !== -1) {
    session.currentIndex = nextIdx;
    resetCardViewState();
  }
  renderSubmodeAndAnchors();
  renderProgressStrip();
  renderStage();
  saveState(state);
}

// ============================================================================
// MODE A — 2/3-SYLLABLE PHONICS TRAIN CONTROLLER
// ============================================================================

function rebuildTrainDeck({ fresh = false } = {}) {
  audioEngine.cancelAll();
  session.train.revealed = false;
  session.train.retryPassActive = false;
  if (fresh) deleteResumeRecord(deckResumeKey());
  const trainKey = deckResumeKey(); // null for monster play: that deck carries no marks
  session.train.resumeKey = trainKey;

  if (state.trainMode === 'nonsense') {
    const n = state.syllableCount === 3 ? 3 : 2;
    const build = (familyIds, fixedIdx = null) =>
      buildDynamicTrain({
        syllableCount: n,
        enabledOnsetIds: getEnabledOnsets(),
        enabledRimeIds: getOrderedEnabledRimes(),
        deckStrictness: state.deckStrictness,
        verifiedAudioKeys: audioEngine.getVerifiedKeySet(),
        fixedIndex: fixedIdx,
        fixedRimeIds: familyIds
      });
    if (isFixedTrain()) {
      // "고정 기차": one car always comes from the chosen sound family (cards that share a rime)
      const fixedIdx = Math.min(state.fixedIndex, n - 1);
      let familyId = state.selectedRimeId;
      session.train.dynamicTrain = build([familyId], fixedIdx);
      if (!session.train.dynamicTrain) {
        // this family has no usable card under the current units: move on to another enabled family.
        // The substitute belongs to THIS train only — the one-card deck keeps its own sound.
        const other = getOrderedEnabledRimes().find((rimeId) => rimeId !== familyId && build([rimeId], fixedIdx));
        if (other) {
          familyId = other;
          session.train.dynamicTrain = build([other], fixedIdx);
          showToast(`지금 설정으로는 이 소리 가족의 기차를 만들 수 없어 -${other} 가족으로 바꿨어요.`);
        }
      }
      // (when nothing at all could be built, the card itself says so — see renderTrainStage)
      session.train.fixedRimeId = familyId;
    } else {
      session.train.dynamicTrain = build(null);
    }
  } else {
    // words whose sounds the child has been taught (the enabled units) come first; the others follow
    // behind them, so the list still has its length when only a few words are taught so far
    const count = state.syllableCount === 3 ? 3 : 2;
    const taught = getCuratedMultiDeck(count, { enabledRimeIds: getOrderedEnabledRimes(), onlyUnlocked: true });
    const taughtIds = new Set(taught.map((w) => w.id));
    const base = state.trainOrder === 'shuffle'
      ? getCuratedMultiDeck(count, { enabledRimeIds: getOrderedEnabledRimes(), onlyUnlocked: false })
      : [...taught, ...getCuratedMultiDeck(count, { enabledRimeIds: getOrderedEnabledRimes(), onlyUnlocked: false }).filter((w) => !taughtIds.has(w.id))];
    session.train.deck = state.trainOrder === 'shuffle' ? shuffleArray(base) : base;
    session.train.statuses.clear();
    for (const w of session.train.deck) {
      session.train.statuses.set(w.id, 'pending');
    }
    session.train.currentIndex = 0;
    const record = fresh ? null : applyResume(session.train.statuses, session.train.deck, trainKey);
    session.train.retryPassActive = Boolean(
      record && record.retryPass && [...session.train.statuses.values()].includes('retry')
    );
    if (record && record.currentId) {
      const idx = session.train.deck.findIndex((w) => w.id === record.currentId);
      if (idx >= 0) session.train.currentIndex = idx;
    }
  }
  renderTrainAll();
}

function renderTrainControls() {
  const isCurated = state.trainMode === 'curated';
  renderTopBar();

  el.deckProgressCounter.textContent = isCurated && session.train.deck.length > 0
    ? `${session.train.currentIndex + 1} / ${session.train.deck.length}`
    : '';

  el.trainProgressStrip.innerHTML = '';
  if (!isCurated) return;

  const masteredSet = new Set(state.masteredMultiIds);
  let retryCount = 0;
  for (const w of session.train.deck) {
    if (session.train.statuses.get(w.id) === 'retry') retryCount += 1;
  }

  if (retryCount > 0) {
    el.trainRetryToggleBtn.hidden = false;
    el.trainRetryToggleBtn.textContent = session.train.retryPassActive
      ? `📌 ${retryCount}개 · 전체 보기`
      : `📌 ${retryCount}개 · 모아보기`;
    el.trainRetryToggleBtn.setAttribute('aria-pressed', String(session.train.retryPassActive));
  } else {
    session.train.retryPassActive = false;
    el.trainRetryToggleBtn.hidden = true;
  }

  session.train.deck.forEach((word, idx) => {
    const status = session.train.statuses.get(word.id) || 'pending';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `strip-pill ${idx === session.train.currentIndex ? 'is-current' : ''} status-${status}`;
    const label = formatSegmentDisplay(word.spelling, { uppercase: state.uppercase });
    const badge = status === 'done' ? '⭐' : status === 'retry' ? '📌' : masteredSet.has(word.id) ? '✓' : '';
    btn.innerHTML = `<span>${label}</span>${badge ? `<span class="strip-badge" aria-hidden="true">${badge}</span>` : ''}`;
    btn.setAttribute('aria-current', idx === session.train.currentIndex ? 'true' : 'false');
    btn.addEventListener('click', () => {
      audioEngine.cancelAll(); // stop the previous word's sound before moving on
      audioEngine.unlockSync();
      audioEngine.sfxTap();
      session.train.currentIndex = idx;
      session.train.revealed = false;
      renderTrainAll();
    });
    el.trainProgressStrip.appendChild(btn);
  });

  centerInStrip(el.trainProgressStrip, el.trainProgressStrip.querySelector('.is-current'));
}

/**
 * The train's pager. A list deck steps through its cards. A monster / fixed train has no list:
 * "다음" makes a new train (a fixed train keeps its sound family) and "이전" goes back to the trains
 * shown before — so these screens have the same 다음 / 이전 as every other one.
 */
function syncTrainPager(isNonsense = state.trainMode === 'nonsense') {
  if (!isNonsense) {
    el.trainPrevBtn.setAttribute('aria-label', '이전 기차');
    el.trainNextBtn.setAttribute('aria-label', '다음 기차');
    return;
  }
  const canGoBack = session.train.history.length > 0;
  el.trainPrevBtn.disabled = !canGoBack;
  el.trainNextBtn.disabled = false;
  el.trainPrevBtn.setAttribute('aria-label', canGoBack ? '이전 기차로 돌아가기' : '돌아갈 이전 기차 없음');
  el.trainNextBtn.setAttribute('aria-label', '다음 기차 (새 기차)');
}

function renderTrainStage() {
  const item = currentTrainItem();
  const isNonsense = state.trainMode === 'nonsense';

  el.trainBlendBtn.hidden = isNonsense;
  el.trainSlowBtn.hidden = isNonsense;
  el.trainRetryBtn.hidden = isNonsense;
  el.trainDoneBtn.hidden = isNonsense;
  if (isNonsense) el.trainRetryToggleBtn.hidden = true;
  syncTrainPager(isNonsense);

  el.trainCardBox.classList.toggle('is-revealed', Boolean(session.train.revealed));
  el.trainCarsRow.innerHTML = '';
  el.trainCarsRow.classList.toggle('is-3syl', (item?.syllableCount || 2) === 3);
  el.trainCarsRow.classList.toggle('is-blended', Boolean(session.train.revealed && !isNonsense));

  el.trainTagBadge.className = 'train-tag-badge';
  if (!isNonsense && item?.modeTag === 'guided-challenge') {
    el.trainTagBadge.classList.add('is-challenge');
    el.trainTagBadge.textContent = '✨ 도전 단어';
  } else {
    el.trainTagBadge.textContent = '✅ 스스로 읽기';
  }

  if (!item) {
    if (isNonsense) {
      // nothing could be built under the current units: say so instead of showing an empty card. A train
      // cannot be built before the list of sounds has arrived — then it is the list, not the units
      const soundList = audioEngine.getStatus();
      const [headline, detail] = !soundList.manifestLoaded
        ? ['단어 소리를 불러오는 중이에요.', '조금만 기다리면 기차가 나와요.']
        : soundList.manifestError
          ? ['소리 목록을 불러오지 못했어요.', '⚙️ 설정에서 다시 시도해 주세요.']
          : ['지금 설정으로는 기차를 만들 수 없어요.', '⚙️ 설정에서 단원을 더 선택한 뒤 「다음」을 눌러 주세요.'];
      el.trainRevealPanel.hidden = false;
      el.trainRevealPanel.className = 'reveal-panel is-practice';
      el.trainRevealPanel.innerHTML =
        `<div class="reveal-info"><div class="reveal-meaning">${headline}</div>` +
        `<div class="reveal-sub">${detail}</div></div>`;
    } else {
      el.trainRevealPanel.hidden = true;
    }
    renderAudioStatus();
    fitWord(el.trainCarsRow);
    return;
  }

  setWordLength(el.trainCarsRow, item.displayParts);

  item.displayParts.forEach((part, i) => {
    if (i > 0) {
      const conn = document.createElement('span');
      conn.className = 'train-connector';
      conn.setAttribute('aria-hidden', 'true');
      conn.textContent = '-';
      el.trainCarsRow.appendChild(conn);
    }

    const carBtn = document.createElement('button');
    carBtn.type = 'button';
    const isStressed = !isNonsense && session.train.revealed && item.stressIndex === i;
    const isFixedCar = isNonsense && item.fixedIndex === i; // "고정 기차": the car held to the sound family
    carBtn.className = `train-car car-${i} ${isStressed ? 'is-stressed' : ''} ${isFixedCar ? 'is-fixed' : ''}`;
    carBtn.dataset.carIndex = String(i);
    const glyph = formatSegmentDisplay(part, { uppercase: state.uppercase });
    carBtn.innerHTML = `<span class="train-car-glyph">${glyph}</span>`;
    carBtn.setAttribute('aria-label', `${isFixedCar ? '고정 칸 ' : ''}${i + 1}칸 ${glyph} — 누르면 그 소리가 들려요`);
    carBtn.addEventListener('click', () => handleTrainCarTap(i));
    el.trainCarsRow.appendChild(carBtn);
  });

  if (session.train.revealed) {
    renderRevealCardInner(el.trainRevealPanel, item, { uppercase: state.uppercase, isTrain: true });
  } else {
    el.trainRevealPanel.hidden = true;
    el.trainRevealPanel.innerHTML = '';
  }

  el.trainRevealBtn.setAttribute('aria-pressed', String(session.train.revealed));
  el.trainRevealBtn.classList.toggle('btn-reveal-active', session.train.revealed);
  if (isNonsense) {
    setBtnLabel(el.trainRevealBtn, session.train.revealed ? '🙈' : '👀', session.train.revealed ? '몬스터 가리기' : '몬스터 보기', session.train.revealed ? '가리기' : '몬스터');
  } else {
    if (session.train.revealed) {
      setBtnLabel(el.trainRevealBtn, '🙈', '가리기', '가리기');
    } else {
      setBtnLabel(el.trainRevealBtn, '👀', '뜻/강세 보기', '뜻');
    }

    const status = session.train.statuses.get(item.id) || 'pending';
    setCorner(el.trainRetryBtn, status === 'retry', status === 'retry' ? '취소' : '다시');
    setCorner(el.trainDoneBtn, status === 'done', status === 'done' ? '취소' : '읽었어요');

    const multi = session.train.deck.length > 1;
    el.trainPrevBtn.disabled = !multi;
    el.trainNextBtn.disabled = !multi;
  }

  renderAudioStatus();
  fitWord(el.trainCarsRow);
}

function renderTrainAll() {
  renderTrainControls();
  renderTrainStage();
  saveState(state);
}

async function handleTrainCarTap(index) {
  audioEngine.unlockSync();
  const item = currentTrainItem();
  if (!item) return;
  const key = item.partAudioKeys[index];
  const carEl = el.trainCarsRow.querySelector(`[data-car-index="${index}"]`);
  const endSpeaking = markSpeaking(carEl);

  if (audioEngine.hasVerifiedAudio(key)) {
    await playSound(key);
  } else if (state.parentPreviewEnabled) {
    await audioEngine.playParentPreview(item.displayParts[index]);
  } else {
    audioEngine.sfxTap();
    showToast(noSoundMessage(false));
  }
  endSpeaking();
}

async function handleTrainBlendHear({ slow = false } = {}) {
  audioEngine.unlockSync();
  const item = currentTrainItem();
  if (!item || item.isDynamicNonsense || !item.naturalAudioKey) return;
  // sound only — the meaning card waits for "뜻 보기"

  if (audioEngine.hasVerifiedAudio(item.naturalAudioKey)) {
    await playSound(item.naturalAudioKey, { slow });
  } else if (state.parentPreviewEnabled) {
    await audioEngine.playParentPreview(item.spelling, { rate: slow ? 0.65 : 0.85 });
  }
}

function stepTrain(direction) {
  audioEngine.cancelAll(); // never let the previous word's sound run over the next one
  audioEngine.unlockSync();

  if (state.trainMode === 'nonsense') {
    // a monster / fixed train has no list: "다음" makes a new train, "이전" returns to the one before
    if (direction > 0) {
      audioEngine.sfxTap();
      if (session.train.dynamicTrain) {
        session.train.history.push(session.train.dynamicTrain);
        if (session.train.history.length > 30) session.train.history.shift();
      }
      rebuildTrainDeck();
    } else if (session.train.history.length > 0) {
      audioEngine.sfxTap();
      session.train.dynamicTrain = session.train.history.pop();
      session.train.revealed = false;
      renderTrainAll();
    }
    return;
  }

  const n = session.train.deck.length;
  if (n <= 1) return;
  audioEngine.sfxTap();

  let nextIdx = (session.train.currentIndex + direction + n) % n;
  if (session.train.retryPassActive) {
    const rIdx = findNextIndexInStatuses(
      new Set(['retry']),
      direction,
      session.train.deck,
      session.train.currentIndex,
      session.train.statuses
    );
    if (rIdx !== -1) nextIdx = rIdx;
  }

  session.train.currentIndex = nextIdx;
  session.train.revealed = false;
  renderTrainAll();
}

function handleTrainRetryToggle() {
  audioEngine.unlockSync();
  const item = currentTrainItem();
  if (!item || item.isDynamicNonsense) return;
  const prev = session.train.statuses.get(item.id) || 'pending';
  if (prev === 'retry') {
    session.train.statuses.set(item.id, 'pending');
    audioEngine.sfxTap();
  } else {
    if (prev === 'done') {
      state.totalStars = Math.max(0, state.totalStars - 1);
      saveState(state);
    }
    session.train.statuses.set(item.id, 'retry');
    audioEngine.sfxRetry();
  }
  renderHeaderStats();
  renderTrainAll();
}

function handleTrainDoneToggle() {
  audioEngine.unlockSync();
  const item = currentTrainItem();
  if (!item || item.isDynamicNonsense) return;
  const prev = session.train.statuses.get(item.id) || 'pending';

  if (prev === 'done') {
    session.train.statuses.set(item.id, 'pending');
    state.totalStars = Math.max(0, state.totalStars - 1);
    saveState(state);
    audioEngine.sfxTap();
    renderHeaderStats();
    renderTrainAll();
    return;
  }

  // A quick second tap (double tap) must not star the NEXT word, which the child has not read yet.
  const tappedAt = Date.now();
  if (tappedAt - lastDoneTapAt < DONE_TAP_GUARD_MS) return;
  lastDoneTapAt = tappedAt;

  session.train.statuses.set(item.id, 'done');
  state.totalStars += 1;
  if (!state.masteredMultiIds.includes(item.id)) {
    state.masteredMultiIds.push(item.id);
  }
  saveState(state);
  audioEngine.sfxIndependentStar();
  renderHeaderStats();

  const allDone = session.train.deck.every((w) => session.train.statuses.get(w.id) === 'done');
  if (allDone) {
    session.train.retryPassActive = false;
    renderTrainControls();
    openCelebrationModal('train');
    return;
  }

  let nextIdx = -1;
  if (session.train.retryPassActive) {
    nextIdx = findNextIndexInStatuses(
      new Set(['retry']),
      1,
      session.train.deck,
      session.train.currentIndex,
      session.train.statuses
    );
    if (nextIdx === -1) {
      session.train.retryPassActive = false;
      nextIdx = findNextIndexInStatuses(
        new Set(['pending', 'retry']),
        1,
        session.train.deck,
        session.train.currentIndex,
        session.train.statuses
      );
    }
  } else {
    nextIdx = findNextIndexInStatuses(
      new Set(['pending']),
      1,
      session.train.deck,
      session.train.currentIndex,
      session.train.statuses
    );
    if (nextIdx === -1) {
      nextIdx = findNextIndexInStatuses(
        new Set(['retry']),
        1,
        session.train.deck,
        session.train.currentIndex,
        session.train.statuses
      );
    }
  }

  if (nextIdx !== -1) {
    session.train.currentIndex = nextIdx;
    session.train.revealed = false;
  }
  renderTrainAll();
}

// ============================================================================
// MODE B — LISTENING QUIZ CONTROLLER (1-SYL & 2/3-SYL)
// ============================================================================

function buildQuizQuestion({ autoPlay = false } = {}) {
  audioEngine.cancelAll();
  const qState = session.quiz;
  qState.s1Question = null;
  qState.wrongOptionIds = new Set();
  qState.multiQuestion = null;
  qState.placedSlots = [];
  qState.usedTileIds = new Set();
  qState.isSolved = false;
  qState.hadMistake = false;

  const verifiedKeys = audioEngine.getVerifiedKeySet();

  if (state.syllableCount === 1) {
    const enabledOnsetSet = new Set(getEnabledOnsets());
    const enabledRimeSet = new Set(getOrderedEnabledRimes());
    let pool = APPROVED_CARDS.filter(
      (c) =>
        c.allowedModes.modeB &&
        enabledOnsetSet.has(c.onsetId) &&
        enabledRimeSet.has(c.rimeId) &&
        verifiedKeys.has(c.audioAssets.blend)
    );
    if (state.wordFilter !== 'all') {
      const filtered = pool.filter((c) =>
        state.wordFilter === 'real' ? c.status === 'regular-real' : c.status === 'reviewed-nonword'
      );
      if (filtered.length >= 2) pool = filtered;
    }

    const candidates = shuffleArray(
      pool.length > 1 ? pool.filter((c) => c.id !== qState.lastTargetId) : pool
    );

    for (const target of candidates.slice(0, 25)) {
      const askPart =
        state.quizFocus === 'mixed'
          ? qState.mixedCounter % 2 === 0
            ? 'onset'
            : 'rime'
          : state.quizFocus;
      qState.mixedCounter += 1;

      const peerPool = pool.filter((c) =>
        askPart === 'onset' ? c.rimeId === target.rimeId : c.onsetId === target.onsetId
      );

      const q = validateAndBuildModeBQuestion({
        targetCard: target,
        askPart,
        candidatePool: peerPool,
        verifiedAudioKeys: verifiedKeys,
        maxChoices: 4
      });

      if (q) {
        qState.s1Question = q;
        qState.lastTargetId = target.id;
        break;
      }
    }
  } else {
    const sylCount = state.syllableCount === 3 ? 3 : 2;
    // questions on words whose sounds the child has been taught first (see the word trains); only when
    // that leaves nothing to ask does the quiz fall back to every word of this length
    const taughtPool = getCuratedMultiDeck(sylCount, { enabledRimeIds: getOrderedEnabledRimes(), onlyUnlocked: true })
      .filter((w) => verifiedKeys.has(w.naturalAudioKey));
    const pool = taughtPool.length > 1 ? taughtPool : getCuratedMultiDeck(sylCount);
    const verifiedPool = pool.filter((w) => verifiedKeys.has(w.naturalAudioKey));
    const candidates = shuffleArray(
      verifiedPool.length > 1
        ? verifiedPool.filter((w) => w.id !== qState.lastTargetId)
        : verifiedPool
    );

    for (const target of candidates) {
      const q = validateAndBuildMultiQuizQuestion({
        targetWord: target,
        candidateWords: verifiedPool,
        verifiedAudioKeys: verifiedKeys,
        distractorCount: sylCount === 3 ? 2 : 2
      });
      if (q) {
        qState.multiQuestion = q;
        qState.placedSlots = Array(sylCount).fill(null);
        qState.lastTargetId = target.id;
        break;
      }
    }
  }

  renderQuizView();
  if (autoPlay) {
    playQuizAudio({ slow: false });
  }
}

function renderQuizView() {
  const qState = session.quiz;
  renderTopBar(); // every path into the quiz (flip button, celebration dialog, reload) must switch the view
  el.quizStreakVal.textContent = String(state.quizStreak);
  el.quizCorrectVal.textContent = String(state.quizCorrectCount);

  const isOne = state.syllableCount === 1;
  el.quizMultiHintBar.hidden = isOne;
  el.quizS1Puzzle.hidden = !isOne;
  el.quizMultiPuzzle.hidden = isOne;
  el.quizPuzzleArea.classList.toggle('is-revealed', qState.isSolved);
  el.quizPuzzleArea.classList.toggle('is-multi', !isOne);

  el.quizRevealPanel.hidden = true;
  el.quizRevealPanel.innerHTML = '';
  el.quizChoicesGrid.innerHTML = '';
  el.quizUnavailableMsg.hidden = true;
  el.quizNextBtn.classList.remove('is-solved', 'is-retry'); // landscape: the tall "next" tile waits for the answer

  if (isOne) {
    el.quizChoicesGrid.className = 'quiz-choices';
    const q = qState.s1Question;
    if (!q) {
      el.quizListenBtn.disabled = true;
      el.quizSlowBtn.disabled = true;
      el.quizOnsetGlyph.textContent = '?';
      el.quizRimeGlyph.textContent = '?';
      el.quizUnavailableMsg.hidden = false;
      const soundList = audioEngine.getStatus();
      el.quizUnavailableMsg.textContent = !soundList.manifestLoaded
        ? '단어 소리를 불러오는 중이에요. 조금만 기다려 주세요.'
        : soundList.manifestError
          ? '소리 목록을 불러오지 못했어요. 설정(⚙️)에서 다시 시도해 주세요.'
          : '현재 설정된 단원에서 소리 퀴즈를 낼 단어가 부족해요. 설정에서 단원을 더 선택해 주세요.';
      el.quizNextBtn.classList.add('is-retry');
      setQuizNext('🔄', '다시 찾기', '다시 찾기');
      return;
    }

    el.quizListenBtn.disabled = false;
    el.quizSlowBtn.disabled = false;

    const card = q.targetCard;
    const onsetText = formatSegmentDisplay(card.onsetId, { uppercase: state.uppercase });
    const rimeText = formatSegmentDisplay(card.rimeId, { uppercase: state.uppercase });
    setWordLength(el.quizS1Puzzle, [onsetText, rimeText]);

    el.quizOnsetBox.className = 'phonics-tile tile-onset';
    el.quizRimeBox.className = 'phonics-tile tile-rime';
    el.quizOnsetGlyph.classList.remove('is-long');
    el.quizRimeGlyph.classList.remove('is-long');

    if (q.askPart === 'onset') {
      el.quizRimeGlyph.textContent = rimeText;
      if (qState.isSolved) {
        el.quizOnsetBox.classList.add('quiz-tile-correct');
        el.quizOnsetGlyph.textContent = onsetText;
      } else {
        el.quizOnsetBox.classList.add('quiz-tile-question');
        el.quizOnsetGlyph.textContent = '?';
      }
    } else {
      el.quizOnsetGlyph.textContent = onsetText;
      if (qState.isSolved) {
        el.quizRimeBox.classList.add('quiz-tile-correct');
        el.quizRimeGlyph.textContent = rimeText;
      } else {
        el.quizRimeBox.classList.add('quiz-tile-question');
        el.quizRimeGlyph.textContent = '?';
      }
    }

    el.quizS1Puzzle.classList.toggle('is-blended', qState.isSolved);
    // once the answer is right, each tile plays its own sound when tapped — like a reading card
    setQuizTileTappable(el.quizOnsetBox, qState.isSolved, `앞 소리 ${onsetText}`);
    setQuizTileTappable(el.quizRimeBox, qState.isSolved, `뒷소리 ${rimeText}`);

    for (const ch of q.choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isWrong = qState.wrongOptionIds.has(ch.optionId);
      const isWin = qState.isSolved && ch.isCorrect;
      btn.className = `quiz-choice-btn ${isWrong ? 'is-wrong' : ''} ${isWin ? 'is-correct' : ''}`;
      btn.disabled = qState.isSolved || isWrong;
      const label =
        q.askPart === 'rime'
          ? `-${formatSegmentDisplay(ch.text, { uppercase: state.uppercase })}`
          : formatSegmentDisplay(ch.text, { uppercase: state.uppercase });
      const labelSpan = document.createElement('span'); // in a span: script measures it (see fitQuizChoices)
      labelSpan.textContent = label;
      btn.appendChild(labelSpan);
      btn.addEventListener('click', () => handleS1QuizAnswer(ch));
      el.quizChoicesGrid.appendChild(btn);
    }

    if (qState.isSolved) {
      renderRevealCardInner(el.quizRevealPanel, card, { uppercase: state.uppercase });
      el.quizNextBtn.classList.add('is-solved');
      setQuizNext('➡️', '다음 문제!', '다음 문제');
    } else {
      setQuizNext('✏️', '맞히고 나서 눌러요', '먼저 맞히기');
    }
    fitWord(el.quizS1Puzzle);
    fitQuizChoices();
    return;
  }

  // 2-syllable / 3-syllable Quiz rendering
  el.quizChoicesGrid.className = 'quiz-choices';
  const mq = qState.multiQuestion;
  if (!mq) {
    el.quizListenBtn.disabled = true;
    el.quizSlowBtn.disabled = true;
    el.quizMultiSlotsRow.innerHTML = '';
    el.quizClearSlotsBtn.hidden = true;
    el.quizUnavailableMsg.hidden = false;
    el.quizUnavailableMsg.textContent = '두·세 칸 단어의 소리가 준비되면 소리 퀴즈를 풀 수 있어요.';
    el.quizNextBtn.classList.add('is-retry');
    setQuizNext('🔄', '다시 찾기', '다시 찾기');
    return;
  }

  el.quizListenBtn.disabled = false;
  el.quizSlowBtn.disabled = false;
  el.quizMultiSlotsRow.innerHTML = '';
  el.quizMultiSlotsRow.classList.toggle('is-3syl', mq.expectedParts.length === 3);
  el.quizMultiSlotsRow.classList.toggle('is-blended', qState.isSolved);

  qState.placedSlots.forEach((slotObj, idx) => {
    if (idx > 0) {
      const conn = document.createElement('span');
      conn.className = 'train-connector';
      conn.setAttribute('aria-hidden', 'true');
      conn.textContent = '-';
      el.quizMultiSlotsRow.appendChild(conn);
    }
    const slotBtn = document.createElement('button');
    slotBtn.type = 'button';
    slotBtn.className = `quiz-slot-car ${slotObj ? 'is-filled' : ''} ${qState.isSolved ? 'is-correct' : ''}`;
    slotBtn.dataset.slotIndex = String(idx);
    slotBtn.disabled = !slotObj;
    // the text sits in a span of its own: script measures its real width when it fits the letters to the
    // slot (a centred text that is too wide overflows on both sides, and only one side counts as scroll)
    const slotText = document.createElement('span');
    slotText.className = 'quiz-slot-text';
    slotText.textContent = slotObj
      ? formatSegmentDisplay(slotObj.text, { uppercase: state.uppercase })
      : '?';
    slotBtn.appendChild(slotText);
    slotBtn.setAttribute('aria-label', `${idx + 1}번 기차 칸${
      slotObj
        ? qState.isSolved
          ? ` (${slotObj.text}, 누르면 그 소리가 들려요)`
          : ` (${slotObj.text}, 누르면 취소)`
        : ' 비어 있음'
    }`);
    // before the answer: tapping a filled slot takes it back; after: it plays that syllable
    slotBtn.addEventListener('click', () => handleQuizSlotTap(idx));
    el.quizMultiSlotsRow.appendChild(slotBtn);
  });

  const anyPlaced = qState.placedSlots.some(Boolean);
  el.quizClearSlotsBtn.hidden = !anyPlaced || qState.isSolved;

  for (const tile of mq.bankTiles) {
    const used = qState.usedTileIds.has(tile.tileId);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `quiz-choice-btn is-bank-tile ${used ? 'is-used' : ''}`;
    btn.disabled = used || qState.isSolved;
    const tileSpan = document.createElement('span'); // in a span: script measures it (see fitQuizChoices)
    tileSpan.textContent = formatSegmentDisplay(tile.text, { uppercase: state.uppercase });
    btn.appendChild(tileSpan);
    btn.addEventListener('click', () => handlePickBankTile(tile));
    el.quizChoicesGrid.appendChild(btn);
  }

  if (qState.isSolved) {
    renderRevealCardInner(el.quizRevealPanel, mq.targetWord, { uppercase: state.uppercase, isTrain: true });
    el.quizNextBtn.classList.add('is-solved');
    setQuizNext('➡️', '다음 문제!', '다음 문제');
  } else {
    setQuizNext('⏭️', '다른 문제', '다른 문제'); // a two/three-card question may be skipped (see syncQuizNextLock)
  }
  sizeTiles(el.quizPuzzleArea);
  fitQuizSlots();
  fitQuizChoices();
}

async function playQuizAudio({ slow = false } = {}) {
  audioEngine.unlockSync();
  const key =
    state.syllableCount === 1
      ? session.quiz.s1Question?.audioKey
      : session.quiz.multiQuestion?.audioKey;
  if (!key) return;

  if (!audioEngine.hasVerifiedAudio(key)) {
    showToast(audioEngine.manifestLoaded ? '소리가 없는 단어는 소리 퀴즈에 사용할 수 없어요.' : '단어 소리를 불러오는 중이에요. 조금만 기다려 주세요.');
    return;
  }
  await playSound(key, { slow });
}

function handleS1QuizAnswer(choice) {
  audioEngine.unlockSync();
  const qState = session.quiz;
  if (!qState.s1Question || qState.isSolved) return;

  if (choice.isCorrect) {
    qState.isSolved = true;
    state.quizCorrectCount += 1;
    if (!qState.hadMistake) {
      state.quizStreak += 1;
      if (state.quizStreak > state.bestQuizStreak) {
        state.bestQuizStreak = state.quizStreak;
      }
    } else {
      state.quizStreak = 0;
    }
    saveState(state);
    audioEngine.sfxIndependentStar();
    renderQuizView();
  } else {
    qState.wrongOptionIds.add(choice.optionId);
    qState.hadMistake = true;
    state.quizStreak = 0;
    saveState(state);
    audioEngine.sfxRetry();
    renderQuizView();
  }
}

function handlePickBankTile(tile) {
  audioEngine.unlockSync();
  const qState = session.quiz;
  if (!qState.multiQuestion || qState.isSolved) return;
  if (qState.usedTileIds.has(tile.tileId)) return;

  const emptyIdx = qState.placedSlots.findIndex((s) => s === null);
  if (emptyIdx === -1) return;

  qState.placedSlots[emptyIdx] = tile;
  qState.usedTileIds.add(tile.tileId);
  audioEngine.sfxTap();

  if (qState.placedSlots.every(Boolean)) {
    const placedTexts = qState.placedSlots.map((s) => s.text);
    const ok = checkMultiQuizAnswer(placedTexts, qState.multiQuestion.expectedParts);
    if (ok) {
      qState.isSolved = true;
      state.quizCorrectCount += 1;
      if (!qState.hadMistake) {
        state.quizStreak += 1;
        if (state.quizStreak > state.bestQuizStreak) {
          state.bestQuizStreak = state.quizStreak;
        }
      } else {
        state.quizStreak = 0;
      }
      saveState(state);
      audioEngine.sfxIndependentStar();
      renderQuizView();
      return;
    }

    qState.hadMistake = true;
    state.quizStreak = 0;
    saveState(state);
    audioEngine.sfxRetry();
    renderQuizView();
    el.quizMultiSlotsRow.querySelectorAll('.quiz-slot-car').forEach((slotEl) => {
      slotEl.classList.add('is-wrong');
    });
    showToast('아쉬워요! 소리를 다시 듣고 칸을 눌러 바꿔보세요.');
    return;
  }

  renderQuizView();
}

function handleRemoveSlot(slotIdx) {
  audioEngine.unlockSync();
  const qState = session.quiz;
  if (qState.isSolved) return;
  const tile = qState.placedSlots[slotIdx];
  if (!tile) return;
  qState.placedSlots[slotIdx] = null;
  qState.usedTileIds.delete(tile.tileId);
  audioEngine.sfxTap();
  renderQuizView();
}

/** A quiz slot before the answer: tapping takes the syllable back. After the answer: it plays that syllable. */
function handleQuizSlotTap(slotIdx) {
  if (!session.quiz.isSolved) {
    handleRemoveSlot(slotIdx);
    return;
  }
  playSolvedQuizPart(slotIdx);
}

/** Make a plain puzzle tile act (and read out) like a button only while its sound can be played. */
function setQuizTileTappable(tile, on, label) {
  if (on) {
    tile.setAttribute('role', 'button');
    tile.tabIndex = 0;
    tile.setAttribute('aria-label', `${label} — 누르면 그 소리가 들려요`);
  } else {
    tile.removeAttribute('role');
    tile.removeAttribute('aria-label');
    tile.tabIndex = -1;
  }
}

/**
 * After a right answer, the solved word behaves like a reading card: tapping a tile plays that part
 * alone. `part` is 'onset' / 'rime' for a one-syllable puzzle, or the slot index of a word-train quiz.
 */
async function playSolvedQuizPart(part) {
  audioEngine.unlockSync();
  const qState = session.quiz;
  let key = null;
  let preview = '';
  let tileEl = null;
  if (typeof part === 'number') {
    const word = qState.multiQuestion?.targetWord;
    key = word?.partAudioKeys?.[part];
    preview = word?.displayParts?.[part] || '';
    tileEl = el.quizMultiSlotsRow.querySelector(`.quiz-slot-car[data-slot-index="${part}"]`);
  } else {
    const card = qState.s1Question?.targetCard;
    if (!card) return;
    key = part === 'onset' ? card.audioAssets.onset : card.audioAssets.rime;
    preview = part === 'onset' ? ONSET_BY_ID[card.onsetId].previewHint : RIME_BY_ID[card.rimeId].previewHint;
    tileEl = part === 'onset' ? el.quizOnsetBox : el.quizRimeBox;
  }
  if (!tileEl) return;

  const endQuizSpeaking = markSpeaking(tileEl);
  try {
    if (audioEngine.hasVerifiedAudio(key)) {
      await playSound(key);
    } else if (state.parentPreviewEnabled) {
      await audioEngine.playParentPreview(preview);
    } else {
      audioEngine.sfxTap();
      showToast(noSoundMessage(false));
    }
  } finally {
    endQuizSpeaking();
  }
}

function handleClearAllSlots() {
  audioEngine.unlockSync();
  const qState = session.quiz;
  if (qState.isSolved) return;
  qState.placedSlots = qState.placedSlots.map(() => null);
  qState.usedTileIds.clear();
  audioEngine.sfxTap();
  renderQuizView();
}

// ============================================================================
// CELEBRATION MODAL & SETTINGS DRAWER
// ============================================================================

function openCelebrationModal(source = 's1') {
  audioEngine.sfxFanfare();

  if (source === 'train') {
    const doneCount = session.train.deck.filter(
      (w) => session.train.statuses.get(w.id) === 'done'
    ).length;
    el.celebrationTitle.textContent = `${state.syllableCount}음절 기차 완주 축하해요!`;
    el.celebrationBody.textContent = `준비된 ${session.train.deck.length}개의 기차 단어를 끝까지 멋지게 읽었어요!`;
    el.celebrationTransferBtn.hidden = true;
    el.celebrationNextBtn.textContent =
      state.syllableCount === 2 ? '3음절 기차 도전하기 →' : '소리 퀴즈 도전하기 →';
    el.celebrationNextBtn.dataset.celebrateAction = state.syllableCount === 2 ? 'go-syl3' : 'go-quiz';
    el.celebrationStats.textContent = `⭐ ${doneCount}개 모두 완료!`;
  } else {
    const doneCount = session.deck.filter((c) => session.cardStatuses.get(c.id) === 'done').length;
    el.celebrationNextBtn.dataset.celebrateAction = 'next-anchor';

    if (state.subMode === 'rime-master') {
      if (!state.masteredRimes.includes(state.selectedRimeId)) {
        state.masteredRimes.push(state.selectedRimeId);
      }
      const rimeText = state.uppercase
        ? `-${state.selectedRimeId.toUpperCase()}`
        : `-${state.selectedRimeId}`;
      el.celebrationTitle.textContent = `${rimeText} 정복 완료!`;
      el.celebrationBody.textContent = `준비된 ${session.deck.length}개 단어를 모두 끝까지 읽었어요!`;
      el.celebrationTransferBtn.hidden = false;
      el.celebrationNextBtn.textContent = '다음 뒤 소리 도전하기 →';
    } else if (state.subMode === 'onset-master') {
      if (!state.masteredOnsets.includes(state.selectedOnsetId)) {
        state.masteredOnsets.push(state.selectedOnsetId);
      }
      const onsetText = state.uppercase
        ? state.selectedOnsetId.toUpperCase()
        : state.selectedOnsetId;
      el.celebrationTitle.textContent = `앞 소리 ${onsetText} 정복 완료!`;
      el.celebrationBody.textContent = `선택된 ${session.deck.length}개 단어를 모두 끝까지 읽었어요!`;
      el.celebrationTransferBtn.hidden = false;
      el.celebrationNextBtn.textContent = '다음 앞 소리 도전하기 →';
    } else {
      state.transferClearedCount += 1;
      el.celebrationTitle.textContent = '섞어 읽기 전이 확인 완료!';
      el.celebrationBody.textContent = '여러 소리가 섞여 있어도 스스로 글자를 읽어냈어요!';
      el.celebrationTransferBtn.hidden = true;
      el.celebrationNextBtn.textContent = '새 5문제 더 풀기 →';
    }
    el.celebrationStats.textContent = `⭐ ${doneCount}개 모두 완료!`;
    renderSubmodeAndAnchors();
  }

  saveState(state);
  el.celebrationBackdrop.hidden = false;
  el.celebrationNextBtn.focus();
}

function closeCelebrationModal() {
  const focusWasInside = el.celebrationBackdrop.contains(document.activeElement);
  el.celebrationBackdrop.hidden = true;
  // the focus was on the celebration's own button: hand it to the word on screen. Left to fall back to the
  // page, a press of Enter marked the card as read (it is the page's "⭐" key)
  if (focusWasInside || document.activeElement === document.body) {
    const target = state.appMode === 'read' && state.syllableCount === 1
      ? el.rimeCardBtn
      : state.appMode === 'read'
        ? el.trainCarsRow.querySelector('.train-car')
        : el.quizListenBtn;
    if (target && typeof target.focus === 'function' && !target.disabled) {
      try {
        target.focus({ preventScroll: true });
      } catch {
        target.focus();
      }
    }
  }
}

function handleCelebrationNext() {
  const action = el.celebrationNextBtn.dataset.celebrateAction;
  closeCelebrationModal();
  if (action === 'go-syl3') {
    state.readPage = 'mix'; // the real-word trains live on the 섞어 읽기 page
    state.readLength = 3;
    state.syllableCount = 3;
    state.readLengths.mix = 3;
    state.trainMode = 'curated';
    saveState(state);
    rebuildTrainDeck();
    return;
  }
  if (action === 'go-quiz') {
    // the quiz opens with its own last length (a three-card train does not force it)
    state.appMode = 'quiz';
    state.syllableCount = state.quizLength;
    saveState(state);
    renderTopBar();
    buildQuizQuestion({ autoPlay: false });
    return;
  }

  if (state.subMode === 'rime-master') {
    const enabled = getOrderedEnabledRimes();
    const cur = enabled.indexOf(state.selectedRimeId);
    state.selectedRimeId = enabled[(cur + 1) % enabled.length];
    saveState(state);
    rebuildDeck();
  } else if (state.subMode === 'onset-master') {
    const onsetIds = getEnabledOnsets();
    const cur = onsetIds.indexOf(state.selectedOnsetId);
    state.selectedOnsetId = onsetIds[(cur + 1) % onsetIds.length];
    saveState(state);
    rebuildDeck();
  } else if (session.transferFocused) {
    // "새 5문제 더 풀기": a new check around the same sound. The endless line and its marks are not touched.
    startFocusedCheck(session.transferFocused);
  } else {
    rebuildDeck({ fresh: true });
  }
}

function startTransferAfterMastery() {
  // the 5-card check is built around the sound that was just mastered
  startFocusedCheck({
    rimeId: state.subMode === 'rime-master' ? state.selectedRimeId : null,
    onsetId: state.subMode === 'onset-master' ? state.selectedOnsetId : null
  });
}

/**
 * The fixed 5-card "전이 확인" (the one fixed-length version of 섞어 읽기), built around one sound.
 * It has its own resume record, so the endless line and its marks stay as they are.
 */
function startFocusedCheck(focus) {
  closeCelebrationModal();
  state.readPage = 'mix';
  state.readLength = 1;
  state.syllableCount = 1;
  state.readLengths.mix = 1;
  state.subMode = 'transfer';
  saveState(state);
  const sameFocus = session.transferFocused
    && session.transferFocused.rimeId === (focus?.rimeId || null)
    && session.transferFocused.onsetId === (focus?.onsetId || null);
  // made again around the same sound (a setting changed meanwhile): the marks of the cards that are in it again stay
  const marksBefore = sameFocus ? new Map(session.cardStatuses) : null;
  session.transferFocused = { rimeId: focus?.rimeId || null, onsetId: focus?.onsetId || null };
  session.resumeKey = deckResumeKey(); // its own "focus" record; the endless line keeps its own
  deleteResumeRecord(session.resumeKey);

  const deck = getTransferDeck(getEnabledOnsets(), getOrderedEnabledRimes(), {
    wordFilter: state.wordFilter,
    deckStrictness: state.deckStrictness,
    count: 5,
    focusRimeId: session.transferFocused.rimeId,
    focusOnsetId: session.transferFocused.onsetId
  });
  session.deck = deck;
  session.cardStatuses.clear();
  for (const c of deck) session.cardStatuses.set(c.id, (marksBefore && marksBefore.get(c.id)) || 'pending');
  session.retryPassActive = false;
  session.currentIndex = Math.max(0, deck.findIndex((c) => session.cardStatuses.get(c.id) !== 'done'));
  resetCardViewState();
  renderAll();
  saveState(state);
}

function renderSettingsDrawer() {
  el.caseLowerBtn.classList.toggle('is-active', !state.uppercase);
  el.caseUpperBtn.classList.toggle('is-active', state.uppercase);
  el.deckFullBtn.classList.toggle('is-active', state.deckStrictness !== 'strict');
  el.deckStrictBtn.classList.toggle('is-active', state.deckStrictness === 'strict');
  el.book4OnsetsToggle.checked = state.includeBook4Onsets;

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.filter === state.wordFilter);
  });

  el.sfxToggle.checked = state.sfxEnabled;
  el.parentPreviewToggle.checked = state.parentPreviewEnabled;
  el.parentTipToggle.checked = state.showParentTips;
  el.storageWarnBox.hidden = storageAvailable;
  // "지금 보는 목록만 처음부터": only the lists that keep 📌 / ⭐ marks (fixed-sound drills, word trains)
  const restartable = state.appMode === 'read'
    && (state.syllableCount === 1 ? state.subMode !== 'transfer' : state.trainMode === 'curated');
  el.resetCurrentDeckBtn.disabled = !restartable;

  el.unitCheckboxesContainer.innerHTML = '';
  const enabledSet = new Set(state.enabledRimes);

  let lastBook = null;
  for (const unit of UNITS) {
    if (unit.book !== lastBook) {
      lastBook = unit.book;
      const h = document.createElement('div');
      h.className = 'book-group-heading';
      h.textContent = STAGE_META[unit.book]?.title || `${getStageNumber(unit.book)}단계`;
      el.unitCheckboxesContainer.appendChild(h);
    }

    const card = document.createElement('div');
    card.className = 'unit-card';

    const allChecked = unit.rimeIds.every((id) => enabledSet.has(id));
    const someChecked = unit.rimeIds.some((id) => enabledSet.has(id));

    const headerLabel = document.createElement('label');
    headerLabel.className = 'unit-header-label';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = allChecked;
    checkbox.indeterminate = !allChecked && someChecked;

    checkbox.addEventListener('change', () => {
      const next = new Set(state.enabledRimes);
      if (checkbox.checked) {
        unit.rimeIds.forEach((id) => next.add(id));
      } else {
        unit.rimeIds.forEach((id) => next.delete(id));
      }
      if (next.size === 0) {
        checkbox.checked = true;
        showToast('최소 1개 이상의 뒤 소리가 선택되어야 해요.');
        return;
      }
      state.enabledRimes = RIMES.filter((r) => next.has(r.id)).map((r) => r.id);
      saveState(state);
      renderSettingsDrawer();
      refreshActiveViewAfterConfigChange();
    });

    const titleSpan = document.createElement('span');
    titleSpan.textContent = unit.title;
    headerLabel.append(checkbox, titleSpan);

    const rimesRow = document.createElement('div');
    rimesRow.className = 'unit-rimes-row';

    for (const rimeId of unit.rimeIds) {
      const rime = RIME_BY_ID[rimeId];
      const pill = document.createElement('button');
      pill.type = 'button';
      const checked = enabledSet.has(rimeId);
      pill.className = `rime-check-chip ${checked ? 'is-checked' : ''}`;
      pill.setAttribute('aria-pressed', String(checked));
      pill.textContent = `${checked ? '✓ ' : ''}-${rime.text}`;
      pill.addEventListener('click', () => {
        const next = new Set(state.enabledRimes);
        if (next.has(rimeId)) {
          if (next.size <= 1) {
            showToast('최소 1개 이상의 뒤 소리가 선택되어야 해요.');
            return;
          }
          next.delete(rimeId);
        } else {
          next.add(rimeId);
        }
        state.enabledRimes = RIMES.filter((r) => next.has(r.id)).map((r) => r.id);
        saveState(state);
        renderSettingsDrawer();
        refreshActiveViewAfterConfigChange();
      });
      rimesRow.appendChild(pill);
    }

    card.append(headerLabel, rimesRow);
    el.unitCheckboxesContainer.appendChild(card);
  }

  renderAudioStatus();
}

function refreshActiveViewAfterConfigChange() {
  if (state.appMode === 'quiz') {
    buildQuizQuestion({ autoPlay: false });
  } else if (state.syllableCount === 1) {
    rebuildDeck();
  } else {
    rebuildTrainDeck();
  }
}

function renderAll() {
  renderHeaderStats();
  renderTopBar();
  if (state.appMode === 'quiz') {
    renderQuizView();
  } else if (state.syllableCount === 1) {
    renderSubmodeAndAnchors();
    renderProgressStrip();
    renderStage();
  } else {
    renderTrainAll();
  }
  renderAudioStatus();
  renderSettingsDrawer();
}

function openDrawer() {
  renderSettingsDrawer();
  el.drawerBackdrop.hidden = false;
  el.openSettingsBtn.setAttribute('aria-expanded', 'true');
  el.closeSettingsBtn.focus();
}

function closeDrawer() {
  el.drawerBackdrop.hidden = true;
  el.openSettingsBtn.setAttribute('aria-expanded', 'false');
  el.openSettingsBtn.focus();
}

// ===== Parent Guide (6 tabs: how to use the app, then the phonics guide with clickable verified-MP3 examples) =====

let guideTabIndex = 0;
let guideTrigger = null;
// the first tab is "사용법": 📖 opens there, and so does the ⚙️ drawer's "사용법 보기" button
const USAGE_TAB_INDEX = Math.max(0, PHONICS_GUIDE_TABS.findIndex((tab) => tab.id === 'usage'));

function renderGuide(tabIndex) {
  const idx = Math.min(Math.max(tabIndex, 0), PHONICS_GUIDE_TABS.length - 1);
  guideTabIndex = idx;
  const tab = PHONICS_GUIDE_TABS[idx];

  el.guideTabBar.innerHTML = PHONICS_GUIDE_TABS.map(
    (t, i) =>
      `<button class="guide-tab${i === idx ? ' is-active' : ''}" type="button" role="tab" aria-selected="${i === idx}" data-guide-tab="${i}">${escapeHtml(t.label)}</button>`
  ).join('');

  // "what to do" lines of a section, and the sources of the guide (links open in a new tab)
  const points = (items) => (items && items.length
    ? `<ul class="guide-points">${items.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
    : '');
  const refs = (items) => (items && items.length
    ? `<ul class="guide-refs">${items.map((r) => `<li>${r.url
      ? `<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.label)}</a>`
      : escapeHtml(r.label)}</li>`).join('')}</ul>`
    : '');

  el.guideBody.innerHTML =
    `<p class="guide-intro">${escapeHtml(tab.intro)}</p>` +
    tab.sections
      .map((section, si) => {
        const chips = (section.examples || [])
          .map((ex, ei) => {
            const usable = audioEngine.hasVerifiedAudio(ex.audioKey);
            return `<button class="guide-example-chip" type="button" data-guide-example="${si}:${ei}" ${usable ? '' : 'disabled'} aria-label="${escapeHtml(ex.label)} 발음 듣기"><span>${escapeHtml(ex.label)}</span><small>${escapeHtml(ex.sub)}</small></button>`;
          })
          .join('');
        return `<section class="guide-card">
          <h3>${escapeHtml(section.heading)}</h3>
          ${section.body ? `<p>${escapeHtml(section.body)}</p>` : ''}
          ${points(section.points)}
          ${section.tip ? `<p class="guide-tip">${escapeHtml(section.tip)}</p>` : ''}
          ${chips ? `<div class="guide-examples">${chips}</div>` : ''}
          ${refs(section.refs)}
        </section>`;
      })
      .join('');
}

function openGuide(tabIndex = guideTabIndex, trigger = el.openGuideBtn) {
  audioEngine.cancelAll();
  guideTrigger = trigger;
  renderGuide(tabIndex);
  el.guideBackdrop.hidden = false;
  el.openGuideBtn.setAttribute('aria-expanded', 'true');
  el.closeGuideBtn.focus();
}

function closeGuide() {
  audioEngine.cancelAll();
  el.guideBackdrop.hidden = true;
  el.openGuideBtn.setAttribute('aria-expanded', 'false');
  // the focus goes back to what the guide was opened from (📖, or ⚙️ when it was opened from its "사용법 보기")
  (guideTrigger || el.openGuideBtn).focus();
}

/** Show a calm "sound is playing" highlight on a button while its audio plays. */
async function playMarked(btn, playFn) {
  btn.classList.add('is-playing');
  btn.setAttribute('aria-busy', 'true');
  try {
    return await playFn();
  } finally {
    btn.classList.remove('is-playing');
    btn.removeAttribute('aria-busy');
  }
}

function bindEvents() {
  // Top bar: 읽기 ↔ 소리 퀴즈, the fixed-sound chooser, the deck tools
  el.appModeBtn.addEventListener('click', toggleAppMode);

  el.anchorMenuBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    if (el.anchorPopover.hidden) openAnchorPopover();
    else closeAnchorPopover();
  });
  document.addEventListener('pointerdown', (e) => {
    if (el.anchorPopover.hidden) return;
    if (el.anchorPopover.contains(e.target) || el.anchorMenuBtn.contains(e.target)) return;
    closeAnchorPopover();
  });

  // Parent guide
  el.openGuideBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    openGuide();
  });
  el.closeGuideBtn.addEventListener('click', closeGuide);
  el.guideBackdrop.addEventListener('click', (e) => {
    if (e.target === el.guideBackdrop) closeGuide();
  });
  el.guideTabBar.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-guide-tab]');
    if (!tab) return;
    audioEngine.cancelAll();
    audioEngine.sfxTap();
    renderGuide(Number(tab.dataset.guideTab));
  });
  el.guideBody.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-guide-example]');
    if (!chip || chip.disabled) return;
    audioEngine.unlockSync();
    const [si, ei] = chip.dataset.guideExample.split(':').map(Number);
    const ex = PHONICS_GUIDE_TABS[guideTabIndex]?.sections[si]?.examples?.[ei];
    if (!ex || !audioEngine.hasVerifiedAudio(ex.audioKey)) return;
    const endChipSpeaking = markSpeaking(chip);
    try {
      await playSound(ex.audioKey);
    } finally {
      endChipSpeaking();
    }
  });

  // Fixed-sound drill: card order (segmented control in the sound list)
  el.orderSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-order]');
    if (!btn || btn.hidden || state.syllableCount !== 1) return; // one-card words only: never touch their deck from a train
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    state.masterOrder = btn.dataset.order;
    saveState(state);
    rebuildDeck();
  });

  // 섞어 읽기: its one option (in order / at random), switched with one tap in the top bar — at every
  // word length. A list (two/three cards) is dealt again in the new order; the endless one-card line
  // simply goes on dealing by the new rule from the card on screen.
  el.trainOrderSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-order]');
    if (!btn) return;
    const order = btn.dataset.order;
    const oneCard = state.syllableCount === 1;
    if (order === (oneCard ? state.mixOrder : state.trainOrder)) return;
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    if (oneCard) {
      state.mixOrder = order;
      saveState(state);
      renderTopBar();
      showToast(order === 'ordered' ? '다음 카드부터 소리 가족 순서로 나와요.' : '다음 카드부터 무작위로 나와요.');
      return;
    }
    state.trainOrder = order;
    saveState(state);
    rebuildTrainDeck();
  });

  // 읽기: which kind of reading is on screen — 소리 고정 / 섞어 읽기 / 몬스터 기차, one tap on the page
  el.readModeSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-page]');
    if (!btn || btn.dataset.page === state.readPage) return;
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    rememberPageLength(); // the page being left keeps its word length for when the child comes back
    state.readPage = btn.dataset.page;
    saveState(state);
    applyReadPage();
  });

  // Reading pages: how many cards a word has — one tap, on the page
  el.readLenSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-len]');
    if (!btn || btn.hidden) return;
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    state.readLength = Number(btn.dataset.len);
    rememberPageLength();
    saveState(state);
    applyReadPage();
  });

  // 소리 고정 → the sound list: which card stays fixed (the third only on three-card words)
  el.fixedPosSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pos]');
    if (!btn || btn.disabled) return;
    const next = Number(btn.dataset.pos) - 1;
    if (next === state.fixedIndex) return;
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    // on one-card words the fixed card's sound carries over: b+am (rime fixed) → b is fixed on b+am
    const prevCard = state.syllableCount === 1 ? currentCard() : null;
    if (prevCard) {
      if (next === 1 && getOrderedEnabledRimes().includes(prevCard.rimeId)) state.selectedRimeId = prevCard.rimeId;
      else if (next === 0 && getEnabledOnsets().includes(prevCard.onsetId)) state.selectedOnsetId = prevCard.onsetId;
    }
    state.fixedIndex = next;
    saveState(state);
    applyReadPage();
  });

  // 소리 퀴즈: how many cards the answer word has — a new question of that length right away
  el.quizLenSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-len]');
    if (!btn) return;
    const len = Number(btn.dataset.len);
    if (len === state.syllableCount) return;
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    state.quizLength = len;
    state.syllableCount = len;
    saveState(state);
    buildQuizQuestion({ autoPlay: true });
  });

  el.retryFilterToggleBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    session.retryPassActive = !session.retryPassActive;
    if (session.retryPassActive) {
      const curStatus = session.cardStatuses.get(currentCard()?.id);
      if (curStatus !== 'retry') {
        const retryIdx = findNextIndexInStatuses(new Set(['retry']), 1);
        if (retryIdx !== -1) {
          session.currentIndex = retryIdx;
          resetCardViewState();
        }
      }
    }
    renderSubmodeAndAnchors();
    renderProgressStrip();
    renderStage();
    saveState(state);
  });

  el.onsetCardBtn.addEventListener('click', () => handlePlayPiece('onset'));
  el.rimeCardBtn.addEventListener('click', () => handlePlayPiece('rime'));
  el.blendHearBtn.addEventListener('click', () => playMarked(el.blendHearBtn, () => handleBlendHear({ slow: false })));
  el.slowHearBtn.addEventListener('click', () => playMarked(el.slowHearBtn, () => handleBlendHear({ slow: true })));
  el.revealOnlyBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    toggleRevealCard();
  });

  el.prevCardBtn.addEventListener('click', () => stepCard(-1));
  el.toggleRetryBtn.addEventListener('click', handleToggleRetry);
  el.toggleDoneBtn.addEventListener('click', handleToggleDone);
  el.nextCardBtn.addEventListener('click', () => stepCard(1));

  // Mode A 2/3-Syllable Train Events
  el.trainRetryToggleBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    session.train.retryPassActive = !session.train.retryPassActive;
    if (session.train.retryPassActive) {
      const cur = currentTrainItem();
      if (cur && session.train.statuses.get(cur.id) !== 'retry') {
        const rIdx = findNextIndexInStatuses(
          new Set(['retry']),
          1,
          session.train.deck,
          session.train.currentIndex,
          session.train.statuses
        );
        if (rIdx !== -1) {
          session.train.currentIndex = rIdx;
          session.train.revealed = false;
        }
      }
    }
    renderTrainAll();
  });

  el.trainBlendBtn.addEventListener('click', () => playMarked(el.trainBlendBtn, () => handleTrainBlendHear({ slow: false })));
  el.trainSlowBtn.addEventListener('click', () => playMarked(el.trainSlowBtn, () => handleTrainBlendHear({ slow: true })));
  el.trainRevealBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    if (!session.train.revealed) audioEngine.sfxBlend();
    session.train.revealed = !session.train.revealed;
    renderTrainStage();
  });
  el.trainPrevBtn.addEventListener('click', () => stepTrain(-1));
  el.trainNextBtn.addEventListener('click', () => stepTrain(1));
  el.trainRetryBtn.addEventListener('click', handleTrainRetryToggle);
  el.trainDoneBtn.addEventListener('click', handleTrainDoneToggle);

  // Mode B Quiz Events — the question type is a segmented control in the top bar: one tap, new question
  el.quizFocusTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-quizfocus]');
    if (!tab || tab.dataset.quizfocus === state.quizFocus) return;
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    state.quizFocus = tab.dataset.quizfocus;
    saveState(state);
    buildQuizQuestion({ autoPlay: true });
  });

  el.quizListenBtn.addEventListener('click', () => playMarked(el.quizListenBtn, () => playQuizAudio({ slow: false })));
  el.quizSlowBtn.addEventListener('click', () => playMarked(el.quizSlowBtn, () => playQuizAudio({ slow: true })));
  // the solved puzzle: tap a tile to hear that part (the tiles are plain boxes that turn into buttons)
  for (const [tileEl, part] of [[el.quizOnsetBox, 'onset'], [el.quizRimeBox, 'rime']]) {
    tileEl.addEventListener('click', () => {
      if (session.quiz.isSolved) playSolvedQuizPart(part);
    });
    tileEl.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && session.quiz.isSolved) {
        e.preventDefault();
        playSolvedQuizPart(part);
      }
    });
  }
  el.quizClearSlotsBtn.addEventListener('click', handleClearAllSlots);
  el.quizNextBtn.addEventListener('click', () => {
    if (el.quizNextBtn.getAttribute('aria-disabled') === 'true') return; // the tall tile waits for the answer
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    buildQuizQuestion({ autoPlay: true });
  });

  // Celebration Modal
  el.celebrationTransferBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    startTransferAfterMastery();
  });
  el.celebrationNextBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    handleCelebrationNext();
  });
  el.celebrationReplayBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    closeCelebrationModal();
    if (state.appMode === 'read' && state.syllableCount === 1 && state.subMode === 'transfer' && session.transferFocused) {
      // "이 덱 한 번 더 연습": the same five check cards again, not a new line
      for (const id of session.cardStatuses.keys()) session.cardStatuses.set(id, 'pending');
      session.currentIndex = 0;
      session.retryPassActive = false;
      resetCardViewState();
      renderAll();
      saveState(state);
      return;
    }
    if (state.syllableCount === 1) rebuildDeck({ fresh: true });
    else rebuildTrainDeck({ fresh: true });
  });
  el.celebrationBackdrop.addEventListener('click', (e) => {
    if (e.target === el.celebrationBackdrop) closeCelebrationModal();
  });

  // Settings Drawer
  el.openSettingsBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    openDrawer();
  });
  el.closeSettingsBtn.addEventListener('click', closeDrawer);
  // ⚙️ → "사용법 보기": the drawer closes and the guide opens on its first tab (how to use the app)
  el.openUsageBtn.addEventListener('click', () => {
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    closeDrawer();
    openGuide(USAGE_TAB_INDEX, el.openSettingsBtn);
  });
  el.drawerBackdrop.addEventListener('click', (e) => {
    if (e.target === el.drawerBackdrop) closeDrawer();
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.preset;
      // (the "사용법 보기" button of the drawer only borrows this style — it is not a preset)
      if (!preset) return;
      if (preset === 'u1-4-ip') {
        state.enabledRimes = [...DEFAULT_ENABLED_RIMES];
        state.includeBook4Onsets = false;
      } else if (preset === 'b2-all') {
        state.enabledRimes = RIMES.filter((r) => r.book === 2).map((r) => r.id);
        state.includeBook4Onsets = false;
      } else if (preset === 'b2-3') {
        state.enabledRimes = RIMES.filter((r) => r.book <= 3).map((r) => r.id);
        state.includeBook4Onsets = false;
      } else if (preset === 'b2-4') {
        state.enabledRimes = RIMES.filter((r) => r.book <= 4).map((r) => r.id);
        state.includeBook4Onsets = true;
      } else if (preset === 'all') {
        state.enabledRimes = RIMES.map((r) => r.id);
        state.includeBook4Onsets = true;
      }
      if (!state.includeBook4Onsets && BOOK4_ONSETS.some((o) => o.id === state.selectedOnsetId)) {
        state.selectedOnsetId = 'b';
      }
      saveState(state);
      renderSettingsDrawer();
      refreshActiveViewAfterConfigChange();
      showToast('진도 프리셋을 적용했어요.');
    });
  });

  el.book4OnsetsToggle.addEventListener('change', () => {
    audioEngine.unlockSync();
    state.includeBook4Onsets = el.book4OnsetsToggle.checked;
    if (!state.includeBook4Onsets && BOOK4_ONSETS.some((o) => o.id === state.selectedOnsetId)) {
      state.selectedOnsetId = 'b';
    }
    saveState(state);
    renderSettingsDrawer();
    refreshActiveViewAfterConfigChange();
  });

  el.caseLowerBtn.addEventListener('click', () => {
    state.uppercase = false;
    saveState(state);
    renderAll();
  });
  el.caseUpperBtn.addEventListener('click', () => {
    state.uppercase = true;
    saveState(state);
    renderAll();
  });

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.wordFilter = btn.dataset.filter;
      saveState(state);
      renderSettingsDrawer();
      refreshActiveViewAfterConfigChange();
    });
  });

  el.deckFullBtn.addEventListener('click', () => {
    state.deckStrictness = 'full';
    saveState(state);
    renderSettingsDrawer();
    refreshActiveViewAfterConfigChange();
  });
  el.deckStrictBtn.addEventListener('click', () => {
    state.deckStrictness = 'strict';
    saveState(state);
    renderSettingsDrawer();
    refreshActiveViewAfterConfigChange();
  });

  el.sfxToggle.addEventListener('change', () => {
    audioEngine.unlockSync();
    state.sfxEnabled = el.sfxToggle.checked;
    audioEngine.sfxEnabled = state.sfxEnabled;
    saveState(state);
  });

  el.parentPreviewToggle.addEventListener('change', () => {
    audioEngine.unlockSync();
    state.parentPreviewEnabled = el.parentPreviewToggle.checked;
    saveState(state);
    renderAudioStatus();
  });

  el.parentTipToggle.addEventListener('change', () => {
    state.showParentTips = el.parentTipToggle.checked;
    saveState(state);
    if (state.appMode === 'read' && state.syllableCount === 1) {
      renderStage();
    } else if (state.appMode === 'read') {
      renderTrainStage();
    } else {
      renderQuizView();
    }
  });

  // parent tool: start the list on screen over from its first card (its 📌 / ⭐ marks are cleared)
  el.resetCurrentDeckBtn.addEventListener('click', () => {
    const isRead = state.appMode === 'read';
    const isFixedDrill = isRead && state.syllableCount === 1 && state.subMode !== 'transfer';
    const isTrain = isRead && state.syllableCount >= 2 && (state.trainMode === 'curated' || state.readPage === 'fixed'); // real-word trains and fixed trains (a monster train has no list to start over)
    if (!isFixedDrill && !isTrain) return;
    if (!window.confirm('지금 보는 목록의 📌·⭐ 표시를 지우고 첫 카드부터 다시 시작할까요?')) return;
    audioEngine.unlockSync();
    audioEngine.sfxTap();
    closeAnchorPopover();
    if (isFixedDrill) rebuildDeck({ fresh: true });
    else rebuildTrainDeck({ fresh: true });
    closeDrawer();
    showToast('지금 보는 목록을 처음부터 다시 시작해요.');
  });

  el.resetProgressBtn.addEventListener('click', () => {
    if (!window.confirm('모은 별 개수, 퀴즈 점수, 정복 배지, 카드 표시를 모두 초기화할까요?')) return;
    state.totalStars = 0;
    state.transferClearedCount = 0;
    state.masteredRimes = [];
    state.masteredOnsets = [];
    state.masteredMultiIds = [];
    state.quizCorrectCount = 0;
    state.quizStreak = 0;
    state.bestQuizStreak = 0;
    state.resume = {};
    // clear the marks of BOTH decks still in memory so the next save cannot bring them back
    for (const id of session.cardStatuses.keys()) session.cardStatuses.set(id, 'pending');
    for (const id of session.train.statuses.keys()) session.train.statuses.set(id, 'pending');
    session.retryPassActive = false;
    session.train.retryPassActive = false;
    renderHeaderStats();
    // every list starts over. The one on screen is dealt again; the others go back to their first card
    // in memory as well — otherwise the save that follows writes their old positions straight back.
    if (state.appMode === 'read' && state.syllableCount === 1) {
      session.train.currentIndex = 0;
      session.train.history = [];
      rebuildDeck({ fresh: true });
    } else if (state.appMode === 'read') {
      session.currentIndex = 0;
      rebuildTrainDeck({ fresh: true });
    } else {
      session.currentIndex = 0;
      session.train.currentIndex = 0;
      session.train.history = [];
      saveState(state);
      renderQuizView(); // the score at the top of the quiz page starts from zero as well
    }
    showToast('기록을 초기화했어요.');
  });

  /** The top-most open dialog layer, if any. */
  function topOpenOverlay() {
    if (!el.drawerBackdrop.hidden) return el.drawerBackdrop;
    if (!el.guideBackdrop.hidden) return el.guideBackdrop;
    if (!el.celebrationBackdrop.hidden) return el.celebrationBackdrop;
    return null;
  }

  /** Keep keyboard focus inside a dialog while it is open. */
  function trapTab(container, e) {
    const nodes = [...container.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((node) => node.getClientRects().length > 0);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    const outside = !container.contains(active);
    if (e.shiftKey && (active === first || outside)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || outside)) {
      e.preventDefault();
      first.focus();
    }
  }

  document.addEventListener('keydown', (e) => {
    const overlay = topOpenOverlay();
    if (overlay && e.key === 'Tab') {
      trapTab(overlay, e);
      return;
    }
    if (e.key === 'Escape') {
      if (!el.drawerBackdrop.hidden) closeDrawer();
      else if (!el.guideBackdrop.hidden) closeGuide();
      else if (!el.celebrationBackdrop.hidden) closeCelebrationModal();
      else if (!el.anchorPopover.hidden) closeAnchorPopover();
      return;
    }
    if (
      !el.drawerBackdrop.hidden ||
      !el.celebrationBackdrop.hidden ||
      !el.guideBackdrop.hidden ||
      !el.anchorPopover.hidden
    ) {
      return;
    }
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

    if (state.appMode === 'read' && state.syllableCount === 1) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepCard(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepCard(1);
      } else if (e.key === 'Enter' && document.activeElement === document.body) {
        e.preventDefault();
        handleToggleDone();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleToggleRetry();
      } else if (e.key === ' ' && document.activeElement === document.body) {
        e.preventDefault();
        if (!el.blendHearBtn.disabled && !session.revealed) {
          handleBlendHear({ slow: false });
        } else {
          audioEngine.unlockSync();
          toggleRevealCard();
        }
      }
    } else if (state.appMode === 'read' && state.syllableCount >= 2 && state.trainMode === 'curated') {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepTrain(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepTrain(1);
      }
    }
  });
}

async function init() {
  bindEvents();
  // "다시 시도" in the settings when the list of sounds did not arrive: load it, then build the deck or
  // quiz again so that it is made from the words that now have sound
  el.drawerAudioInfo.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-audio-retry]')) return;
    const btn = el.drawerAudioInfo.querySelector('[data-audio-retry]');
    if (btn) btn.disabled = true;
    await audioEngine.loadManifest();
    renderAll();
    if (audioEngine.getStatus().manifestError) return;
    if (state.appMode === 'quiz') {
      buildQuizQuestion({ autoPlay: false });
    } else if (state.syllableCount === 1) {
      rebuildDeck();
    } else {
      rebuildTrainDeck();
    }
  });
  // the word's letter size is measured against real font metrics: re-measure when the web font is
  // ready (the fallback font is wider) and whenever the window changes
  window.addEventListener('resize', () => {
    placeQuizChrome(); // older Safari has no media-query "change" event: keep the quiz's buttons in place too
    syncQuizNextLock(); // … and the quiz's "next" lock, which depends on the screen's shape
    refitVisibleWord();
    fitAnchorPopover();
  });
  window.addEventListener('orientationchange', () => setTimeout(() => {
    placeQuizChrome();
    syncQuizNextLock();
    refitVisibleWord();
    fitAnchorPopover();
  }, 120));
  shortLandscapeQuery.addEventListener?.('change', () => {
    placeQuizChrome();
    syncQuizNextLock();
    refitVisibleWord();
  });
  placeQuizChrome();
  if (document.fonts) {
    document.fonts.addEventListener?.('loadingdone', refitVisibleWord);
    Promise.allSettled([
      document.fonts.load('700 20px AndikaLocal'),
      document.fonts.load('400 20px AndikaLocal')
    ]).then(refitVisibleWord);
  }
  // The page is drawn at once: on a slow line the list of sounds can take seconds, and a blank page until
  // then looks like a dead app. The deck or quiz is built as soon as the list is there — or after a short
  // wait at the latest, without sound — and built again when the list arrives after that.
  const manifestReady = audioEngine.loadManifest();
  renderAll();
  // a one-card word needs no sound: it is on screen at once, whatever the line does with the list of sounds
  if (!audioEngine.manifestLoaded && state.appMode === 'read' && state.syllableCount === 1) buildActivityIfEmpty();
  await Promise.race([manifestReady, new Promise((resolve) => setTimeout(resolve, 1200))]);
  renderAll();
  buildActivityIfEmpty();
  manifestReady.then(() => {
    if (!builtWithSoundList) {
      builtWithSoundList = true;
      // Only what could not be made without the sounds is made now (a train, a quiz with no question yet).
      // A deck or a quiz question that is already on screen is left as it is: making it again would close an
      // opened meaning, deal a shuffled deck anew or drop the marks of a 5-card check.
      buildActivityIfEmpty();
    }
    if (!audioEngine.manifestError) renderAll(); // the sound buttons and the settings' sound line
  });
}

/** The deck or the quiz question of the page that is on screen (built from the sounds that are known now). */
let builtWithSoundList = false;
function activityIsOnScreen() {
  if (state.appMode === 'quiz') return Boolean(session.quiz.s1Question || session.quiz.multiQuestion);
  if (state.syllableCount === 1) return session.deck.length > 0;
  return session.train.deck.length > 0;
}
/** Builds what the page shows when nothing is on screen yet (never over a deck a tap or a setting made). */
function buildActivityIfEmpty() {
  if (activityIsOnScreen()) return false;
  buildActivityOnScreen();
  return true;
}
function buildActivityOnScreen() {
  builtWithSoundList = audioEngine.manifestLoaded;
  if (state.appMode === 'quiz') {
    buildQuizQuestion({ autoPlay: false });
  } else if (state.syllableCount === 1) {
    rebuildDeck();
  } else {
    rebuildTrainDeck();
  }
}

init();
