import {
  ONSETS,
  RIMES,
  ONSET_BY_ID,
  RIME_BY_ID,
  APPROVED_CARDS,
  APPROVED_CARD_BY_KEY,
  CARD_CLASSIFICATIONS
} from './approved-decks.js';
import {
  CURATED_2SYL_WORDS,
  CURATED_3SYL_WORDS,
  CURATED_MULTI_WORDS
} from './multisyllable-decks.js';

/**
 * Filters cards strictly through approved Mode A membership, optional deckStrictness, and wordFilter.
 * @param {Array} cards
 * @param {'all'|'real'|'nonsense'} wordFilter
 * @param {'full'|'strict'} deckStrictness
 */
function applyWordFilter(cards, wordFilter = 'all', deckStrictness = 'full') {
  return cards.filter((card) => {
    if (!card.allowedModes.modeA) return false;
    if (deckStrictness === 'strict' && !card.allowedModes.strictModeA) return false;
    if (wordFilter === 'real') return card.status === 'regular-real';
    if (wordFilter === 'nonsense') return card.status === 'reviewed-nonword';
    return true;
  });
}

/**
 * Returns the approved Mode A deck for a fixed rime (Rime Master: -am + b, c, d...).
 * Exact denominator equals the returned array length.
 */
export function getModeADeckForRime(rimeId, enabledOnsetIds = ONSETS.map((o) => o.id), options = {}) {
  const { wordFilter = 'all', deckStrictness = 'full' } = options;
  const onsetOrder = new Map(enabledOnsetIds.map((id, idx) => [id, idx]));
  const matching = APPROVED_CARDS.filter(
    (card) => card.rimeId === rimeId && onsetOrder.has(card.onsetId)
  );
  const filtered = applyWordFilter(matching, wordFilter, deckStrictness);
  filtered.sort((a, b) => onsetOrder.get(a.onsetId) - onsetOrder.get(b.onsetId));
  return filtered;
}

/**
 * Returns the approved Mode A deck for a fixed onset (Onset Master: b + -am, -ap, -an...).
 * Automatically excludes soft-c conflicts (c + e/i) or blocked/exception cards.
 */
export function getModeADeckForOnset(onsetId, enabledRimeIds = RIMES.map((r) => r.id), options = {}) {
  const { wordFilter = 'all', deckStrictness = 'full' } = options;
  const rimeOrder = new Map(enabledRimeIds.map((id, idx) => [id, idx]));
  const matching = APPROVED_CARDS.filter(
    (card) => card.onsetId === onsetId && rimeOrder.has(card.rimeId)
  );
  const filtered = applyWordFilter(matching, wordFilter, deckStrictness);
  filtered.sort((a, b) => rimeOrder.get(a.rimeId) - rimeOrder.get(b.rimeId));
  return filtered;
}

/**
 * Returns every card the mixed line ("섞어 읽기") can deal with these units — in READING order, for its
 * "차례대로": sound by sound in the order the units are listed (one sound family after another), and
 * inside a family letter by letter. The endless line walks through this list and starts over at its end.
 */
export function getTransferLine(enabledOnsetIds, enabledRimeIds, options = {}) {
  const { wordFilter = 'all', deckStrictness = 'full' } = options;
  const onsetOrder = new Map(enabledOnsetIds.map((id, idx) => [id, idx]));
  const rimeOrder = new Map(enabledRimeIds.map((id, idx) => [id, idx]));
  const matching = APPROVED_CARDS.filter(
    (card) => onsetOrder.has(card.onsetId) && rimeOrder.has(card.rimeId)
  );
  const filtered = applyWordFilter(matching, wordFilter, deckStrictness);
  filtered.sort(
    (a, b) => rimeOrder.get(a.rimeId) - rimeOrder.get(b.rimeId) || onsetOrder.get(a.onsetId) - onsetOrder.get(b.onsetId)
  );
  return filtered;
}

/**
 * Deterministic or Math.random shuffle helper.
 */
