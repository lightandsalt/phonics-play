import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

import {
  DATA_VERSION,
  VALID_STATUSES,
  ONSETS,
  SINGLE_ONSETS,
  BOOK4_ONSETS,
  RIMES,
  DEFAULT_ENABLED_RIMES,
  CARD_CLASSIFICATIONS,
  REFERENCE_EXCEPTIONS,
  APPROVED_CARDS,
  APPROVED_CARD_BY_KEY
} from '../public/js/approved-decks.js';
import {
  CURATED_2SYL_WORDS,
  CURATED_3SYL_WORDS,
  CURATED_MULTI_WORDS,
  UNIQUE_SYLLABLE_PARTS
} from '../public/js/multisyllable-decks.js';
import {
  getModeADeckForRime,
  getModeADeckForOnset,
  getTransferDeck,
  getCuratedMultiDeck,
  buildDynamicTrain,
  validateAndBuildMultiQuizQuestion,
  checkMultiQuizAnswer,
  formatSegmentDisplay,
  formatCardWordDisplay,
  validateAndBuildModeBQuestion,
  checkTrainSafety
} from '../public/js/phonics-rules.js';
import { renderMonsterSvg } from '../public/js/monsters.js';
import {
  STAGE_META,
  getStageNumber,
  getPronunciationTipForCard,
  PHONICS_GUIDE_TABS
} from '../public/js/phonics-guide.js';
import { createServer, PUBLIC_DIR, ROOT_DIR } from '../scripts/serve.mjs';
import { buildTasksForScope, computeTaskHash } from '../scripts/generate-audio.mjs';

const EN_US_IPA_TOKENS = [
  'iː', 'ɑː', 'ɔː', 'uː', 'ɜː', 'eɪ', 'oʊ', 'aʊ', 'aɪ', 'ɔɪ',
  'p', 'b', 't', 'd', 'k', 'ɡ', 'g', 'm', 'n', 'ŋ', 'f', 'v', 's', 'z',
  'θ', 'ð', 'ʃ', 'ʒ', 'h', 'l', 'ɹ', 'ʧ', 'ʤ', 'w', 'j',
  'ɪ', 'ɛ', 'æ', 'ɒ', 'ɑ', 'ʊ', 'ʌ', 'ə', 'ɚ', 'ɝ', 'ˈ', 'ˌ', '.'
];

function isValidEnUsIpa(ipa) {
  if (!ipa || typeof ipa !== 'string') return false;
  let rest = ipa;
  while (rest.length > 0) {
    const match = EN_US_IPA_TOKENS.find((tok) => rest.startsWith(tok));
    if (!match) return false;
    rest = rest.slice(match.length);
  }
  return true;
}

test('1. Exhaustive Book 2 (19 x 25 = 475) + curated Books 3-5 coverage with zero leaks into Mode A', () => {
  assert.equal(SINGLE_ONSETS.length, 19);
  assert.equal(BOOK4_ONSETS.length, 23);
  assert.equal(ONSETS.length, 42);
  assert.equal(RIMES.filter((r) => r.book === 2).length, 25);
  assert.equal(RIMES.length, 67);
  assert.equal(APPROVED_CARDS.length, Object.keys(CARD_CLASSIFICATIONS).length);
  assert.ok(APPROVED_CARDS.length >= 1000);

  const ids = new Set();
  for (const rime of RIMES.filter((r) => r.book === 2)) {
    for (const onset of SINGLE_ONSETS) {
      const key = `${onset.id}+${rime.id}`;
      assert.ok(CARD_CLASSIFICATIONS[key], `Missing exhaustive Book 2 entry for ${key}`);
    }
  }

  for (const card of APPROVED_CARDS) {
    assert.ok(VALID_STATUSES.has(card.status), `Invalid status on ${card.key}: ${card.status}`);
    assert.ok(!ids.has(card.id), `Duplicate card id ${card.id}`);
    ids.add(card.id);

    const expectedModeA =
      card.status === 'regular-real' ||
      card.status === 'reviewed-nonword' ||
      card.status === 'practice-word';
    assert.equal(card.allowedModes.modeA, expectedModeA, `Mode A leak check failed for ${card.key}`);
    const expectedStrict =
      card.status === 'regular-real' || card.status === 'reviewed-nonword';
    assert.equal(card.allowedModes.strictModeA, expectedStrict, `Strict Mode A check failed for ${card.key}`);
  }

  for (const onset of ONSETS) {
    const n = APPROVED_CARDS.filter((c) => c.onsetId === onset.id && c.allowedModes.modeA).length;
    assert.ok(n >= 4, `Onset '${onset.id}' has only ${n} Mode A cards`);
  }
  for (const rime of RIMES) {
    const n = APPROVED_CARDS.filter((c) => c.rimeId === rime.id && c.allowedModes.modeA).length;
    assert.ok(n >= 4, `Rime '${rime.id}' has only ${n} Mode A cards`);
  }
});

test('2. Blocked words, Book 2-5 exceptions, soft-c/g conflicts, and practice-words stay isolated', () => {
  const mustBlock = [
    'f+ap', 'j+ap', 'w+ap', 'g+at', 'n+ig', 'c+ig', 'g+in', 'g+ip', 'j+ip', 'k+et', 'n+ip', 't+it', 'g+it', 'd+ix', 'y+id',
    'c+ox', 'k+ox', 'd+ox', 'p+ox', 'w+op', 'w+og', 'n+og', 'p+ub', 'b+um', 'c+um', 'd+um', 'k+um', 'r+um', 'c+un', 'g+un', 'h+un',
    'f+ug', 'f+up', 'f+ut', 's+ot',
    'cr+ap', 'dr+ug', 'sh+at', 'sh+it', 'sl+ut', 'sm+ut', 'sn+ot', 'th+ug', 'ch+ink', 'sp+ank', 'w+ank', 'dr+unk', 'sp+unk',
    'c+oon', 'p+oon', 'g+ook', 'p+orn', 'l+ube', 'b+ong', 'd+ong',
    // Astra audit additions:
    'w+ine', 'j+in', 's+ig', 'z+in', 'f+ud', 'p+ud', 'n+ug', 'sp+ed'
  ];
  for (const key of mustBlock) {
    assert.equal(CARD_CLASSIFICATIONS[key]?.status, 'blocked', `${key} must be blocked`);
    assert.equal(APPROVED_CARD_BY_KEY[key].allowedModes.modeA, false, `${key} must not enter Mode A`);
    assert.equal(APPROVED_CARD_BY_KEY[key].allowedModes.modeB, false, `${key} must not enter Mode B`);
  }

  // Book 2-5 exceptions inside live rime decks must stay excluded
  const liveExceptions = [
    'p+ut', 'w+ot', 'w+ut', 'h+an', 'w+an', 'w+at',
    'h+ave', 'd+one', 'g+one', 'n+one', 'l+ose', 'd+ose', 'wh+ole', 'ch+ute',
    'z+ine', 'v+ide',
    'th+at', 'th+en', 'th+ose', 'wh+at',
    'c+ow', 'h+ow', 'n+ow', 'w+ow', 'ch+ow', 'sp+ook', 'w+ar', 'gr+eat', 'sw+eat',
    'sw+ap', 'sw+an', 'sw+at'
  ];
  for (const key of liveExceptions) {
    assert.equal(CARD_CLASSIFICATIONS[key]?.status, 'exception-real', `${key} must be exception-real`);
    assert.equal(APPROVED_CARD_BY_KEY[key].allowedModes.modeA, false);
    assert.equal(APPROVED_CARD_BY_KEY[key].allowedModes.modeB, false);
  }

  for (const key of ['c+et', 'c+ed', 'c+en', 'c+ib', 'c+id', 'c+in', 'c+ip', 'c+it', 'c+ix', 'c+ine', 'c+ite', 'c+ide', 'c+eet', 'c+eat',
    'g+ed', 'g+en', 'g+ib', 'g+id', 'g+ig', 'g+ix', 'g+ine', 'g+ide', 'g+ing']) {
    assert.equal(CARD_CLASSIFICATIONS[key]?.status, 'exception-real', `${key} must be excluded for c/g conflict`);
    assert.equal(APPROVED_CARD_BY_KEY[key].allowedModes.modeA, false);
  }

  for (const key of ['c+ot', 'c+op', 'c+og', 'c+ub', 'c+up', 'c+ut', 'c+ube', 'c+ute', 'c+one', 'g+ot', 'g+um']) {
    assert.equal(APPROVED_CARD_BY_KEY[key].status, 'regular-real');
    assert.equal(APPROVED_CARD_BY_KEY[key].allowedModes.modeA, true);
  }

  for (const key of ['v+ig', 'f+am', 'l+am', 'b+ap', 'v+id', 'm+in', 'p+ix', 't+ix', 'z+it', 'f+op', 't+um']) {
    const card = APPROVED_CARD_BY_KEY[key];
    assert.equal(card.status, 'practice-word', `${key} should be practice-word`);
    assert.equal(card.allowedModes.modeA, true);
    assert.equal(card.allowedModes.strictModeA, false);
    assert.equal(card.allowedModes.modeB, false);
  }

  for (const ref of REFERENCE_EXCEPTIONS.filter((r) => r.status === 'exception-real')) {
    assert.equal(ref.allowedModes.modeA, false);
    assert.equal(ref.allowedModes.modeB, false);
    assert.notEqual(ref.targetPhonemeKey, ref.expectedRegularKey);
  }
});