export function shuffleArray(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Builds a mixed transfer deck across enabled rimes and onsets,
 * preferring variety (avoiding consecutive identical rimes or onsets where possible).
 */
export function getTransferDeck(enabledOnsetIds, enabledRimeIds, options = {}) {
  const {
    wordFilter = 'all',
    deckStrictness = 'full',
    count = 5,
    rng = Math.random,
    focusRimeId = null,
    focusOnsetId = null,
    focusCount = 3,
    excludeIds = null,
    avoidCard = null
  } = options;

  const onsetSet = new Set(enabledOnsetIds);
  const rimeSet = new Set(enabledRimeIds);
  const excluded = excludeIds ? new Set(excludeIds) : null;
  const pool = applyWordFilter(
    APPROVED_CARDS.filter(
      (c) =>
        onsetSet.has(c.onsetId) &&
        rimeSet.has(c.rimeId) &&
        !(excluded && excluded.has(c.id))
    ),
    wordFilter,
    deckStrictness
  );

  if (pool.length === 0) return [];

  // A check built around one sound (focusRimeId / focusOnsetId) is mostly about that sound: its first
  // focusCount cards come from that family, each with another onset (or rime) than the one before; the rest
  // come from other sounds, so that the check also shows the sound is not the only one. (Until 2026-11-30
  // only the first card was from the family and the other four were random.)
  const isFocusCard = (c) => (focusRimeId && c.rimeId === focusRimeId) || (focusOnsetId && c.onsetId === focusOnsetId);
  const hasFocus = Boolean(focusRimeId || focusOnsetId);

  const shuffled = shuffleArray(pool, rng);
  const selected = [];
  const remaining = [...shuffled];

  while (selected.length < Math.min(count, pool.length) && remaining.length > 0) {
    const prev = selected[selected.length - 1];
    const wantFocus = hasFocus && selected.length < Math.min(focusCount, count);
    let candidates = remaining;
    if (hasFocus) {
      candidates = remaining.filter((c) => Boolean(isFocusCard(c)) === wantFocus);
      if (candidates.length === 0) candidates = remaining; // the family (or the rest) is used up: any card
    }
    let pickIdx = -1;

    if (prev) {
      pickIdx = candidates.findIndex(
        (c) => c.rimeId !== prev.rimeId && c.onsetId !== prev.onsetId
      );
      if (pickIdx === -1) {
        pickIdx = candidates.findIndex((c) => c.rimeId !== prev.rimeId || c.onsetId !== prev.onsetId);
      }
    }

    // first card of an endless line: differ from the card the child just read (both parts if possible)
    if (pickIdx === -1 && avoidCard) {
      pickIdx = candidates.findIndex(
        (c) => c.rimeId !== avoidCard.rimeId && c.onsetId !== avoidCard.onsetId
      );
      if (pickIdx === -1) {
        pickIdx = candidates.findIndex((c) => c.rimeId !== avoidCard.rimeId || c.onsetId !== avoidCard.onsetId);
      }
    }

    if (pickIdx === -1) pickIdx = 0;
    const pick = candidates[pickIdx];
    remaining.splice(remaining.indexOf(pick), 1);
    selected.push(pick);
  }

  return selected;
}

/**
 * Display-only text formatter. Never modifies underlying IDs, keys, or audio lookup.
 */
export function formatSegmentDisplay(text, { uppercase = false } = {}) {
  const raw = String(text || '');
  return uppercase ? raw.toUpperCase() : raw.toLowerCase();
}

export function formatCardWordDisplay(card, uppercase = false) {
  if (uppercase) return card.spelling.toUpperCase();
  if (card.properName) {
    return card.spelling.charAt(0).toUpperCase() + card.spelling.slice(1).toLowerCase();
  }
  return card.spelling.toLowerCase();
}

/**
 * Validates and builds a Mode B listening quiz question with canonical unique-answer guarantees:
 * 1. Resolves BOTH target AND candidate completions strictly through `cardRegistry` (default APPROVED_CARD_BY_KEY).
 * 2. Requires `allowedModes?.modeB === true` AND non-empty `targetPhonemeKey` on target and every distractor completion.
 * 3. Requires verified audio in `verifiedAudioKeys`.
 * 4. Removes every distractor whose completed pronunciation collides with the target's sound
 *    (e.g., c vs k before a/o/u, meet vs meat, wine vs whine, w vs wh, Jen vs gen).
 * 5. Shrinks to 2-3 options when <4 distinct contrasts exist; returns null if 0 valid contrasts exist.
 */
export function validateAndBuildModeBQuestion({
  targetCard,
  askPart = 'onset',
  candidatePool = [],
  verifiedAudioKeys = new Set(),
  maxChoices = 4,
  rng = Math.random,
  cardRegistry = APPROVED_CARD_BY_KEY
}) {
  if (!targetCard || !targetCard.onsetId || !targetCard.rimeId) return null;

  const targetKey = `${targetCard.onsetId}+${targetCard.rimeId}`;
  const resolvedTarget = cardRegistry?.[targetKey];
  if (
    !resolvedTarget ||
    resolvedTarget.allowedModes?.modeB !== true ||
    !resolvedTarget.targetPhonemeKey
  ) {
    return null;
  }

  const audioKey = resolvedTarget.audioAssets?.blend || `word:${resolvedTarget.spelling}`;
  if (!verifiedAudioKeys.has(audioKey)) {
    return null;
  }

  const targetSound = resolvedTarget.targetPhonemeKey;
  const targetAnswerId = askPart === 'onset' ? resolvedTarget.onsetId : resolvedTarget.rimeId;

  const seenOptionIds = new Set([targetAnswerId]);
  const seenSounds = new Set([targetSound]);
  const validDistractors = [];

  for (const item of shuffleArray(candidatePool, rng)) {
    if (!item || !item.onsetId || !item.rimeId) continue;
    const optionId = askPart === 'onset' ? item.onsetId : item.rimeId;
    if (seenOptionIds.has(optionId)) continue;

    const combinedKey = askPart === 'onset'
      ? `${optionId}+${resolvedTarget.rimeId}`
      : `${resolvedTarget.onsetId}+${optionId}`;

    const completedCard = cardRegistry?.[combinedKey];
    if (
      !completedCard ||
      completedCard.allowedModes?.modeB !== true ||
      !completedCard.targetPhonemeKey
    ) {
      continue;
    }

    const completedSound = completedCard.targetPhonemeKey;
    if (seenSounds.has(completedSound)) {
      continue;
    }

    seenOptionIds.add(optionId);
    seenSounds.add(completedSound);
    validDistractors.push({
      optionId,
      text: askPart === 'onset'
        ? (ONSET_BY_ID[optionId]?.text || optionId)
        : (RIME_BY_ID[optionId]?.text || optionId),
      completedSound,
      isCorrect: false
    });

    if (validDistractors.length >= maxChoices - 1) break;
  }

  if (validDistractors.length === 0) {
    return null;
  }

  const targetText = askPart === 'onset'
    ? (ONSET_BY_ID[targetAnswerId]?.text || targetAnswerId)
    : (RIME_BY_ID[targetAnswerId]?.text || targetAnswerId);

  const choices = shuffleArray([
    {
      optionId: targetAnswerId,
      text: targetText,
      completedSound: targetSound,
      isCorrect: true
    },
    ...validDistractors
  ], rng);

  return {
    targetCard: resolvedTarget,
    askPart,
    audioKey,
    correctOptionId: targetAnswerId,
    choices
  };
}

const SEVERE_SUBSTRING_BLOCKLIST = new Set([
  'bitch', 'butplug', 'buttplug', 'chink', 'cock', 'crap', 'cunt', 'dammit',
  'damn', 'dick', 'fag', 'fuck', 'kike', 'kkk', 'nigga', 'nigger', 'piss',
  'porn', 'shag', 'shat', 'shit', 'slut', 'spic', 'twat', 'whore', 'wtf',
  // stitched trains and quiz tiles that were found to reach these (2026-11-30 red-team, Carbon review)
  'anal', 'bugger', 'hitman', 'peepshow', 'bunghole', 'cornhole', 'boytoy', 'toyboy', 'nipple'
]);

// Syllable tiles that are a word a children's app does not hand out on its own: zebra's own tile is shown as
// part of zebra, but it is never offered as a quiz distractor (checkTrainSafety is not involved — it would
// refuse zebra itself)
const STANDALONE_TILE_BLOCKLIST = new Set(['bra']);

const DEFAULT_PART_BLOCKLIST = new Set([
  ...SEVERE_SUBSTRING_BLOCKLIST,
  'ass', 'arse', 'cum', 'hoe', 'jiz', 'pee', 'pis', 'poo', 'sex', 'suck',
  ...Object.entries(CARD_CLASSIFICATIONS)
    .filter(([, v]) => v.status === 'blocked')
    .map(([k]) => k.replace('+', ''))
]);

// Compound-specific allowlist: syllables like 'ket' and 'nip' are blocked everywhere ELSE
// (including standalone tiles), and permitted ONLY inside these verified curated words.
const APPROVED_CURATED_SEQUENCES = new Set([
  'bas-ket',
  'bas-ket-ball',
  'cat-nip'
]);

/**
 * Checks multisyllabic train parts both individually and across joined/collapsed boundaries
 * so dynamic syllable stitching cannot emit blocked/profane words (`dammit`, `butplug`, etc.)
 * and standalone restricted syllables (`nip`, `gin`, `gun`, `ket`) never appear outside
 * explicitly approved whole compounds.
 */
export function checkTrainSafety(parts, extraBlocked = null) {
  if (!Array.isArray(parts) || parts.length === 0) return false;
  const partBlocked = new Set(DEFAULT_PART_BLOCKLIST);
  const substringBlocked = new Set(SEVERE_SUBSTRING_BLOCKLIST);
  const extraPartBlocked = new Set();

  if (extraBlocked) {
    for (const item of extraBlocked) {
      if (item) {
        const clean = String(item).toLowerCase();
        partBlocked.add(clean);
        extraPartBlocked.add(clean);
        if (clean.length >= 4) substringBlocked.add(clean);
      }
    }
  }

  const normalized = parts.map((p) => String(p || '').toLowerCase());
  if (normalized.some((p) => !p)) return false;

  const sequenceKey = normalized.join('-');
  const joined = normalized.join('');

  if (extraPartBlocked.size > 0) {
    for (const part of normalized) {
      if (extraPartBlocked.has(part)) return false;
    }
    if (extraPartBlocked.has(joined)) return false;
  }

  if (normalized.length >= 2 && APPROVED_CURATED_SEQUENCES.has(sequenceKey)) {
    return true;
  }

  for (const part of normalized) {
    if (partBlocked.has(part)) return false;
  }

  if (partBlocked.has(joined)) return false;

  for (let i = 0; i < normalized.length - 1; i++) {
    const pair = normalized[i] + normalized[i + 1];
    if (partBlocked.has(pair)) return false;
    const seamLeft = normalized[i].slice(-1) + normalized[i + 1].slice(0, 2);
    const seamRight = normalized[i].slice(-2) + normalized[i + 1].slice(0, 1);
    if (partBlocked.has(seamLeft) || partBlocked.has(seamRight)) return false;
  }

  for (const bad of substringBlocked) {
    if (joined.includes(bad)) {
      return false;
    }
  }
  return true;
}

// Every real English word that two or three one-syllable cards of this app spell when stitched into a train
// (kidnap, hangman, hitman …): a "monster" must never turn out to be a real word. A word counts when either
// dictionary has it (CMUdict ∪ words_alpha): the first list held only the words both have, and 2,270 slipped
// through that way, some of them not for children. Generated from the card pool (cards of up to 4 letters, the
// ones the builder stitches) by _tools/audit_crosscheck/stitched_real_words.mjs — regenerate it whenever
// cards are added.
const STITCHED_REAL_WORDS = Object.freeze([
  "bakeman", "bakemeat", "bakepan", "bakeshop", "bamban", "bambute", "bammed", "banded", "bandit", "bandog", "bangled", "bangup",
  "bankbook", "banked", "banken", "banking", "bankman", "bankmen", "banknote", "bankrupted", "bankside", "bannan", "bannat", "banned",
  "bannet", "bannut", "bantam", "bantin", "banyan", "barbar", "barbed", "barbet", "barbin", "barbing", "barbone", "barboy",
  "barbut", "barbute", "barcan", "barclay", "barcone", "barded", "barden", "bardin", "barfed", "barham", "barhop", "barhopped",
  "barkan", "barkantine", "barked", "barkeep", "barken", "barkentine", "barkin", "barking", "barloon", "barlow", "barman", "barmen",
  "barnet", "barnum", "barrat", "barred", "barren", "barrentine", "barret", "barring", "barrow", "barrowcoat", "barrowman", "barstow",
  "barten", "bartended", "bartone", "bartow", "bartram", "barway", "barwin", "barwing", "batboy", "bathed", "batlan", "batlet",
  "batlike", "batman", "batmen", "batted", "batten", "battin", "batwing", "batzen", "baybank", "baylen", "baylet", "baylike",
  "bayman", "baymen", "bayside", "beatrix", "bedbug", "bedcap", "bedded", "bedlam", "bedlike", "bedman", "bedmate", "bedpan",
  "bedrid", "bedridden", "bedrip", "bedrop", "bedrug", "bedside", "bedsit", "bedsite", "bedsole", "bedtime", "bedway", "beetled",
  "beetlike", "beetrave", "benben", "benbow", "benday", "bended", "bendig", "benham", "benlate", "benlox", "bennet", "bensen",
  "bensing", "benten", "benway", "benzing", "benzole", "benzoylate", "bethinking", "bethorn", "bethumped", "betrap", "betray", "betrothed",
  "betted", "betten", "bettin", "bettine", "betwit", "bibbed", "bibbing", "biblike", "bidden", "bidget", "bigham", "bighorn",
  "biglin", "biglot", "biglow", "bigram", "bigtime", "bigwig", "bikeway", "bingham", "bingman", "binman", "binmen", "binned",
  "biplane", "birddog", "birdlet", "birdlike", "birdlime", "birdman", "birdmen", "birdshot", "birdsong", "birdwitted", "bitewing", "bitmap",
  "bitmapped", "bitnet", "bitted", "bitten", "blinded", "blinked", "blinken", "blinking", "blipped", "blotted", "blowhole", "blowline",
  "blowpit", "blowsed", "blowtube", "blowzed", "blowzing", "boathook", "boatlike", "boatlip", "boatman", "boatmanship", "boatmen", "boatshop",
  "boatside", "bogdan", "bogden", "boggan", "boghole", "bogled", "boglet", "bogman", "bogtrot", "bogway", "bolelike", "bonedog",
  "bonelet", "bonelike", "boneset", "bookkeep", "booklet", "booklike", "bookman", "bookmate", "bookmen", "booknote", "bookshop", "bookstop",
  "bopped", "bornman", "botham", "botkin", "botten", "bottine", "bottone", "bowboy", "bowcan", "bowden", "bowfin", "bowled",
  "bowlen", "bowlike", "bowlin", "bowline", "bowman", "bowmen", "bowpin", "bowpot", "bowring", "bowsed", "bowshot", "bowsing",
  "boxcar", "boxlike", "boxman", "boxtop", "boycotted", "boyden", "boykin", "boylan", "boylen", "boylike", "boysen", "boyship",
  "boytoy", "branded", "branden", "branham", "brannam", "brannan", "branned", "brannen", "brannum", "bratten", "brattin", "budded",
  "budden", "buddin", "budget", "budlet", "budlike", "budlong", "budrow", "budtime", "budvar", "budzat", "bugbite", "buggane",
  "bugled", "buglet", "bunghole", "bungled", "bunked", "bunking", "bunkmate", "bunsen", "bunted", "bunten", "buntin", "buntine",
  "bunyan", "bunyip", "burnbeat", "burnham", "burnsed", "burnside", "butled", "butman", "butted", "buttram", "butzen", "cakebox",
  "camburn", "camden", "camelid", "cameline", "camelot", "camerate", "camlet", "camletted", "cammed", "campane", "camped", "campen",
  "campine", "campit", "campout", "cancan", "candid", "canelike", "canepin", "cangan", "canham", "canman", "cannan", "cannat",
  "canned", "cannet", "cannot", "canroy", "canstar", "cantar", "canted", "cantin", "cantone", "cantoon", "cantrap", "cantrip",
  "cantut", "canzone", "capelan", "capelet", "capelin", "capeline", "capered", "capering", "capkin", "caplan", "caplet", "caplin",
  "capman", "capped", "caprate", "caprid", "caprin", "capsid", "captan", "carbin", "carbone", "carboy", "carcake", "carcan",
  "carcaneted", "carded", "carden", "cardin", "carhop", "carked", "carking", "carlan", "carlen", "carlet", "carlin", "carline",
  "carlot", "carlow", "carman", "carmen", "carmike", "carmine", "carmot", "carnet", "carnine", "carnose", "carped", "carpet",
  "carpid", "carrat", "carrig", "carrot", "carrottop", "carrow", "carshop", "carted", "cartogram", "cartoon", "cartop", "carved",
  "carven", "carvin", "carvone", "catbird", "catboat", "catgut", "cathay", "cathin", "cathole", "cathop", "cathud", "catkin",
  "catlap", "catlike", "catlin", "catline", "catnap", "catnapped", "catrambone", "catsup", "cattan", "catted", "catvine", "cavelet",
  "cavelike", "caveman", "cavemen", "chapbook", "chaplan", "chaplet", "chaplin", "chapman", "chapmanship", "chapmen", "chapped", "chappin",
  "charked", "charking", "charlet", "charline", "charlot", "charmain", "charmed", "charpit", "charquid", "charred", "charren", "charring",
  "charted", "charvat", "charvet", "chatham", "chatman", "chatted", "chattin", "chatwin", "chinbone", "chinked", "chinking", "chinnam",
  "chinned", "chinsed", "chinsing", "chipchap", "chipchop", "chiplet", "chipman", "chipped", "chopboat", "choplin", "chopped", "choppin",
  "chughole", "chummed", "chumped", "chumship", "clambake", "clamflat", "clamlike", "clammed", "clamped", "clapcake", "clapham", "clapman",
  "clapnet", "clapped", "claptrap", "claybank", "clayborn", "clayburn", "claylike", "clayman", "claypan", "clipped", "cloglike", "clothed",
  "clotted", "clubbed", "clubbing", "clubfeet", "clubman", "clubmate", "clubmen", "clubridden", "coattended", "cogboat", "cogburn", "cogman",
  "cogmen", "cogway", "coillen", "conelet", "conelike", "conenose", "cookbook", "cookman", "cookshop", "copelan", "copelate", "copelin",
  "copeman", "copemate", "copenetrate", "coperose", "coplan", "coplen", "coplin", "coplot", "coplotted", "copped", "coppet", "coppin",
  "coprose", "copsing", "copsole", "coptine", "cornbin", "cornbird", "cornbole", "corncake", "corncrib", "cornfed", "cornhole", "cornman",
  "cornrow", "cotham", "cotman", "cotret", "cotset", "cottam", "cottar", "cotted", "cotten", "cottid", "cottone", "cotwin",
  "cotwinned", "coydog", "crambid", "crammed", "cramped", "crampet", "crampit", "cribbed", "cribbing", "cribrate", "cribrose", "cropman",
  "cropped", "cropshin", "crowbar", "crowded", "crowden", "crowfeet", "crowhop", "crowned", "crownet", "cubbing", "cubelet", "cudden",
  "cupcake", "cuplike", "cupman", "cupmate", "cupped", "cuppen", "cuppin", "cuprate", "cupride", "cuprose", "cutbank", "cutchin",
  "cutlet", "cutline", "cutlip", "cutset", "cutted", "damlike", "dammam", "damman", "dammed", "dammen", "dammit", "damned",
  "damnit", "damnum", "damped", "dampen", "damrow", "damsite", "dandiprat", "danjub", "dannen", "dantin", "danzig", "dapped",
  "datebook", "dateline", "datsun", "daybed", "daybook", "dayboy", "dayglow", "daylit", "daylong", "dayman", "daymen", "daynet",
  "daypeep", "dayside", "daystar", "daytide", "daytime", "daytop", "dedham", "dedman", "denbow", "denden", "denham", "denman",
  "denned", "dennen", "dennet", "dennin", "densen", "denshin", "denslow", "dented", "dentin", "dentine", "detjen", "detrain",
  "detray", "dibbed", "dibbing", "dibhole", "diglot", "digman", "digmeat", "dignan", "digram", "dimeran", "dimeride", "dinked",
  "dinking", "dinman", "dinned", "dinted", "dipcoat", "dipped", "diptote", "ditlow", "ditted", "dittogram", "dogbite", "dogblow",
  "dogboat", "dogget", "doghole", "doglike", "dogman", "dogmeat", "dogmen", "dognap", "dognapped", "dogrib", "dogship", "dogsled",
  "dogtrot", "dogtrotted", "dogvane", "dopped", "dotchin", "dotkin", "dotlet", "dotlike", "dotted", "dripped", "dropbox", "dropkin",
  "droplet", "droplike", "dropline", "dropman", "dropped", "dropshot", "drumbeat", "drumlike", "drumlin", "drumline", "drummed", "dubbed",
  "dubbin", "dubbing", "dublin", "dubray", "dubrow", "dudman", "dugdug", "duggan", "dugway", "dunbar", "dunbird", "duncan",
  "dunedin", "dunegan", "dunelike", "dungan", "dunham", "dunked", "dunkin", "dunking", "dunlap", "dunlin", "dunlop", "dunman",
  "dunnam", "dunned", "dunted", "duplet", "dupped", "dutrow", "fangled", "fanglet", "fanglike", "fangman", "fangot", "fanjet",
  "fanlike", "fanman", "fanned", "fannin", "farben", "farded", "farfen", "farfet", "farhat", "farlow", "farman", "farmed",
  "farnam", "farnan", "farnum", "farran", "farren", "farrow", "farsang", "farset", "farted", "fatbird", "fatcake", "fatelike",
  "fathogram", "fatlike", "fatted", "fatten", "feddan", "fenbank", "fended", "fenman", "fenmen", "fenway", "fetlow", "fetrow",
  "fetted", "fettig", "fibbed", "fibbing", "fibred", "fibrin", "fibrose", "fidded", "fidget", "figbird", "figboy", "figgum",
  "figlike", "finbar", "finbone", "finchum", "finegan", "fineman", "fineran", "finespun", "finetop", "finewed", "fingan", "fingram",
  "finjan", "finked", "finken", "finking", "finlet", "finlike", "finnan", "finned", "finspot", "fitted", "fitten", "flandan",
  "flanked", "flanken", "flanking", "flanned", "flatbed", "flatboat", "flatcap", "flatcar", "flatfeet", "flathat", "flatlet", "flatlong",
  "flatman", "flatmate", "flatmen", "flatnose", "flatted", "flatten", "flattop", "flatway", "flipflop", "flipped", "flippen", "flippin",
  "flopped", "flopwing", "flowcharted", "fogbank", "fogbow", "fogdog", "foghorn", "fogman", "fogmen", "fogram", "fopped", "fopship",
  "foxchop", "foxfeet", "foxhole", "foxlike", "foxman", "foxship", "foxtrot", "fredkin", "fredman", "fretted", "fretten", "frogbit",
  "froglet", "froglike", "frogman", "frogmen", "frognose", "fubbed", "fubbing", "fundatrix", "funded", "fungate", "funked", "funking",
  "funned", "funtime", "gambang", "gambet", "gambit", "gamblin", "gambone", "gameboy", "gamelan", "gamelike", "gamelin", "gameplay",
  "gameshow", "gammed", "gangan", "gannet", "gansen", "gapped", "gatekeep", "gatelike", "gateman", "gatemen", "gateway", "gatewayman",
  "gatewaymen", "gaveled", "gavelet", "getman", "girdled", "glopnen", "gloppen", "glowbird", "goatlike", "goggan", "goglet", "gonglike",
  "gongman", "gotham", "gotten", "grandam", "grandin", "grannam", "grannan", "granted", "granzow", "graycoat", "gridded", "grinded",
  "grinned", "gripman", "gripmen", "gripped", "grippit", "gritted", "gritten", "growled", "grownup", "gubbin", "gudget", "gudrun",
  "guglet", "gumboil", "gumdrop", "gumlike", "gummed", "gutlike", "gutman", "guttar", "gutted", "guttide", "hamblin", "hambone",
  "hamdan", "hamdun", "hamfat", "hamhung", "hamlet", "hamlin", "hamline", "hammam", "hamman", "hammed", "hammen", "hangbird",
  "hangdog", "hangman", "hangmanship", "hangmen", "hangsang", "happed", "happen", "hapten", "hatbox", "hathorn", "hatlike", "hatpin",
  "hatred", "hattan", "hatted", "hatten", "haybird", "haybote", "haybox", "haycap", "hayden", "hayman", "haymow", "hayrake",
  "hayride", "hayslip", "haytime", "heatdrop", "heathen", "heathenship", "heatlike", "hedden", "hedman", "hedwig", "henbit", "henken",
  "henkin", "henlike", "henline", "henman", "hennan", "hennen", "hennin", "henpen", "hensen", "hented", "hethen", "hetman",
  "hetmanship", "hibben", "hibbin", "hibbing", "hidden", "higham", "higman", "hinman", "hinmen", "hinted", "hipbone", "hiplike",
  "hipline", "hipped", "hippen", "hipshot", "hitman", "hoggan", "hogget", "hoghide", "hoglike", "hogmane", "hognose", "hognut",
  "hogpen", "hogsed", "hogship", "holeman", "hooklet", "hooklike", "hookman", "hooknose", "hookshop", "hooktip", "hopkin", "hopman",
  "hopped", "hoppet", "hopvine", "hornbook", "hornlet", "hornlike", "hornpout", "hornstay", "horntip", "hosebird", "hoselike", "hoseman",
  "hotbed", "hotbox", "hotcake", "hotdog", "hotline", "hotpot", "hotshot", "hotspot", "hotted", "hottentot", "hotzone", "hubbed",
  "hubbing", "hubbite", "hubbub", "hubcap", "huddup", "hudlow", "hudman", "hudnut", "hughen", "humbird", "humbug", "humdrum",
  "humhum", "hummed", "hummum", "humped", "huppot", "hutlet", "hutlike", "hutted", "jambed", "jambing", "jambone", "jamboy",
  "jamlike", "jammed", "jamnut", "jampan", "jamrog", "jansen", "janzen", "jarbird", "jarbot", "jardin", "jardine", "jarman",
  "jarmin", "jarnut", "jarred", "jarret", "jarring", "jaybird", "jayden", "jenkin", "jennet", "jensen", "jetsam", "jetted",
  "jibbed", "jibbing", "jibman", "jibmen", "jibstay", "jigget", "jiglike", "jigman", "jigmen", "jogtrot", "joplin", "jotted",
  "joyhop", "joylet", "joypop", "joypopped", "joyridden", "joyride", "judsen", "juglandin", "jumped", "juncat", "junebud", "junked",
  "junkin", "junking", "junkman", "junkmen", "jutted", "kamchatkan", "kamman", "kampen", "kamran", "kamsin", "kannan", "kannen",
  "kanred", "kansan", "kantar", "kanten", "kaplan", "kaplin", "kaplow", "katsup", "katzen", "keepnet", "kendig", "kennan",
  "kenned", "kennet", "kenway", "kenyan", "kenyen", "kidded", "kidlet", "kidlike", "kidman", "kidnap", "kidnapped", "kidvid",
  "kinbot", "kinbote", "kinburn", "kinchin", "kindig", "kindred", "kindredship", "kingbird", "kingcup", "kingham", "kinghorn", "kinglet",
  "kinglike", "kingman", "kingpin", "kingrow", "kingship", "kingside", "kingsun", "kingsway", "kinhin", "kinked", "kinking", "kinman",
  "kinmen", "kinnan", "kinsen", "kinship", "kinslow", "kintar", "kipped", "kippen", "kippin", "kitcat", "kitchin", "kitelike",
  "kithed", "kitman", "kittar", "kitted", "kitten", "kittenlike", "kittenship", "koglin", "koplan", "koplin", "koppen", "koppite",
  "kudlow", "kudrun", "kundun", "kunzite", "kutchin", "kuttar", "lakelet", "lakelike", "lakeman", "lakemanship", "lakeside", "lambed",
  "lambing", "lamborn", "lamboy", "lamdan", "lamden", "lamkin", "lammed", "lamnid", "lamped", "landamman", "landay", "landed",
  "landen", "landin", "landrum", "laneway", "langan", "langate", "lanham", "lankan", "lanman", "lannan", "lannen", "lansat",
  "lansing", "lantrip", "lantum", "lanvin", "lanzet", "lapdog", "lapham", "lapped", "lappen", "lappet", "lappin", "lapsed",
  "lapsing", "laptop", "lapwing", "latenan", "latened", "lateran", "latham", "lathed", "lathen", "latrate", "latten", "lattin",
  "ledden", "ledget", "ledlow", "lencan", "lended", "lennox", "lensed", "lensing", "lenten", "lententide", "lentine", "lenvoy",
  "lenzen", "letgame", "letted", "letten", "libbed", "libbet", "libbing", "libget", "libken", "libkin", "libman", "librate",
  "librid", "libyan", "lidded", "lidgate", "ligget", "ligman", "lignin", "lignose", "lignum", "likeminded", "likened", "limelike",
  "limeman", "linden", "lindig", "linebred", "linecut", "linelet", "linelike", "lineman", "linemen", "lingam", "linget", "lingot",
  "linhay", "linkboy", "linked", "linking", "linkman", "linkmen", "linkup", "linnet", "linpin", "linsang", "linsay", "linten",
  "lipham", "lipkin", "liplet", "liplike", "lipman", "lipped", "lippen", "lithate", "lithog", "litman", "litten", "littig",
  "litvin", "litwin", "logbook", "logchip", "logget", "logjam", "loglet", "loglike", "loglog", "logman", "logship", "logway",
  "longboat", "longbow", "longbowman", "longden", "longfin", "longhorn", "longline", "longman", "longnose", "longrun", "longship", "longshot",
  "longspun", "longtime", "longtin", "longway", "lophin", "lopped", "loppet", "lotted", "lowborn", "lowboy", "lowbred", "lowden",
  "lowman", "lowmen", "lowsed", "lowsin", "lowsing", "lubben", "lublin", "ludden", "ludgate", "ludlam", "ludlow", "ludlum",
  "ludvigsen", "ludwig", "ludwin", "lumbang", "lumbar", "lummox", "lumped", "lumpen", "lumpet", "lunday", "lunden", "lundin",
  "lungan", "lungren", "lunted", "luplow", "lutelet", "luteway", "lutman", "lutrin", "mainline", "mainpin", "mainstay", "maintop",
  "maintopman", "maintopmen", "mammate", "mammen", "mammet", "mammin", "mammogram", "mammut", "manbird", "manbot", "manbote", "mandan",
  "mandat", "mandate", "mandingan", "manequin", "manfred", "mangan", "mangum", "manhattan", "manhole", "mankin", "manlet", "manlike",
  "mannan", "manned", "mannen", "mannet", "mannix", "mannose", "manred", "manring", "manrope", "manship", "mantid", "mantram",
  "mantrap", "manway", "mapped", "mappen", "matelot", "matelow", "mateship", "matezite", "matkin", "matlin", "matlow", "matman",
  "matrix", "matsen", "matted", "mattin", "mattoon", "mattox", "matzen", "matzoon", "matzot", "mayben", "maybin", "maybird",
  "mayday", "mayden", "mayhap", "mayhappen", "maylike", "maypole", "maypop", "maysin", "mayten", "maytide", "maytime", "mayvin",
  "meatbird", "meathook", "meatman", "meatmen", "medlen", "medlin", "medved", "medwin", "mendan", "mended", "menken", "menkib",
  "mennan", "mennen", "mensed", "mensing", "mentum", "methid", "methide", "methot", "metran", "metred", "metring", "mettar",
  "midcap", "midday", "midden", "midget", "midgetman", "midgut", "midline", "midmain", "midnoon", "midpit", "midrib", "midribbed",
  "midship", "midshipman", "midshipmen", "midspan", "midtap", "midway", "miglin", "migrate", "minbar", "minchin", "minded", "minden",
  "minkin", "minnix", "minstar", "minted", "minturn", "minyan", "mitchum", "mitman", "mitrate", "mitred", "mitring", "mittan",
  "mitten", "mittenlike", "moatlike", "moggan", "molebut", "molelike", "moneran", "moneyed", "moonbow", "moondog", "moondrop", "moonglow",
  "moonlet", "moonlike", "moonlit", "moonlitten", "moonman", "moonmen", "moonrat", "moonset", "moonshot", "moontide", "moonway", "mopped",
  "moppet", "mothed", "motmot", "motrin", "mottram", "mowburn", "mowhay", "mudbank", "mudcap", "mudcapped", "mudcat", "mudded",
  "mudden", "mudfat", "mudflow", "mudhole", "mudhook", "mugget", "mugwet", "mumbudget", "mummed", "mumped", "munday", "munden",
  "muntin", "munyan", "muppet", "mutten", "namban", "nametape", "nancarrow", "nandin", "nandine", "nankin", "nanking", "napkin",
  "napped", "natrix", "nedrow", "nedved", "netlike", "netman", "netmen", "netted", "nibbed", "nibbing", "niblike", "nidget",
  "ninepin", "nineted", "nitrate", "nitred", "nitrid", "nitride", "nitwit", "nitwitted", "nooklet", "nooklike", "noonday", "noonlit",
  "noonmeat", "noontide", "noontime", "nosebanded", "nosebone", "noseburn", "nosehole", "noselike", "nosewing", "notebook", "notekin", "notelet",
  "noteman", "nothin", "nubbin", "numbat", "numbed", "numbing", "nunbird", "nundine", "nunlet", "nunlike", "nunned", "nunship",
  "nutcake", "nuthook", "nutlet", "nutlike", "nutmeat", "nutted", "painted", "pampangan", "pancake", "pandan", "pandit", "pandrop",
  "paneled", "pangane", "panjandrum", "pankin", "panman", "panmug", "pannam", "panned", "pannose", "pannum", "panside", "pansideman",
  "pansit", "panted", "pantine", "pantoglot", "pantoon", "pantothen", "pantun", "papboat", "paplike", "papmeat", "pappain", "pappose",
  "patchin", "pathed", "patlan", "patman", "patrin", "patrix", "patrole", "patted", "patten", "pattin", "patwin", "paybox",
  "payday", "paysop", "peephole", "peepshow", "pendanted", "pended", "penlike", "penlop", "penman", "penmanship", "penmen", "penname",
  "penned", "pennet", "pennine", "pennix", "penrose", "penship", "pensum", "pentameran", "pentamerid", "pentaptote", "pentine", "petkin",
  "petrin", "petrog", "petrogram", "petrow", "petted", "pettet", "pettine", "petway", "petzite", "pibcorn", "pigboat", "pigdan",
  "piglet", "piglike", "pigman", "pigmeat", "pigmented", "pignet", "pignut", "pigpen", "pikelet", "pikelike", "pikeman", "pikemen",
  "pinbone", "pinebank", "pinecone", "pinelike", "pinesap", "pinetum", "pinhole", "pinhook", "pinked", "pinken", "pinkham", "pinking",
  "pinman", "pinned", "pinnet", "pinnix", "pintar", "pintid", "pinwing", "pinyan", "pinyin", "pipkin", "pipped", "pippen",
  "pippin", "pitbird", "pithed", "pithole", "pitkin", "pitlike", "pitman", "pitmen", "pitpan", "pitpit", "pitprop", "pitside",
  "pitted", "pittine", "pitzen", "planked", "planking", "planned", "plantar", "planted", "playbook", "playbox", "playboy", "playday",
  "playlet", "playlike", "playman", "playmate", "playpen", "playstow", "playtime", "plopped", "plotkin", "plotlib", "plotted", "plughole",
  "pluglike", "plugman", "plugmen", "plugtray", "plumbed", "plumbet", "plumbing", "plumbite", "plumbog", "plumcot", "plumlet", "plumlike",
  "plummet", "plumped", "plumpen", "poleburn", "polecat", "poleman", "polestar", "polewig", "popcorn", "popham", "popjoy", "popken",
  "popkin", "poplet", "poplin", "popped", "poppen", "poppet", "poppin", "popshop", "potbank", "potboil", "potboy", "potgut",
  "pothole", "pothook", "potlid", "potlike", "potline", "potman", "potmen", "potshot", "potted", "potvin", "propfan", "prophet",
  "prophetlike", "prophetship", "propjet", "propman", "propmen", "propped", "pugdog", "pugman", "pumped", "pumpet", "pundit", "punjum",
  "punkin", "punlet", "punned", "punnet", "punted", "puplike", "pupped", "puppet", "puppetlike", "puppetman", "quiddit", "quinlan",
  "quinlin", "quinnat", "quinnet", "quintan", "quintar", "quintet", "quintin", "quintupled", "quintuplet", "quipped", "quitted", "rainbird",
  "rainbow", "rainbowlike", "raincoat", "raindrop", "rainman", "rambin", "rambow", "ramjet", "ramlike", "ramline", "ramlow", "rammed",
  "ramped", "rampike", "rampole", "ramsay", "randan", "ranjit", "ranked", "rankin", "ranking", "rankled", "ranpike", "rantan",
  "ranted", "rantoon", "raphide", "rapkin", "rapped", "rappen", "rappite", "ratbite", "rathed", "rathole", "ratlike", "ratlin",
  "ratline", "rattan", "ratted", "ratten", "rattoon", "rattrap", "rattray", "ravehook", "raveled", "ravelin", "ravened", "rayborn",
  "rayburn", "raylet", "rayman", "raynet", "redbay", "redbird", "redbone", "redbook", "redbud", "redbug", "redburn", "redcap",
  "redcoat", "redded", "redden", "reddig", "reddin", "reddit", "redfin", "redken", "redlin", "redline", "redman", "redrug",
  "redtop", "redwing", "redwud", "redyed", "rended", "renfred", "renken", "rennet", "rennin", "rensing", "rented", "renvoy",
  "rethinking", "retled", "retlin", "retrain", "retransit", "retrip", "retrot", "retted", "rettig", "rettorn", "ribbed", "ribbet",
  "ribbing", "ribbit", "riblet", "riblike", "riddam", "ridded", "ridden", "ridered", "riggan", "riggot", "riglet", "rignum",
  "rinded", "ringbarked", "ringbarking", "ringbird", "ringbone", "ringlet", "ringlike", "ringman", "ringside", "ringtime", "rinkite", "rinsed",
  "rinsing", "ripgut", "ripken", "ripkin", "ripped", "rippet", "rippit", "riprap", "riprapped", "ripstop", "riptide", "rooklet",
  "rooklike", "ropelike", "ropeman", "ropemen", "ropeway", "rosebay", "rosebud", "rosedrop", "rosehip", "roselet", "roselike", "roseline",
  "roseman", "rosetan", "rosetime", "rosetum", "rotgut", "rotman", "rottan", "rotted", "rotten", "rowboat", "rowbotham", "rowden",
  "rowlet", "rowted", "royden", "rubbed", "rubbing", "rubelet", "rudden", "rudkin", "rudman", "rudnet", "ruglike", "runlet",
  "runman", "runnet", "runrig", "runted", "runtime", "runway", "runyan", "rutman", "ruttan", "rutted", "rutten", "rutzen",
  "sambar", "samedan", "samlet", "sammet", "sammut", "sampan", "samsam", "samsung", "samvat", "sanborn", "sandan", "sanded",
  "sandeep", "sanden", "sandin", "sandip", "sanhedrin", "sanjay", "sanjib", "sannop", "sannup", "sanpoil", "sansing", "santar",
  "santin", "santone", "santow", "sanzen", "sanzone", "sapped", "saprin", "sapsap", "satrap", "satsop", "sattar", "seatmate",
  "seatrain", "sennet", "sennit", "sensed", "sensing", "sensum", "sentine", "sentineled", "setline", "setnet", "shamblin", "shammed",
  "shampine", "shedded", "shedden", "shedlike", "shedman", "shinbone", "shindig", "shinkin", "shinned", "shipboy", "shiplap", "shiplet",
  "shipman", "shipmanship", "shipmate", "shipmen", "shipped", "shippen", "shipside", "shipway", "shopbook", "shopboy", "shopkeep", "shoplet",
  "shoplike", "shopman", "shopmate", "shopmen", "shopped", "shopworn", "shotlike", "shotman", "shotstar", "shotted", "shotten", "showbird",
  "showboat", "showman", "showmanship", "showmen", "showshop", "showtime", "shutten", "sibbed", "sibbing", "sibship", "sidden", "siddig",
  "sidebar", "sidebone", "sidebox", "sideburn", "sidecar", "sideline", "sidelong", "sideman", "sidemen", "sidenote", "siderate", "siderin",
  "siderose", "sideshow", "sideslip", "sideslipped", "sidespin", "sidesway", "sideway", "sidled", "sidman", "singled", "singlet", "singsing",
  "singsong", "sinkboat", "sinkbox", "sinked", "sinkhole", "sinkhorn", "sinking", "sinklike", "sinlike", "sinned", "sinnen", "sinnet",
  "sipped", "sippet", "sithen", "sitkan", "sitten", "sittig", "sittine", "sixfoil", "sixtine", "slambang", "slammed", "slapped",
  "slapshot", "sledded", "sledlike", "slidden", "slipcoat", "sliphorn", "slipman", "slipped", "slipslap", "slipsole", "sliptopped", "slipway",
  "slitlike", "slitted", "slitwing", "slotman", "slotted", "slotten", "slowwitted", "slughorn", "sluglike", "snapchat", "snapline", "snapped",
  "snapshot", "snapshotted", "snipnose", "snipped", "snippet", "snowbank", "snowbird", "snowcap", "snowcapped", "snowden", "snowdrop", "snowlike",
  "snowman", "snowmanship", "snowmen", "snowshed", "snowslip", "solemin", "soleret", "songbird", "songbook", "songlet", "songlike", "songman",
  "sopped", "soyled", "spammed", "spanked", "spanking", "spanned", "spantoon", "spathed", "spathose", "spatlum", "spatted", "spitbox",
  "spitfrog", "spitkid", "spitkit", "spitted", "spitten", "spittoon", "spotlike", "spotted", "spudboy", "spudded", "spunked", "spunking",
  "starbird", "stargate", "starken", "starlet", "starlike", "starlin", "starlit", "starlitten", "starman", "starnose", "starred", "starring",
  "starship", "starshot", "started", "startup", "starved", "starven", "starwave", "stayship", "stopgap", "stopped", "stoppit", "stopship",
  "stopway", "stownet", "stubbed", "stubbing", "stubborn", "stubboy", "studbook", "studded", "stunned", "stunted", "subbank", "subbed",
  "subbing", "subcandid", "subcoat", "subdate", "subdented", "subdit", "subfix", "subgape", "subget", "subgrin", "subgum", "subking",
  "sublate", "sublet", "sublid", "sublime", "subline", "sublong", "sublot", "sublumbar", "submain", "subman", "submatrix", "submen",
  "submentum", "submit", "submitted", "subnet", "subnitrate", "subnote", "subnotebook", "subplot", "subring", "subset", "subside", "subslot",
  "subsoil", "subtarget", "subtended", "subtone", "subtray", "subway", "subwink", "subzone", "suddam", "sudden", "sudsed", "sudsing",
  "sugden", "suggan", "sughed", "sumlin", "summat", "summate", "summed", "summit", "summum", "summut", "sumpit", "sumrow",
  "sunbake", "sunbathed", "sunbird", "sunbow", "sunburn", "suncook", "suncup", "sunday", "sundaylike", "sundin", "sundog", "sunfoil",
  "sunglow", "sunhat", "sunken", "sunlet", "sunlike", "sunlit", "sunned", "sunnud", "sunray", "sunrose", "sunset", "sunspot",
  "sunspotted", "sunstar", "sunstay", "suntan", "suntanned", "suntrap", "sunway", "supped", "supplanted", "suppose", "sutfin", "sutten",
  "suttin", "swamped", "swampine", "swetnam", "swiggum", "tamlung", "tammen", "tampan", "tamped", "tampin", "tandan", "tangram",
  "tangum", "tangut", "tanjib", "tanjug", "tankan", "tanked", "tanking", "tanklike", "tankman", "tankship", "tanned", "tannen",
  "tannid", "tannin", "tanninlike", "tantum", "tanzib", "tapelike", "tapeline", "tapeman", "tapemen", "tapered", "tapering", "tapetum",
  "taphole", "taplet", "taplin", "tapnet", "tappan", "tapped", "tappen", "tappet", "tappin", "tappit", "tarbet", "tarbox",
  "tarboy", "target", "targetlike", "targetman", "targum", "tarlike", "tarlow", "tarman", "tarpan", "tarpot", "tarpum", "tarquin",
  "tarred", "tarring", "tarrow", "tartan", "tartar", "tartarlike", "tarted", "tarten", "tartine", "tarvin", "tarzan", "tatham",
  "tatman", "tatted", "tedded", "tedman", "tedrow", "tended", "tenline", "tenpin", "tensed", "tensing", "tenspot", "tented",
  "tenzone", "tetlow", "tetraketone", "tetrammine", "tetraptote", "tetrix", "tetrole", "tetrose", "tettix", "thingum", "thingut", "thinkin",
  "thinking", "thinned", "thudded", "tibbit", "tidbit", "tidelike", "tiderip", "tideway", "tignum", "timekeep", "timeline", "timeworn",
  "timezone", "tineman", "tinemen", "tinfoil", "tinhorn", "tinlet", "tinlike", "tinman", "tinmen", "tinned", "tinnen", "tinnet",
  "tinnin", "tinpot", "tinted", "tintin", "tipburn", "tipcat", "tiphook", "tiplet", "tipman", "tipmen", "tipped", "tippen",
  "tippet", "tippin", "tippit", "tiptop", "toilworn", "topcap", "topcoat", "topham", "tophet", "toplike", "topline", "topman",
  "topmen", "topnet", "topped", "toppin", "toprope", "topside", "topsoil", "topspin", "totman", "totquot", "totted", "totten",
  "tottenham", "tottum", "towbar", "towbin", "towboat", "towlike", "towline", "towned", "townet", "towrope", "toyboy", "toylike",
  "toyman", "toymen", "toyshop", "tramcar", "tramline", "tramman", "trammed", "tramped", "trampot", "tramway", "tramwayman", "tramwaymen",
  "traphole", "traplike", "trapped", "trappose", "traylike", "triplane", "tripled", "triplet", "triplum", "tripped", "trippet", "triptote",
  "trothed", "trotlet", "trotline", "trotman", "trotted", "trotten", "tubbed", "tubbing", "tubelet", "tubelike", "tubeman", "tubemen",
  "tubenose", "tuberin", "tuberose", "tublet", "tublike", "tubman", "tubmen", "tugboat", "tugboatman", "tugboatmen", "tuglike", "tugman",
  "tumblin", "tumlin", "tummed", "tumtum", "tundun", "tungan", "tungate", "tunlike", "tunned", "tunnit", "tupman", "tupmen",
  "tupped", "turnbout", "turnbow", "turncap", "turncoat", "turndun", "turngate", "turnham", "turnpike", "turnpin", "turnrow", "turnsole",
  "turnspit", "turnway", "tutman", "tutmen", "tutrix", "tutsan", "tutted", "vamped", "vancampen", "vandam", "vanden", "vandine",
  "vanelike", "vanhook", "vanhorn", "vankampen", "vanman", "vanmen", "vanname", "vanned", "vannet", "vannote", "vanpatten", "vantine",
  "vanzanten", "varden", "varlam", "varlen", "varlet", "varnum", "varved", "vatman", "vatted", "vended", "venlin", "vented",
  "ventin", "ventoy", "vetted", "vibrate", "vidkid", "vignetted", "vignin", "vinelet", "vinelike", "vitrain", "wakeham", "wakeman",
  "wakemen", "wakened", "waketime", "wampole", "wampum", "wavelet", "wavelike", "wavered", "wavering", "waybird", "waybook", "waybung",
  "waygate", "wayman", "waymate", "waymen", "wayside", "wayworn", "wedbed", "wedbedrip", "wedded", "wedset", "wended", "wenfan",
  "wetbird", "wetted", "whammed", "whetted", "whigham", "whiglet", "whigship", "whipbird", "whipcat", "whipking", "whiplike", "whipman",
  "whipmanship", "whipped", "whippet", "whipray", "whipship", "whitblow", "whitham", "whitlow", "whitman", "whitret", "whitrow", "whitsun",
  "whitsunday", "whitsuntide", "whitted", "whitten", "whittet", "whitwam", "widbin", "widegap", "wideman", "widened", "widget", "widman",
  "widrig", "wiglet", "wiglike", "wigmake", "wigwam", "winborn", "winburn", "winded", "windup", "winfred", "wingate", "wingbeat",
  "wingbow", "wingcut", "winget", "winglet", "winglike", "wingman", "wingmanship", "wingmen", "wingspan", "wingtip", "winked", "winking",
  "winkled", "winklet", "winklot", "winned", "winrow", "winship", "winslow", "wintun", "witham", "withed", "withen", "within",
  "withinside", "witjar", "witkin", "witkop", "witlet", "witman", "witship", "witted", "witten", "wittenborn", "wittig", "witzig",
  "wixted", "wubben", "wumman", "yanked", "yanking", "yannam", "yapman", "yapped", "yenned", "yetlin", "yetman", "yipped",
  "yuncan", "yungan", "zammit", "zamzow", "zapped", "zarcone", "zigman", "zipcar", "zipkin", "zipped", "zitzit", "zonelet",
  "zonelike", "zonetime"
]);

const KNOWN_COMPOUND_SPELLINGS = new Set([
  ...CURATED_MULTI_WORDS.map((w) => w.spelling.toLowerCase()),
  ...STITCHED_REAL_WORDS,
  'sunburn', 'batman', 'catnap', 'bedpan', 'hatpin', 'tinman', 'pigpen', 'hotbed',
  'madcap', 'madman', 'nitwit', 'tidbit', 'lapdog', 'sunlit', 'unfit', 'upset',
  'cobweb', 'hotpot', 'sandbag', 'bagman'
]);

/**
 * Returns curated 2-syllable or 3-syllable real words.
 * Checks actual rime/unit prerequisites accurately when `onlyUnlocked` is true.
 * Rejects invalid syllable counts (`syllableCount !== 2 && syllableCount !== 3`).
 */
export function getCuratedMultiDeck(syllableCount, options = {}) {
  if (syllableCount !== 2 && syllableCount !== 3) return [];
  const { enabledRimeIds = null, onlyUnlocked = false } = options;
  const source = syllableCount === 3 ? CURATED_3SYL_WORDS : CURATED_2SYL_WORDS;

  const fullyUnlockedUnits = enabledRimeIds
    ? new Set(
        // Only unlock a unit when all rimes of that unit in RIMES are enabled, OR at least matching rimes exist
        (() => {
          const enabledSet = new Set(enabledRimeIds);
          const unitRimes = new Map();
          for (const r of RIMES) {
            if (!unitRimes.has(r.unitId)) unitRimes.set(r.unitId, []);
            unitRimes.get(r.unitId).push(r.id);
          }
          const units = [];
          for (const [unitId, rIds] of unitRimes.entries()) {
            if (rIds.every((id) => enabledSet.has(id))) units.push(unitId);
          }
          return units;
        })()
      )
    : null;

  const mapped = source.map((word) => ({
    ...word,
    unlocked: fullyUnlockedUnits ? word.requiredUnits.every((u) => fullyUnlockedUnits.has(u)) : true
  }));

  if (onlyUnlocked && fullyUnlockedUnits) {
    return mapped.filter((w) => w.unlocked);
  }
  return mapped;
}

/**
 * Generates a dynamic safe 2-syllable or 3-syllable segment-play train ("분절 놀이")
 * strictly within the caller's enabled onsets/rimes and verified audio set.
 * Never silently relaxes caller constraints outside enabled units or verified audio.
 * Always sets `naturalAudioKey: null` and `excludeFromMastery: true`.
 *
 * "고정 기차": with `fixedIndex` (0-based car) and `fixedRimeIds` (a sound family — cards that share a
 * rime, e.g. nap / tap / cap) that one car is always taken from the family while the other cars change.
 * The family's spellings need not be identical: what is fixed is the sound. Returns null when the family
 * has no usable card.
 */
export function buildDynamicTrain({
  syllableCount = 2,
  enabledOnsetIds = ONSETS.filter((o) => o.book === 2).map((o) => o.id),
  enabledRimeIds = RIMES.filter((r) => r.book === 2).map((r) => r.id),
  deckStrictness = 'full',
  verifiedAudioKeys = null,
  rng = Math.random,
  fixedIndex = null,
  fixedRimeIds = null
} = {}) {
  if (syllableCount !== 2 && syllableCount !== 3) return null;
  if (fixedIndex !== null && (fixedIndex < 0 || fixedIndex >= syllableCount)) return null;

  const onsetSet = new Set(enabledOnsetIds);
  const rimeSet = new Set(enabledRimeIds);

  let pool = APPROVED_CARDS.filter((card) => {
    if (!card.allowedModes.modeA) return false;
    if (deckStrictness === 'strict' && !card.allowedModes.strictModeA) return false;
    if (!onsetSet.has(card.onsetId) || !rimeSet.has(card.rimeId)) return false;
    return card.spelling.length <= 4;
  });

  if (verifiedAudioKeys !== null) {
    pool = pool.filter((c) => verifiedAudioKeys.has(c.audioAssets.blend));
  }

  if (pool.length < syllableCount) return null;

  const fixFamily = fixedIndex !== null && Array.isArray(fixedRimeIds) && fixedRimeIds.length > 0;
  const family = fixFamily ? shuffleArray(pool.filter((c) => fixedRimeIds.includes(c.rimeId)), rng) : null;
  if (fixFamily && family.length === 0) return null;

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const picked = shuffleArray(pool, rng).slice(0, syllableCount);
    if (fixFamily) picked[fixedIndex] = family[attempt % family.length];
    const parts = picked.map((c) => c.spelling);
    const joined = parts.join('').toLowerCase();
    if (KNOWN_COMPOUND_SPELLINGS.has(joined)) continue;
    if (!checkTrainSafety(parts)) continue;

    return {
      id: `dyn${syllableCount}:${parts.join('-')}`,
      syllableCount,
      isDynamicNonsense: true,
      excludeFromMastery: true,
      spelling: joined,
      displayParts: parts,
      partCards: picked,
      partAudioKeys: picked.map((c) => c.audioAssets.blend),
      naturalAudioKey: null,
      modeTag: 'segment-play',
      ...(fixFamily ? { fixedIndex } : {})
    };
  }

  return null;
}