test('3. Mode A Rime Master, Onset Master (single + Book 4 double), Transfer, and display casing', () => {
  const amFull = getModeADeckForRime('am');
  assert.ok(amFull.length >= 19);

  const bFull = getModeADeckForOnset('b', DEFAULT_ENABLED_RIMES);
  assert.equal(bFull.length, 12);

  const cDeck = getModeADeckForOnset('c', DEFAULT_ENABLED_RIMES);
  assert.deepEqual(cDeck.map((c) => c.spelling), ['cam', 'cap', 'can', 'cat']);

  const allRimeIds = RIMES.map((r) => r.id);
  const shDeck = getModeADeckForOnset('sh', allRimeIds);
  assert.ok(shDeck.some((c) => c.spelling === 'ship'));
  assert.ok(shDeck.some((c) => c.spelling === 'sheep'));
  assert.ok(!shDeck.some((c) => c.spelling === 'shat' || c.spelling === 'shit'));

  const thDeck = getModeADeckForOnset('th', allRimeIds);
  assert.ok(thDeck.some((c) => c.spelling === 'thin'));
  assert.ok(!thDeck.some((c) => c.spelling === 'that' || c.spelling === 'then' || c.spelling === 'those'));

  const samCard = APPROVED_CARD_BY_KEY['s+am'];
  const sidCard = APPROVED_CARD_BY_KEY['s+id'];
  assert.equal(formatSegmentDisplay('s', { uppercase: false }), 's');
  assert.equal(formatSegmentDisplay('s', { uppercase: true }), 'S');
  assert.equal(formatCardWordDisplay(samCard, false), 'Sam');
  assert.equal(formatCardWordDisplay(sidCard, false), 'Sid');
  assert.equal(formatCardWordDisplay(samCard, true), 'SAM');

  const transfer = getTransferDeck(SINGLE_ONSETS.map((o) => o.id), DEFAULT_ENABLED_RIMES, { count: 5 });
  assert.equal(transfer.length, 5);
  assert.equal(new Set(transfer.map((c) => c.id)).size, 5);
});

test('4. Mode B Canonical Registry Validator removes homophone collisions, rejects invalid keys, and secures multi-syllable quiz', () => {
  const capCard = APPROVED_CARD_BY_KEY['c+ap'];
  const poolCap = getModeADeckForRime('ap');

  assert.equal(
    validateAndBuildModeBQuestion({
      targetCard: capCard,
      askPart: 'onset',
      candidatePool: poolCap,
      verifiedAudioKeys: new Set()
    }),
    null
  );

  const verifiedKeys = new Set(poolCap.map((c) => c.audioAssets.blend));
  for (let i = 0; i < 10; i++) {
    const q = validateAndBuildModeBQuestion({
      targetCard: capCard,
      askPart: 'onset',
      candidatePool: poolCap,
      verifiedAudioKeys: verifiedKeys,
      maxChoices: 4
    });
    assert.ok(q);
    assert.ok(!q.choices.some((ch) => ch.optionId === 'k'), 'Homophone k must be excluded for cap');
  }

  // Book 2 c vs k before o/u (cot vs kot)
  const cotCard = APPROVED_CARD_BY_KEY['c+ot'];
  const poolCot = getModeADeckForRime('ot');
  const qCot = validateAndBuildModeBQuestion({
    targetCard: cotCard,
    askPart: 'onset',
    candidatePool: poolCot,
    verifiedAudioKeys: new Set(poolCot.map((c) => c.audioAssets.blend))
  });
  assert.ok(qCot);
  assert.ok(!qCot.choices.some((ch) => ch.optionId === 'k'));

  // Astra defect #5: reject target missing targetPhonemeKey, reject blocked wine, reject forged non-registry candidates
  assert.equal(
    validateAndBuildModeBQuestion({
      targetCard: { ...capCard, targetPhonemeKey: undefined },
      askPart: 'onset',
      candidatePool: poolCap,
      verifiedAudioKeys: verifiedKeys,
      cardRegistry: { 'c+ap': { ...capCard, targetPhonemeKey: undefined } }
    }),
    null
  );

  assert.equal(
    validateAndBuildModeBQuestion({
      targetCard: { onsetId: 'f', rimeId: 'ake2', spelling: 'fake2', targetPhonemeKey: 'feɪk2', allowedModes: { modeA: true, modeB: true } },
      askPart: 'onset',
      candidatePool: poolCap,
      verifiedAudioKeys: new Set(['word:fake2'])
    }),
    null
  );

  assert.equal(
    validateAndBuildModeBQuestion({
      targetCard: APPROVED_CARD_BY_KEY['w+ine'],
      askPart: 'onset',
      candidatePool: getModeADeckForRime('ine'),
      verifiedAudioKeys: new Set(['word:wine'])
    }),
    null
  );

  // Explicit custom registry homophone tests (meet/meat & wine/whine)
  const meet = REFERENCE_EXCEPTIONS.find((r) => r.spelling === 'meet');
  const meat = REFERENCE_EXCEPTIONS.find((r) => r.spelling === 'meat');
  const mat = APPROVED_CARD_BY_KEY['m+at'];
  const refRegistry1 = { 'm+eet': meet, 'm+eat': meat, 'm+at': mat };
  const qMeet = validateAndBuildModeBQuestion({
    targetCard: meet,
    askPart: 'rime',
    candidatePool: [meat, mat],
    verifiedAudioKeys: new Set(['word:meet']),
    cardRegistry: refRegistry1
  });
  assert.ok(qMeet);
  assert.deepEqual(qMeet.choices.map((c) => c.optionId).sort(), ['at', 'eet']);

  const wine = REFERENCE_EXCEPTIONS.find((r) => r.spelling === 'wine');
  const whine = REFERENCE_EXCEPTIONS.find((r) => r.spelling === 'whine');
  const pine = {
    id: 'ref:pine',
    onsetId: 'p',
    rimeId: 'ine',
    spelling: 'pine',
    targetPhonemeKey: 'paɪn',
    allowedModes: { modeA: true, modeB: true }
  };
  const qWine = validateAndBuildModeBQuestion({
    targetCard: wine,
    askPart: 'onset',
    candidatePool: [whine, pine],
    verifiedAudioKeys: new Set(['word:wine']),
    cardRegistry: { 'w+ine': wine, 'wh+ine': whine, 'p+ine': pine }
  });
  assert.ok(qWine);
  assert.deepEqual(qWine.choices.map((c) => c.optionId).sort(), ['p', 'w']);

  // 2/3-syllable quiz validator: rejects missing audio, invalid syllable counts, and restricts distractor tiles through checkTrainSafety
  const napkin = CURATED_2SYL_WORDS.find((w) => w.spelling === 'napkin');
  const catnip = CURATED_2SYL_WORDS.find((w) => w.spelling === 'catnip');
  assert.equal(
    validateAndBuildMultiQuizQuestion({
      targetWord: napkin,
      candidateWords: CURATED_2SYL_WORDS,
      verifiedAudioKeys: new Set()
    }),
    null
  );

  const multiQ = validateAndBuildMultiQuizQuestion({
    targetWord: napkin,
    candidateWords: [catnip, ...CURATED_2SYL_WORDS],
    verifiedAudioKeys: new Set([napkin.naturalAudioKey]),
    distractorCount: 2
  });
  assert.ok(multiQ);
  assert.equal(multiQ.expectedParts.join('-'), 'nap-kin');
  assert.ok(!multiQ.bankTiles.some((t) => t.text === 'nip' || t.text === 'ket'), 'Standalone restricted syllables nip/ket must never appear as distractors');
  assert.equal(checkMultiQuizAnswer(['nap', 'kin'], multiQ.expectedParts), true);
  assert.equal(checkMultiQuizAnswer(['kin', 'nap'], multiQ.expectedParts), false);
  assert.equal(checkMultiQuizAnswer(['la', 'la'], ['la', 'la']), true);
});