const CURATED_MULTI_BY_ID_MAP = new Map(CURATED_MULTI_WORDS.map((w) => [w.id, w]));

/**
 * True when every word a child could lay down with the tiles of a multi-syllable quiz question is safe:
 * the word's own parts and the extra (distractor) tiles, in every order and every choice. A distractor that
 * would let the child spell a blocked word (bug + ger) or some other real word is not handed out.
 */
function quizTileCombinationsAreSafe(parts, extraTiles) {
  const expected = parts.map((p) => String(p || '').toLowerCase());
  const own = new Set(expected);
  const tiles = [...expected, ...extraTiles.map((p) => String(p || '').toLowerCase())];
  const n = expected.length;
  const isExpected = (acc) => acc.every((t, i) => t === expected[i]);
  const blocked = DEFAULT_PART_BLOCKLIST;
  // Unsafe because of what a DISTRACTOR adds. The word's own tiles lie on the table whatever the child does: a
  // restricted syllable among them (catnip has "nip"), and a blocked seam or word that two of THEM make when
  // laid in another order ("cas" + "sand" in sandcastle gives "ass"), come with the word and are not counted.
  const isOwnTile = (tile) => own.has(tile);
  const unsafeWord = (acc) => {
    // a stray restricted syllable: only a tile that is not the word's own counts
    for (const tile of acc) if (!isOwnTile(tile) && blocked.has(tile)) return true;
    // a blocked word between two neighbouring tiles and across their seam ("as" + "s…" gives "ass"), where at
    // least one of the two is a distractor
    for (let i = 0; i < acc.length - 1; i += 1) {
      if (isOwnTile(acc[i]) && isOwnTile(acc[i + 1])) continue;
      if (blocked.has(acc[i] + acc[i + 1])) return true;
      if (blocked.has(acc[i].slice(-1) + acc[i + 1].slice(0, 2))) return true;
      if (blocked.has(acc[i].slice(-2) + acc[i + 1].slice(0, 1))) return true;
    }
    // a short severe word inside the row of letters. A seam between two of the word's own tiles is cut open
    // for this (|), so that only letters a distractor brought into contact are read; the milder words (ass,
    // hoe …) are matched on tiles and seams only, as checkTrainSafety does, so "grass" is not taken for "ass"
    const letters = acc.map((t, i) => (i > 0 && isOwnTile(acc[i - 1]) && isOwnTile(t) ? '|' : '') + t).join('');
    for (const bad of SEVERE_SUBSTRING_BLOCKLIST) {
      if (letters.includes(bad) && !isOwnTile(bad)) return true;
    }
    // some other real word (the milder words are not real words the child would notice)
    return KNOWN_COMPOUND_SPELLINGS.has(acc.join(''));
  };
  // what the word's own tiles spell when they are laid down in another order comes with the word: only what a
  // distractor adds counts
  const inherent = new Set();
  const walkOwn = (acc, used) => {
    if (acc.length === n) { if (!isExpected(acc) && unsafeWord(acc)) inherent.add(acc.join('·')); return; }
    for (let i = 0; i < n; i += 1) { if (used[i]) continue; used[i] = true; acc.push(expected[i]); walkOwn(acc, used); acc.pop(); used[i] = false; }
  };
  walkOwn([], new Array(n).fill(false));

  const used = new Array(tiles.length).fill(false);
  const walk = (acc) => {
    if (acc.length === n) {
      if (isExpected(acc) || inherent.has(acc.join('·'))) return false;
      return unsafeWord(acc);
    }
    for (let i = 0; i < tiles.length; i += 1) {
      if (used[i]) continue;
      used[i] = true; acc.push(tiles[i]);
      const bad = walk(acc);
      used[i] = false; acc.pop();
      if (bad) return true;
    }
    return false;
  };
  return !walk([]);
}