test('5. Complete IPA inventory, curated displaySpelling, compound-specific safety, and strict dynamic train bounds', () => {
  for (const onset of ONSETS) {
    assert.ok(isValidEnUsIpa(onset.ipaWord), `Invalid onset ipaWord ${onset.id}: ${onset.ipaWord}`);
    assert.ok(isValidEnUsIpa(onset.ipaPilotIsolated), `Invalid onset ipaPilotIsolated ${onset.id}: ${onset.ipaPilotIsolated}`);
  }
  for (const rime of RIMES) {
    assert.ok(isValidEnUsIpa(rime.ipa), `Invalid rime ipa ${rime.id}: ${rime.ipa}`);
  }
  for (const card of APPROVED_CARDS) {
    if (card.allowedModes.modeA) {
      assert.ok(isValidEnUsIpa(card.ipa), `Invalid card ipa for ${card.spelling}: ${card.ipa}`);
    }
  }
  for (const word of CURATED_MULTI_WORDS) {
    assert.ok(isValidEnUsIpa(word.ipa), `Invalid multi ipa for ${word.spelling}: ${word.ipa}`);
    word.partIpas.forEach((pIpa, i) => {
      assert.ok(isValidEnUsIpa(pIpa), `Invalid partIpa for ${word.spelling}[${i}]: ${pIpa}`);
    });
    assert.equal(checkTrainSafety(word.displayParts), true, `Curated word failed safety check: ${word.spelling}`);
  }
  for (const part of UNIQUE_SYLLABLE_PARTS) {
    assert.ok(isValidEnUsIpa(part.ipa), `Invalid unique syllable part ipa ${part.key}: ${part.ipa}`);
  }

  assert.equal(CURATED_2SYL_WORDS.find((w) => w.spelling === 'hotdog').displaySpelling, 'hot dog');
  assert.equal(CURATED_2SYL_WORDS.find((w) => w.spelling === 'hiphop').displaySpelling, 'hip-hop');
  assert.equal(CURATED_3SYL_WORDS.find((w) => w.spelling === 'atlantic').displaySpelling, 'Atlantic');

  // the 103 words of 2026-11-30 (multi_words_pending) are merged in: 30 + 70 and 16 + 33
  assert.equal(CURATED_2SYL_WORDS.length, 100);
  assert.equal(CURATED_3SYL_WORDS.length, 49);

  // Astra compound & boundary safety regressions
  assert.equal(checkTrainSafety(['bas', 'ket']), true);
  assert.equal(checkTrainSafety(['bas', 'ket', 'ball']), true);
  assert.equal(checkTrainSafety(['cat', 'nip']), true);
  assert.equal(checkTrainSafety(['nip']), false);
  assert.equal(checkTrainSafety(['gin']), false);
  assert.equal(checkTrainSafety(['gun']), false);
  assert.equal(checkTrainSafety(['ket']), false);
  assert.equal(checkTrainSafety(['dam', 'mit']), false);
  assert.equal(checkTrainSafety(['but', 'plug']), false);
  assert.equal(checkTrainSafety(['fap', 'tip']), false);
  assert.equal(checkTrainSafety(['dam', 'net']), false);
  assert.equal(checkTrainSafety(['sh', 'at']), false);

  // Strict bounds on getCuratedMultiDeck & buildDynamicTrain (no silent relaxation)
  assert.deepEqual(getCuratedMultiDeck(4), []);
  assert.equal(buildDynamicTrain({ syllableCount: 4 }), null);
  assert.equal(buildDynamicTrain({ syllableCount: 2, verifiedAudioKeys: new Set() }), null);
  assert.equal(buildDynamicTrain({ syllableCount: 2, enabledRimeIds: [] }), null);

  const dyn2 = buildDynamicTrain({ syllableCount: 2 });
  assert.ok(dyn2);
  assert.equal(dyn2.isDynamicNonsense, true);
  assert.equal(dyn2.excludeFromMastery, true);
  assert.equal(dyn2.naturalAudioKey, null);
  assert.equal(checkTrainSafety(dyn2.displayParts), true);
  assert.equal('fixedIndex' in dyn2, false); // an ordinary monster train has no fixed car

  // "고정 기차": the fixed car always comes from the chosen sound family (cards that share a rime — their
  // spellings need not be identical), sits in exactly the chosen car, and changes nothing else
  assert.equal(buildDynamicTrain({ syllableCount: 2, fixedIndex: 2, fixedRimeIds: ['am'] }), null); // no third car
  assert.equal(buildDynamicTrain({ syllableCount: 3, fixedIndex: -1, fixedRimeIds: ['am'] }), null);
  assert.equal(buildDynamicTrain({ syllableCount: 2, fixedIndex: 0, fixedRimeIds: ['no-such-rime'] }), null); // empty family
  const noFamily = buildDynamicTrain({ syllableCount: 2, fixedIndex: 0, fixedRimeIds: null });
  assert.ok(noFamily);
  assert.equal('fixedIndex' in noFamily, false); // no family given → an ordinary train
  const amFamily = APPROVED_CARDS.filter((c) => c.rimeId === 'am' && c.allowedModes.modeA);
  assert.ok(amFamily.length >= 2);
  const amSpellings = new Set(amFamily.map((c) => c.spelling));
  const seenInFixedCar = new Set();
  for (let i = 0; i < 36; i += 1) {
    const car = i % 3;
    const fixed = buildDynamicTrain({ syllableCount: 3, fixedIndex: car, fixedRimeIds: ['am'] });
    assert.ok(fixed);
    assert.equal(fixed.fixedIndex, car);
    assert.equal(fixed.partCards[car].rimeId, 'am'); // the SOUND is what is fixed
    assert.ok(amSpellings.has(fixed.displayParts[car]));
    assert.equal(fixed.syllableCount, 3);
    assert.equal(fixed.isDynamicNonsense, true);
    assert.equal(fixed.naturalAudioKey, null);
    assert.equal(fixed.excludeFromMastery, true);
    assert.equal(checkTrainSafety(fixed.displayParts), true);
    seenInFixedCar.add(fixed.displayParts[car]);
  }
  assert.ok(seenInFixedCar.size >= 2, 'the fixed car varies in spelling within the sound family');

  const m1 = renderMonsterSvg('zam');
  const m2 = renderMonsterSvg('zam');
  assert.equal(m1.svg, m2.svg);
});

test('6. Generated MP3 manifest integrity, disk verification, and every Book 2-5 / Train key present', async () => {
  const manifestRaw = await fs.readFile(path.join(PUBLIC_DIR, 'audio', 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  assert.equal(manifest.version, 2);
  assert.equal(manifest.dataVersion, DATA_VERSION);
  assert.equal(typeof manifest.files, 'object');

  const keys = Object.keys(manifest.files);
  assert.ok(keys.length >= 1100, `Expected >= 1100 generated MP3s, found ${keys.length}`);

  for (const [key, entry] of Object.entries(manifest.files)) {
    assert.ok(entry?.path, `Manifest entry ${key} missing path`);
    const abs = path.resolve(PUBLIC_DIR, entry.path);
    assert.ok(existsSync(abs), `Manifest file missing on disk: ${entry.path}`);
    const stat = await fs.stat(abs);
    assert.ok(stat.size >= 512, `MP3 too small (${stat.size}B): ${entry.path}`);
  }

  for (const card of APPROVED_CARDS) {
    if (card.allowedModes.modeA) {
      assert.ok(manifest.files[card.audioAssets.onset], `Missing onset MP3: ${card.audioAssets.onset}`);
      assert.ok(manifest.files[card.audioAssets.rime], `Missing rime MP3: ${card.audioAssets.rime}`);
      assert.ok(manifest.files[card.audioAssets.blend], `Missing blend MP3: ${card.audioAssets.blend}`);
    }
  }
  for (const w of CURATED_MULTI_WORDS) {
    assert.ok(manifest.files[w.naturalAudioKey], `Missing multi MP3: ${w.naturalAudioKey}`);
    for (const pk of w.partAudioKeys) {
      assert.ok(manifest.files[pk], `Missing syllable MP3: ${pk}`);
    }
  }

  const pilotTasks = buildTasksForScope('pilot');
  assert.equal(pilotTasks.length, 22);
  const allTasks = buildTasksForScope('all', { provider: 'azure', voice: 'en-US-JennyNeural', rate: 0.90 });
  assert.equal(allTasks.length, keys.length);

  const h1 = computeTaskHash(pilotTasks[0], { provider: 'azure', voice: 'en-US-JennyNeural', rate: 0.90 });
  const h2 = computeTaskHash(pilotTasks[0], { provider: 'azure', voice: 'en-US-AriaNeural', rate: 0.90 });
  assert.notEqual(h1, h2);
});

test('7. Static server enforces public/ allowlist, blocks traversal, and serves real MP3 audio/mpeg', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const okPaths = [
      ['/', 'text/html'],
      ['/js/app.js', 'text/javascript'],
      ['/js/multisyllable-decks.js', 'text/javascript'],
      ['/fonts/andika-latin-400-normal.woff2', 'font/woff2'],
      ['/audio/manifest.json', 'application/json'],
      ['/audio/words/ham.mp3', 'audio/mpeg'],
      ['/audio/multi/napkin.mp3', 'audio/mpeg']
    ];
    for (const [p, expectedCt] of okPaths) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, `Expected 200 for ${p}, got ${res.status}`);
      assert.ok(res.headers.get('content-type')?.includes(expectedCt), `Unexpected content-type for ${p}`);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    }

    const blockedPaths = [
      '/.env.local',
      '/../.env.local',
      '/../scripts/generate-audio.mjs',
      '/%2e%2e/.env.local',
      '/fonts/.hidden'
    ];
    for (const p of blockedPaths) {
      const res = await fetch(`${base}${p}`);
      assert.ok(res.status === 403 || res.status === 404, `Expected 403/404 for ${p}, got ${res.status}`);
    }

    assert.ok(existsSync(path.join(ROOT_DIR, 'public', 'index.html')));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('8. Trademark-free UI copy, parent-guide assets, DOM wiring integrity, and endless mixed-deck options', async () => {
  // 1) no third-party textbook trademark or book/volume wording ships in the app
  const trademark = /스마트파닉스|Smart\s*Phonics|도[도더]ABC|Dodo\s*ABC|Reading\s*Gate|리딩게이트|[2-5]\s*권|3판/i;
  for (const rel of ['index.html', 'js/approved-decks.js', 'js/app.js', 'js/phonics-guide.js', 'js/phonics-rules.js', 'js/multisyllable-decks.js']) {
    const text = await fs.readFile(path.join(PUBLIC_DIR, rel), 'utf8');
    assert.ok(!trademark.test(text), `Trademark / book wording found in ${rel}: ${text.match(trademark)?.[0]}`);
  }
  assert.equal(Object.keys(STAGE_META).length, 4);
  for (const book of [2, 3, 4, 5]) {
    assert.equal(getStageNumber(book), book - 1);
    assert.ok(!trademark.test(STAGE_META[book].title));
  }

  // 2) every card a child can read carries a short Korean coaching tip for the parent
  let tipped = 0;
  for (const card of APPROVED_CARDS) {
    if (!card.allowedModes.modeA) continue;
    const tip = getPronunciationTipForCard(card);
    assert.ok(tip && /[가-힣]/.test(tip), `Missing Korean parent tip for ${card.key}`);
    assert.ok(tip.length >= 8 && tip.length <= 80, `Parent tip length out of range for ${card.key}: ${tip.length}`);
    tipped += 1;
  }
  assert.ok(tipped >= 900, `Expected tips for 900+ cards, got ${tipped}`);
  assert.match(getPronunciationTipForCard(null), /[가-힣]/);

  // 3) every clickable example in the parent guide plays a real, verified MP3
  const manifest = JSON.parse(await fs.readFile(path.join(PUBLIC_DIR, 'audio', 'manifest.json'), 'utf8'));
  const guideKeys = PHONICS_GUIDE_TABS.flatMap((tab) => tab.sections.flatMap((s) => (s.examples || []).map((e) => e.audioKey)));
  // six since 2026-12-01: "사용법" (how to use the app) comes first, then the five tabs of the phonics guide
  assert.equal(PHONICS_GUIDE_TABS.length, 6);
  assert.equal(PHONICS_GUIDE_TABS[0].id, 'usage');
  assert.ok(PHONICS_GUIDE_TABS[0].sections.length >= 8, 'The usage tab is too thin');
  // and ⚙️ has the button that opens it
  assert.match(await fs.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8'), /id="openUsageBtn"/);
  assert.ok(guideKeys.length >= 40);
  for (const key of guideKeys) {
    assert.ok(manifest.files[key], `Parent-guide example has no MP3: ${key}`);
  }
  for (const tab of PHONICS_GUIDE_TABS) {
    assert.ok(!trademark.test(JSON.stringify(tab)), `Trademark wording in parent guide tab ${tab.id}`);
    assert.ok(tab.sections.length >= 2, `Parent guide tab ${tab.id} is too thin`);
  }

  // 4) DOM wiring: every element app.js looks up exists exactly once, and nothing may scroll the page
  const html = await fs.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  const app = await fs.readFile(path.join(PUBLIC_DIR, 'js', 'app.js'), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate id in index.html');
  const lookedUp = [...app.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(lookedUp.length >= 90, `Expected 90+ element lookups, found ${lookedUp.length}`);
  for (const id of lookedUp) {
    assert.ok(ids.includes(id), `app.js looks up #${id} but index.html has no such element`);
  }
  for (const required of ['openGuideBtn', 'closeGuideBtn', 'parentTipToggle', 'toggleDoneBtn', 'toggleRetryBtn', 'prevCardBtn', 'nextCardBtn', 'progressStrip']) {
    assert.ok(lookedUp.includes(required), `#${required} must be wired in app.js`);
  }
  assert.ok(!/scrollIntoView/.test(app), 'scrollIntoView() scrolls the whole page on phones; scroll the strip container instead');
  assert.ok(!/<script(?![^>]*type="module")/.test(html), 'Scripts must be modules served from ./js/');

  // 5) endless "섞어 읽기": recently read cards can be excluded and the next card differs from the last one
  const allOnsets = SINGLE_ONSETS.map((o) => o.id);
  const shortVowelRimes = RIMES.filter((r) => r.book === 2).map((r) => r.id);
  const firstLine = getTransferDeck(allOnsets, shortVowelRimes, { count: 6 });
  assert.equal(firstLine.length, 6);
  const last = firstLine[firstLine.length - 1];
  const nextCard = getTransferDeck(allOnsets, shortVowelRimes, {
    count: 1,
    excludeIds: firstLine.map((c) => c.id),
    avoidCard: last
  });
  assert.equal(nextCard.length, 1);
  assert.ok(!firstLine.some((c) => c.id === nextCard[0].id), 'An excluded card was dealt again');
  assert.ok(
    nextCard[0].rimeId !== last.rimeId && nextCard[0].onsetId !== last.onsetId,
    'The next card should differ in both parts from the card just read'
  );
  const everyId = APPROVED_CARDS
    .filter((c) => allOnsets.includes(c.onsetId) && shortVowelRimes.includes(c.rimeId))
    .map((c) => c.id);
  assert.deepEqual(getTransferDeck(allOnsets, shortVowelRimes, { count: 1, excludeIds: everyId }), []);
  assert.equal(getTransferDeck(allOnsets, DEFAULT_ENABLED_RIMES, { count: 5 }).length, 5);
});