/**
 * Validates and builds a Mode B multisyllabic listening quiz question strictly from the canonical curated registry.
 * Requires curated real word + verified natural blended MP3 (`targetWord.naturalAudioKey`).
 * Ensures distractor tiles also pass `checkTrainSafety` (blocking standalone `nip`/`ket`/etc.).
 */
export function validateAndBuildMultiQuizQuestion({
  targetWord,
  candidateWords = [],
  verifiedAudioKeys = new Set(),
  distractorCount = 2,
  rng = Math.random
}) {
  if (!targetWord || targetWord.isDynamicNonsense || !targetWord.naturalAudioKey) {
    return null;
  }
  const canonicalTarget = CURATED_MULTI_BY_ID_MAP.get(targetWord.id);
  if (!canonicalTarget) return null;

  if (!verifiedAudioKeys.has(canonicalTarget.naturalAudioKey)) {
    return null;
  }

  const targetLower = new Set(canonicalTarget.displayParts.map((p) => p.toLowerCase()));
  const distractorTexts = [];
  const seenDistractorText = new Set(targetLower);

  const peers = shuffleArray(
    candidateWords.filter(
      (w) =>
        w &&
        CURATED_MULTI_BY_ID_MAP.has(w.id) &&
        w.id !== canonicalTarget.id &&
        !w.isDynamicNonsense &&
        w.syllableCount === canonicalTarget.syllableCount
    ),
    rng
  );

  for (const peer of peers) {
    for (const part of peer.displayParts) {
      const clean = String(part || '').toLowerCase();
      if (!clean || seenDistractorText.has(clean)) continue;
      if (!checkTrainSafety([clean])) continue;
      if (STANDALONE_TILE_BLOCKLIST.has(clean)) continue;
      if (!quizTileCombinationsAreSafe(canonicalTarget.displayParts, [...distractorTexts, clean])) continue;
      seenDistractorText.add(clean);
      distractorTexts.push(clean);
      if (distractorTexts.length >= distractorCount) break;
    }
    if (distractorTexts.length >= distractorCount) break;
  }

  const rawTiles = [
    ...canonicalTarget.displayParts.map((text, idx) => ({
      tileId: `t-${idx}-${text}`,
      text: text.toLowerCase(),
      isTarget: true
    })),
    ...distractorTexts.map((text, idx) => ({
      tileId: `d-${idx}-${text}`,
      text: text.toLowerCase(),
      isTarget: false
    }))
  ];

  return {
    targetWord: canonicalTarget,
    audioKey: canonicalTarget.naturalAudioKey,
    expectedParts: canonicalTarget.displayParts.map((p) => p.toLowerCase()),
    bankTiles: shuffleArray(rawTiles, rng)
  };
}

/**
 * Verifies a multisyllabic quiz answer by comparing lowercase spelling sequences,
 * treating identical syllable tiles (e.g. duplicate chunks) as interchangeable.
 */
export function checkMultiQuizAnswer(placedTexts, expectedParts) {
  if (!Array.isArray(placedTexts) || !Array.isArray(expectedParts)) return false;
  if (placedTexts.length !== expectedParts.length) return false;
  return placedTexts.every(
    (txt, i) => String(txt || '').trim().toLowerCase() === String(expectedParts[i] || '').trim().toLowerCase()
  );
}
