import { RIME_BY_ID } from './approved-decks.js';

/**
 * Neutral stage metadata (free of third-party textbook trademarks).
 * One name for each stage everywhere: 3단계 is the stage of letter clusters (blends) and two-letter
 * sounds (digraphs) — its unit in this app is the ending -ng / -nk; the letter clusters are switched on
 * in the settings.
 */
export const STAGE_META = Object.freeze({
  2: { stage: 1, label: '1단계', shortTitle: '단모음', title: '📘 1단계 · 단모음 (Short Vowels)' },
  3: { stage: 2, label: '2단계', shortTitle: '매직e 장모음', title: '📗 2단계 · 매직e 장모음 (Long Vowels)' },
  4: { stage: 3, label: '3단계', shortTitle: '묶음 자음·두 글자 소리', title: '📙 3단계 · 묶음 자음·두 글자 소리 (-ng / -nk)' },
  5: { stage: 4, label: '4단계', shortTitle: '모음 팀·R 모음', title: '📕 4단계 · 모음 팀 & R-통제 모음' }
});

export function getStageNumber(book) {
  return STAGE_META[book]?.stage || 1;
}

const VOWEL_TIPS = {
  a: '입을 크게 벌려 짧고 선명한 "애(æ)" 소리로 읽어요.',
  e: '입을 살짝 벌려 짧은 "에(ɛ)" 소리로 읽어요.',
  i: '길게 끌지 말고 힘을 빼며 짧은 "이/으(ɪ)" 사이 소리!',
  o: '입을 "아(ɑ)" 모양으로 크게 열어 짧게 끊어 읽어요.',
  u: '목에 힘을 빼고 짧은 "어(ʌ)" 소리! "우"가 아니에요.',
  a_e: '끝 e는 무음! 앞 a가 알파벳 이름 "에이(eɪ)"로 길어져요.',
  i_e: '끝 e는 무음! 앞 i가 알파벳 이름 "아이(aɪ)"로 길어져요.',
  o_e: '끝 e는 무음! 앞 o가 알파벳 이름 "오우(oʊ)"로 길어져요.',
  ng: '-ng는 코로 울리는 받침 "응(ŋ)" 소리예요.',
  nk: '-nk는 콧소리 "응(ŋ)" 뒤에 "크(k)"가 살짝 붙어요.',
  ee: '모음 둘이 만나 입꼬리를 당기며 길게 "이~(iː)" 소리!',
  ea: '모음 둘이 만나 입꼬리를 당기며 길게 "이~(iː)" 소리!',
  ai: '두 글자가 합쳐져 길게 "에이(eɪ)" 소리가 나요.',
  ay: '두 글자가 합쳐져 길게 "에이(eɪ)" 소리가 나요.',
  oa: '입술을 동그랗게 모아 길게 "오우(oʊ)" 소리가 나요.',
  ow: 'snow처럼 입술을 동그랗게 모아 길게 "오우(oʊ)"! (cow처럼 "아우(aʊ)"로 읽는 단어도 있어요)',
  oi: '입술을 모았다 펴며 "오이(ɔɪ)"로 매끄럽게 이어 읽어요.',
  oy: '입술을 모았다 펴며 "오이(ɔɪ)"로 매끄럽게 이어 읽어요.',
  ou: '입을 크게 "아"에서 "우"로 모으며 "아우(aʊ)"!',
  oo_long: '입술을 앞으로 내밀어 길게 "우~(uː)" 소리를 내요.',
  oo_short: '길게 끌지 않고 입에 힘을 빼며 짧은 "우(ʊ)" 소리!',
  ar: '"아" 뒤에 혀끝을 살짝 말아 올려 "아르(ɑːɹ)"!',
  or: '"오" 소리에 혀끝을 말아 올려 "오르(ɔːɹ)"!',
  ir: 'i가 r을 만나면 혀를 살짝 말아 "어르(ɝ)" 소리!',
  ur: 'u가 r을 만나면 혀를 살짝 말아 "어르(ɝ)" 소리!'
};

const ONSET_SHORT_CUES = {
  th: 'th는 혀끝을 앞니 사이에 살짝 대고 바람! ',
  sh: 'sh는 조용히 하듯 "쉬(ʃ)"! ',
  ch: 'ch는 짧고 힘 있게 "치(ʧ)"! ',
  qu: 'qu는 모음을 붙이지 않고 "쿼(kw)"! ',
  f: 'f는 윗니로 아랫입술을 스치며 바람! ',
  v: 'v는 아랫입술을 살짝 대고 목 울리기! ',
  b: 'b는 입술을 떼는 짧은 소리, "버"가 아니에요! ',
  c: 'c는 입안의 공기를 터뜨리는 짧은 소리, "크"가 아니에요! ',
  d: 'd는 혀끝을 떼는 짧은 소리, "드"가 아니에요! ',
  g: 'g는 목구멍을 터뜨리는 짧은 소리, "그"가 아니에요! ',
  k: 'k는 입안의 공기를 터뜨리는 짧은 소리, "크"가 아니에요! ',
  p: 'p는 입술을 탁 터뜨리는 짧은 소리, "퍼"가 아니에요! ',
  t: 't는 혀끝을 탁 터뜨리는 짧은 소리, "트"가 아니에요! '
};

const COMPACT_VOWEL_CORE = {
  a: '짧은 "애(æ)"로 또렷하게!',
  e: '짧은 "에(ɛ)" 소리로!',
  i: '짧은 "이/으(ɪ)" 사이 소리!',
  o: '크게 열고 짧은 "아(ɑ)"!',
  u: '힘 빼고 짧은 "어(ʌ)"!',
  a_e: '끝 e 무음 · 긴 "에이(eɪ)"!',
  i_e: '끝 e 무음 · 긴 "아이(aɪ)"!',
  o_e: '끝 e 무음 · 긴 "오우(oʊ)"!',
  ng: '코 울림 받침 "응(ŋ)"!',
  nk: '콧소리 "응(ŋ)+크(k)"!',
  ee: '긴 "이~(iː)" 소리!',
  ea: '긴 "이~(iː)" 소리!',
  ai: '긴 "에이(eɪ)"!',
  ay: '긴 "에이(eɪ)"!',
  oa: '긴 "오우(oʊ)"!',
  ow: 'snow는 긴 "오우(oʊ)", cow는 "아우(aʊ)"!',
  oi: '이어서 "오이(ɔɪ)" 소리!',
  oy: '이어서 "오이(ɔɪ)" 소리!',
  ou: '크게 모아 "아우(aʊ)"!',
  oo_long: '쭉 내밀어 긴 "우~(uː)"!',
  oo_short: '힘 빼고 짧은 "우(ʊ)"!',
  ar: '혀 말아 "아르(ɑːɹ)"!',
  or: '혀 말아 "오르(ɔːɹ)"!',
  ir: '혀 말아 "어르(ɝ)"!',
  ur: '혀 말아 "어르(ɝ)"!'
};

/**
 * Returns a concise parent-friendly 1-line pronunciation coaching tip (8-75 chars).
 */
export function getPronunciationTipForCard(card) {
  if (!card) return '소리 규칙에 맞춰 앞소리와 뒷소리를 자연스럽게 이어 읽어 보세요.';
  const rime = RIME_BY_ID[card.rimeId];
  const vowel = rime?.vowel || 'a';

  if (vowel === 'u_e') {
    const uTip = card.ipa && card.ipa.includes('juː')
      ? '끝 e는 무음! 앞 u가 "유~(juː)"로 길게 소리 나요.'
      : '끝 e는 무음! 앞 u가 "우~(uː)"로 길게 소리 나요.';
    return uTip;
  }

  const onsetCue = ONSET_SHORT_CUES[card.onsetId];
  if (onsetCue && COMPACT_VOWEL_CORE[vowel]) {
    return `${onsetCue}${COMPACT_VOWEL_CORE[vowel]}`;
  }

  return VOWEL_TIPS[vowel] || '앞소리와 뒷소리를 끊기지 않게 미끄러지듯 이어 읽어 보세요.';
}

/**
 * Sources of the guide (the last tab lists them). `ref(n)` numbers a statement in the text.
 */
const REFS = Object.freeze([
  { n: 1, label: 'Ehri, L. C., Nunes, S. R., Stahl, S. A., & Willows, D. M. (2001). Systematic phonics instruction helps students learn to read: Evidence from the National Reading Panel\'s meta-analysis. Review of Educational Research, 71(3), 393–447.', url: 'https://journals.sagepub.com/doi/10.3102/00346543071003393' },
  { n: 2, label: 'Castles, A., Rastle, K., & Nation, K. (2018). Ending the reading wars: Reading acquisition from novice to expert. Psychological Science in the Public Interest, 19(1), 5–51.', url: 'https://doi.org/10.1177/1529100618772271' },
  { n: 3, label: 'Ehri, L. (2023). Phases of development in learning to read and spell words. American Educator (가을호).', url: 'https://www.aft.org/ae/fall2023/ehri' },
  { n: 4, label: 'UFLI Foundations — Scope & Sequence At-a-Glance (University of Florida Literacy Institute).', url: 'https://ufli.education.ufl.edu/foundations/printable-resources' },
  { n: 5, label: 'Read Write Inc. Phonics: 부모 가이드 (Oxford Owl) — 소리는 "mmm"처럼 순수하게 내기.', url: 'https://home.oxfordowl.co.uk/reading/reading-schemes-oxford-levels/read-write-inc-phonics-guide' },
  { n: 6, label: 'Shin, D.-J. (2026). English vowel perception hierarchy of Korean learners: Effects of residential context. 말소리와 음성과학, 18(2), 1–12.', url: 'https://www.eksss.org/archive/view_article?pid=pss-18-2-1' },
  { n: 7, label: 'Shin, D. J., & Iverson, P. (2014). An experimental study of vowel epenthesis among Korean learners of English. Phonetics and Speech Sciences, 6(2), 163–174.', url: 'https://koreascience.kr/article/JAKO201420947476109.page' },
  { n: 8, label: '영국 교육부(DfE) (2024). Phonics screening check: information for parents — 가짜 단어(pseudo-words)로 소리 규칙 확인.', url: 'https://www.gov.uk/government/publications/phonics-screening-check-information-for-parents/phonics-screening-check-2024-information-for-parents-text-only-version' },
  { n: 9, label: 'British Council TeachingEnglish — "Schwa": 힘이 없는 음절의 모음 /ə/.', url: 'https://www.teachingenglish.org.uk/article/schwa' },
  { n: 10, label: 'American Academy of Pediatrics (HealthyChildren.org) — Kids & screen time: the 5 C\'s of media guidance.', url: 'https://www.healthychildren.org/English/family-life/Media/Pages/kids-and-screen-time-how-to-use-the-5-cs-of-media-guidance.aspx' }
]);

/**
 * Parent guide, six tabs. The first is how to use the app (what each kind of reading is for, what "차례대로"
 * means, what every button does) — the app's owner could not find these in the app (2026-12-01), so 📖 opens
 * there and ⚙️ has a button for it. The other five are the phonics guide, with audio examples that play the
 * app's own sounds.
 * Each section: heading · body (1–3 sentences) · points (what to do) · tip (one concrete tip) · examples.
 * Statements that rest on research carry their source in brackets, e.g. [1]; the last tab lists them.
 */
export const PHONICS_GUIDE_TABS = Object.freeze([
  {
    id: 'usage',
    label: '사용법',
    shortLabel: '사용법',
    intro: '이 탭은 앱 사용법입니다: 놀이가 어떻게 되어 있고, 버튼이 무엇을 하는지, "차례대로"와 "무작위"가 무슨 뜻인지. 먼저 말 뜻부터 — "칸"은 한 낱말을 이루는 조각이에요. 한 칸 단어(bam)는 앞소리 칸 b와 뒷소리 칸 am, 두 조각으로 되어 있어요. 두 칸 단어(napkin)는 nap · kin 두 칸이고, 한 칸이 한 음절이에요. "덱"은 지금 읽고 있는 낱말 목록이에요. 단계별 발음 지도는 다음 탭(핵심 원칙 · 1~4단계)에 있어요.',
    sections: [
      {
        heading: '1. 놀이의 전체 그림',
        body: '놀이는 읽기와 소리 퀴즈(🎧) 두 가지이고, 왼쪽 위 버튼 하나로 바꿉니다. 읽기에는 방식이 세 가지 있어서 각각 하는 일이 다릅니다.',
        points: [
          '⚙️ 설정에서 아이가 배운 소리(단계)를 먼저 골라요. 한 칸 카드와 가짜 낱말 기차(소리 고정 두·세 칸 · 몬스터 기차)는 켜진 소리로만 만들어지고, 진짜 낱말 기차는 배운 소리로 된 낱말이 먼저 나와요.',
          '📌 소리 고정: 한 소리를 고정하고 다른 쪽 소리를 바꿔 가며 읽어요. 한 소리를 집중해서 연습하는 놀이입니다.',
          '🔀 섞어 읽기: 여러 소리가 섞인 카드(한 칸)나 진짜 낱말 기차(두·세 칸)로 배운 것을 섞어 읽어요. 복습하는 놀이입니다.',
          '👾 몬스터 기차: 뜻이 없는 가짜 낱말을 소리만으로 읽어요. 소리로 읽을 수 있는지 확인하는 놀이입니다.',
          '🎧 소리 퀴즈: 소리를 듣고 빠진 소리(한 칸)나 칸 순서(두·세 칸)를 맞혀요.'
        ],
        tip: '한 칸 소리 고정 목록의 카드에 모두 ⭐를 누르면 축하 화면이 뜨고, 거기서 "섞어 읽기 전이 확인(5문제)"로 바로 넘어갈 수 있어요.'
      },
      {
        heading: '2. 소리 고정 · 섞어 읽기 · 몬스터 기차: 무엇이 다른가요',
        body: '두·세 칸 기차에는 두 가지가 있어요. 진짜 낱말을 실은 기차와 가짜 낱말을 실은 기차(몬스터 기차)입니다. 소리 고정의 두·세 칸 기차도 가짜 낱말 기차예요.',
        points: [
          '소리 고정 · 한 칸: 한쪽만 고정하고 다른 쪽을 바꿔요. 뒷소리 -am을 고정하면 bam, cam, dam … / 앞소리 b를 고정하면 bam, bap, ban …',
          '소리 고정 · 두·세 칸 (고정 기차): 가짜 낱말 기차예요. 고정한 칸에는 같은 뒷소리 가족의 칸(nap · tap · cap …)이 들어가고 나머지 칸은 바뀌어요. ⭐·📌과 🔊·🐌은 없어요. "다음"을 누르면 새 기차가 와요.',
          '섞어 읽기 · 한 칸: 고정된 소리 없이 여러 소리가 섞인 카드가 끝없이 이어져요.',
          '섞어 읽기 · 두·세 칸 (진짜 낱말 기차): 뜻이 있는 진짜 낱말(napkin, sunset …)을 칸마다 끊어 읽고 합쳐요. ⭐를 모으면 축하 화면이 떠요.',
          '몬스터 기차 · 두·세 칸: 고정 없이 가짜 낱말을 실어요. ⭐·📌과 🔊·🐌은 없고 읽기만 해요.',
          '가짜 낱말은 우연히 뜻이 있는 낱말(욕설 포함)이 되지 않도록 걸러서 만들어요.'
        ],
        tip: '몬스터 기차를 진짜 낱말 기차와 따로 둔 이유: 진짜 낱말은 모양이나 뜻을 기억해서 읽은 척할 수 있지만, 가짜 낱말은 소리를 합치지 않으면 읽을 수 없어요. 그래서 "소리 규칙으로 읽을 수 있는가"를 확인하는 데 쓰입니다. 영국의 파닉스 검사도 이렇게 가짜 낱말을 씁니다 [8] (출처 목록은 마지막 탭에).'
      },
      {
        heading: '3. "차례대로"와 "🔀 무작위": 무슨 뜻인가요',
        body: '섞어 읽기 화면 윗줄의 [차례대로 | 🔀 무작위]는 카드(한 칸) 또는 낱말(두·세 칸)이 나오는 순서를 정합니다. 한 칸과 두·세 칸은 각각 따로 저장돼요. 한 칸에서는 바꾼 뒤 지금 목록에 있는 카드는 그대로이고, 다음 카드부터 새 순서로 나와요.',
        points: [
          '한 칸 · 차례대로: 소리 가족 하나씩 차례로 나와요. -am 가족(bam, cam, dam …)을 다 읽으면 -ap 가족, 그 다음 -an … (단계 목록 순서). 끝에 닿으면 처음부터 다시.',
          '한 칸 · 무작위 (기본): 가족 구분 없이 섞여서 나와요.',
          '두·세 칸 · 차례대로 (기본): 낱말 목록 순서예요. 필요한 소리 단원이 모두 켜진 진짜 낱말이 먼저(napkin, picnic, zigzag …), 아직 안 배운 소리가 든 낱말은 그 뒤에.',
          '두·세 칸 · 무작위: 아직 안 배운 소리가 든 낱말까지 전부 섞여 나와요(전체 복습용).'
        ],
        tip: '"차례대로 = 정해진 순서(소리 가족 · 낱말 목록 순)", "무작위 = 섞기"로 기억하면 됩니다.'
      },
      {
        heading: '4. 한 칸 단어에서 고정하지 않은 쪽의 순서를 섞으려면',
        body: '소리 고정(한 칸) 화면 윗줄의 소리 단추([-am ▾])를 누르면 소리 목록이 열리고, 그 오른쪽 위에 [차례대로 | 🔀 무작위]가 있어요. 이것은 소리 고정의 카드 순서입니다.',
        points: [
          '뒷소리 -am을 고정하고 🔀 무작위를 누르면: -am은 그대로이고, 앞소리가 c, f, z, k, b, t …처럼 섞인 순서로 나와요.',
          '첫 칸 고정(앞 소리 고정)에서는 반대로 뒷소리가 섞여요.',
          '차례대로: 앞소리는 b, c, d, f, g, h …(목록 순서), 뒷소리는 -am, -ap, -an, -at …(단계 목록 순서)로 나와요.',
          '섞어 읽기 화면의 [차례대로 | 무작위]와는 따로 저장됩니다.'
        ],
        tip: '소리 단추는 고정할 소리를 바꾸는 곳이기도 해요. 목록에서 다른 소리를 누르면 그 소리가 고정됩니다.'
      },
      {
        heading: '5. 윗줄 버튼: 무엇을 누르면 무엇이 달라지나요',
        points: [
          '왼쪽 위 [🎧 퀴즈] / [📖 읽기]: 읽기와 소리 퀴즈를 바꿔요. 버튼에 쓰인 곳으로 가요.',
          '[한 칸 | 두 칸 | 세 칸]: 한 낱말의 칸 수예요. 몬스터 기차에는 한 칸이 없어요. 소리 고정과 섞어 읽기는 각자 마지막에 쓴 칸 수를 기억해요.',
          '[📌 소리 고정 | 🔀 섞어 읽기 | 👾 몬스터 기차]: 읽기 방식이에요.',
          '소리 고정의 [첫 칸 | 둘째 칸 | 셋째 칸]: 낱말의 몇 번째 조각을 고정할지예요. 한 칸 단어에서 첫 칸 = 앞소리 칸 고정, 둘째 칸 = 뒷소리 칸 고정. 셋째 칸은 세 칸 단어에서만 켜져요.',
          '소리 고정의 [-am ▾]: 고정할 소리를 고르는 목록이에요. 한 칸 단어에서는 카드 순서도 여기서 정해요(4번 참고).',
          '섞어 읽기의 [차례대로 | 🔀 무작위]: 카드·낱말의 순서예요(3번 참고).',
          '⭐ 12: 지금까지 ⭐ 표시한 카드의 수예요. 📖: 이 안내와 발음 가이드. ⚙️: 설정.'
        ]
      },
      {
        heading: '6. 카드와 아래쪽 버튼',
        points: [
          '카드 칸을 누르면 그 칸의 소리만 들려요. 앞소리 칸 b는 글자 이름 "비"가 아니라 소리 /b/, 뒷소리 칸 am은 소리 /æm/이에요. 기차도 칸을 누르면 그 칸의 소리만 들려요.',
          '🔊: 앞소리와 뒷소리를 이어서(합쳐서) 들려줘요. 🐌: 같은 소리를 천천히 들려줘요. 둘 다 가짜 낱말 기차에는 없어요.',
          '👀: 뜻을 보여 줘요(낱말 소리는 나지 않고 버튼 효과음만 나요). 진짜 낱말은 그림과 한국어 뜻, 몬스터 낱말과 가짜 낱말 기차는 몬스터 그림과 별명이 나와요.',
          '⭐ 읽었어요: 별을 남기고 다음 카드로 넘어가요. 한 번 더 누르면 취소돼요. 목록의 남은 카드에 모두 ⭐를 채우면 축하 화면이 떠요.',
          '📌 다시: 다시 읽고 싶은 카드에 표시해요. 표시가 생기면 목록 옆에 [📌 n장 · 모아보기] 단추가 나타나요(진짜 낱말 기차에서는 "n개"). 누르면 다음·이전·⭐가 📌 카드 사이만 다니고 단추는 [📌 n장 · 전체 보기]로 바뀌어요. 다시 누르면 전체 목록으로 돌아와요.',
          '아래 작은 글자 목록(b c d f …): 이 목록의 카드들이에요. 하나를 누르면 그 카드로 가요. ⭐·📌 표시도 함께 보여요.',
          '[‹ 이전] [다음 ›]: 한 칸씩 앞뒤로 가요. 몬스터 기차·고정 기차처럼 목록이 없는 화면에서는 다음 = 새 기차, 이전 = 방금 본 기차예요.'
        ],
        tip: '한 칸 소리 고정의 카드에 모두 ⭐를 누르면 축하 화면: [섞어 읽기 전이 확인(5문제)] [다음 뒤 소리(앞 소리) 도전하기] [이 덱 한 번 더 연습]. 전이 확인을 다 풀면 [새 5문제 더 풀기]. 진짜 낱말 기차를 다 읽으면 [3음절 기차 도전하기] 또는 [소리 퀴즈 도전하기].'
      },
      {
        heading: '7. 소리 퀴즈 (🎧)',
        points: [
          '🔊 문제 소리 듣기 / 🐌 천천히 듣기: 문제 낱말의 소리를 들려줘요.',
          '한 칸: [앞 소리 찾기 | 뒷소리 찾기 | 앞뒤 번갈아]로 문제 유형을 골라요. 빈칸에 들어갈 소리를 보기에서 골라요.',
          '두·세 칸: 들려주는 낱말을 듣고 기차 칸을 순서대로 눌러 끼워요. [↩️]로 끼운 칸을 모두 비울 수 있고, 모르면 [⏭️ 다른 문제]로 넘어갈 수 있어요.',
          '한 칸 문제는 맞히기 전에는 다음 문제로 넘어갈 수 없어요.',
          '맞힌 뒤에는 칸을 눌러 그 소리만 다시 들을 수 있어요. 윗줄의 🔥 n연속 · 🏆 n정답은 점수예요.',
          '윗줄의 [한 칸 | 두 칸 | 세 칸]: 정답 낱말의 칸 수예요.'
        ]
      },
      {
        heading: '8. ⚙️ 설정',
        points: [
          '맨 위의 📖 단추: 이 페이지를 다시 열어요.',
          '📚 학습 단계 빠른 선택: 배운 소리의 범위를 한 번에 골라요(입문 추천 → 1단계 전체 → … → 전체 단계).',
          '🧩 앞소리 & 단원 선택: 켤 소리를 하나씩 고르고, 최소 한 개의 뒷소리는 켜져 있어야 해요.',
          '🔤 표시 및 단어 필터: 대/소문자, 단어 종류(모두 · 진짜만 · 몬스터만), 카드 묶음 범위(꽉 찬 연습 = 규칙대로 읽는 "소리 연습 낱말"까지 포함, 엄격 = 진짜 낱말과 몬스터 낱말만), 부모용 한 줄 팁, 버튼 효과음.',
          '🎙️ 오디오: 준비된 소리의 수와 부모용 미리듣기(단어 소리가 없을 때만 기기 음성으로 들려줘요).',
          '🗑️ 기록 관리: "지금 보는 목록만 처음부터"(📌·⭐ 표시 지우기 — 한 칸 소리 고정과 진짜 낱말 기차에서만 켜져요) / 별 · 점수 · 배지 · 표시 전부 초기화.'
        ]
      }
    ]
  },
  {
    id: 'basics',
    label: '핵심 원칙',
    shortLabel: '핵심 원칙',
    intro: '이 앱은 글자 소리를 조금 안 아이가 소리를 합쳐 단어로 읽기(블렌딩)를 연습하는 교구입니다. 글자 소리 가르치기, 받아쓰기, 책 읽기, 이해는 부모님이 함께 채워 주세요 — 파닉스는 읽기의 기초이지만 그것만으로 충분하지 않습니다 [2].',
    sections: [
      {
        heading: '1. 아이가 지금 어느 단계인가',
        body: '읽기 발달은 네 단계를 지납니다 [3]. 글자를 모르고 모양·그림으로 맞히는 단계 → 글자 소리를 일부 아는 단계 → 글자와 소리를 모두 연결해 소리 내어 읽는 단계 → 자주 보는 묶음과 음절을 하나처럼 읽는 단계. 이 앱은 세 번째 단계를 훈련하고 네 번째 단계로 넘어가도록 돕습니다.',
        points: [
          '세 번째 단계로 가려면 주요 글자-소리를 알고, 들리는 소리를 쪼개 알아듣고, 소리를 합칠 수 있어야 합니다 [3].',
          '아이가 글자 소리를 아직 다 모른다면 앱보다 먼저 글자 소리를 가르치세요(글자 이름이 아니라 소리로).',
          '말하기·어휘·읽어 주기는 계속 함께: 아이가 아는 단어가 많을수록 읽은 단어를 저장하기 쉽습니다 [3].'
        ],
        tip: '한 단어의 첫 소리를 바꿔 새 단어를 만드는 놀이(cat → bat → hat)가 이 단계에 좋습니다 [3].',
        examples: [
          { label: 'cat', sub: '첫 소리를 바꾸면', audioKey: 'word:cat' },
          { label: 'bat', sub: 'c → b', audioKey: 'word:bat' },
          { label: 'hat', sub: 'b → h', audioKey: 'word:hat' }
        ]
      },
      {
        heading: '2. 소리는 순수하게 — 자음 뒤에 "으"를 붙이지 않기',
        body: 'm은 "므"가 아니라 "mmm", b는 "버"가 아니라 입술을 떼는 짧은 공기 소리입니다. 자음마다 모음이 붙으면 아이는 실제보다 많은 소리를 듣게 되어 합치기가 어려워집니다. 소리를 순수하게 내는 것이 블렌딩을 배울 때 특히 중요합니다 [5].',
        points: [
          '길게 늘일 수 있는 소리(m, s, f, l, r, n, v, z): 그 소리만 "mmm~"처럼 늘어뜨리기.',
          '짧게 터뜨리는 소리(b, d, g, k, p, t): 입술·혀를 떼는 순간의 짧은 소리만 — "버·드·커"가 아니에요.',
          '파열음(b, d, g, k, p, t)은 합성음에 "으"가 섞여 들릴 수 있어, 앞소리 카드보다 부모님이 직접 짧게 들려 주는 쪽이 정확합니다. 합쳐서 듣기(🔊)의 단어 소리를 먼저 듣고 따라 하게 해 보세요.'
        ],
        tip: '아이가 "버+암"이라고 하면 "버는 빼고, 입술을 떼자마자 암으로 미끄러지듯 붙여 보자"고 말해 주세요.',
        examples: [
          { label: 'm', sub: 'mmm (순수한 소리)', audioKey: 'onset:m' },
          { label: 's', sub: 'sss (길게 바람)', audioKey: 'onset:s' },
          { label: 'f', sub: 'fff (아랫입술 스치기)', audioKey: 'onset:f' },
          { label: 'bam', sub: 'b + am 합친 소리', audioKey: 'word:bam' }
        ]
      },
      {
        heading: '3. 블렌딩: 소리를 합쳐 단어로 읽기',
        body: '앞소리와 뒷소리 두 조각으로 시작해 아이가 익숙해지면 글자-소리 하나하나(s·t·o·p)로 쪼개 읽는 것으로 넘어가세요. 작은 단위로만 가르치는 방법과 큰 묶음(앞소리·뒷소리)을 함께 쓰는 방법의 효과는 큰 차이가 없다는 것이 미국 국립독서위원회 메타분석의 결과입니다 [1].',
        points: [
          '① 부모님이 순수한 소리로 천천히 들려 주기 → ② 아이와 함께 소리 말하기 → ③ 소리를 끊기지 않게 이어 붙이기.',
          '지속음(m, s, f…)은 늘어뜨리며 다음 소리에 붙이고, 파열음(b, t, k…)은 짧게 터뜨린 뒤 바로 다음 소리로.',
          '아이가 먼저 읽고 🔊로 확인하는 순서를 지키면 눈치로 외워 읽는 습관을 막을 수 있습니다.',
          '한 번에 고칠 것은 하나만. 틀린 소리를 짧게 들려 주고 다시 시작하게 하세요.'
        ],
        tip: '몇 번을 해도 안 되면 그 소리로 그만두고 다음 날 다시 하세요.',
        examples: [
          { label: '-at', sub: '뒷소리 at', audioKey: 'rime:at' },
          { label: 'cat', sub: 'c + at', audioKey: 'word:cat' },
          { label: 'stop', sub: 'st + op (묶음 자음)', audioKey: 'word:stop' }
        ]
      },
      {
        heading: '4. 한국 아이가 특히 헷갈리는 소리',
        body: '한국어에는 없거나 하나로 합쳐진 영어 소리가 있어 한국 아이들은 그 소리를 구별하기 어려워합니다. 한국 학습자를 대상으로 한 연구에서는 뒤쪽 모음 /ʌ/(cup), /ɔ/(bought), /ɑ/, /ɒ/(bot)이 가장 어렵고, /i/와 /ɪ/(beat–bit)를 서로 혼동했습니다 [6].',
        points: [
          '단모음 a(/æ/)와 e(/ɛ/): ㅐ·ㅔ가 하나로 합쳐진 한국어에서는 둘이 같은 소리로 들리기 쉽습니다. 입 벌림으로 구별해서 가르치세요(a는 턱을 크게).',
          '받침 뒤에 "으"를 붙이지 않기: cat은 "캣"("캐트" ✕), park은 r 소리까지 살린 뒤 k로만 닫기("파쿠" ✕). 끝자음 뒤에 모음을 덧붙이는 버릇은 한국어 화자에게 자주 보고됩니다 [7].',
          '한국어와 다른 소리 f, v, th(ㅅ·ㅌ이 아님), r과 l(ㄹ과 다른 소리): 입 모양을 보여 주고 소리만 반복하기.',
          '소리의 길이: 짧은 모음은 짧게, 긴 모음은 길게 — 매직e와 모음 팀 단계에서 힘이 납니다.'
        ],
        tip: '모음은 거울 앞에서 입 모양을 보며 따라 하게 하세요. 부모님이 먼저 과장되게 보여 주는 것이 효과적입니다.',
        examples: [
          { label: 'cat', sub: 'a /æ/ — 턱을 크게', audioKey: 'word:cat' },
          { label: 'pen', sub: 'e /ɛ/ — 입을 작게', audioKey: 'word:pen' },
          { label: 'cup', sub: 'u /ʌ/ — 힘 뺀 어', audioKey: 'word:cup' },
          { label: 'hot', sub: 'o /ɑ/ — 열린 아', audioKey: 'word:hot' }
        ]
      },
      {
        heading: '5. 함께 쓰는 법',
        body: '앱을 아이에게 맡기지 말고 옆에서 짧게 함께 쓰는 것이 좋습니다. 미국소아과학회는 질 좋은 콘텐츠를 고르고, 미디어가 잠·놀이·가족 시간을 밀어내지 않게 하고, 아이와 미디어에 대해 대화할 것을 권합니다 [10].',
        points: [
          '아이가 지루해하기 전에 짧게 끝내기.',
          '먼저 읽기 → 🔊로 확인 → 맞으면 👀로 뜻 보기. 이 순서가 소리로 읽는 힘을 길러 줍니다.',
          '읽은 카드는 ⭐, 다시 볼 카드는 📌 — 아이 스스로 누르게 하되 억으로 누르게 하지 않기.',
          '몬스터 단어(뜻이 없는 소리 조합)는 외운 단어가 아니라 소리 규칙으로 읽는지 확인하는 용도입니다. 영국의 학교 검사에서도 같은 이유로 가짜 단어를 씁니다 [8].'
        ],
        tip: '아이가 뜻으로 맞히려 하면 "글자를 보고 소리로 읽어 보자"라고만 말하고, 정말 답답해하면 첫 소리를 들려 주세요.',
        examples: [
          { label: 'zam', sub: '몬스터 단어 (소리로 읽기)', audioKey: 'word:zam' },
          { label: 'ham', sub: '진짜 단어 (햄)', audioKey: 'word:ham' }
        ]
      }
    ]
  },
  {
    id: 'stage1',
    label: '1단계 단모음',
    shortLabel: '1단계 단모음',
    intro: '짧은 모음 a, e, i, o, u는 한국어 모음과 가장 달라서, 소리를 짧게 유지하고 입 모양으로 구별하는 것이 핵심입니다. 이 단계의 뒷소리에는 받침이 들어 있습니다(-at, -am, -in).',
    sections: [
      {
        heading: 'a(애)와 e(에) — 턱의 크기',
        body: '단모음 a(/æ/)는 아래턱을 넉넉히 내려 밝고 크게, 단모음 e(/ɛ/)는 입을 가볍게만 열어 짧게 발음합니다. 한국어에서는 둘이 비슷하게 들리지만 입 벌림이 다릅니다.',
        tip: '거울 놀이: ham은 손가락 두 개가 들어갈 만큼 입을 크게, pen은 손가락 하나 정도로 작게.',
        examples: [
          { label: 'ham', sub: 'a /æ/ 크게 애', audioKey: 'word:ham' },
          { label: 'cat', sub: 'a /æ/ 크게 애', audioKey: 'word:cat' },
          { label: 'pen', sub: 'e /ɛ/ 작게 에', audioKey: 'word:pen' },
          { label: 'bed', sub: 'e /ɛ/ 작게 에', audioKey: 'word:bed' }
        ]
      },
      {
        heading: 'i · o · u — 한국어와 다른 세 소리',
        body: 'i(/ɪ/)는 한국어 "이"보다 힘을 빼고 짧게, o(/ɑ/)는 입을 크게 열어 "아", u(/ʌ/)는 "우"가 아니라 힘 뺀 짧은 "어"입니다. 한국 학습자에게는 이 가운데 u(/ʌ/)와 o(/ɑ/)가 특히 어려운 것으로 나타났습니다 [6].',
        tip: '한국어식으로 dog를 "도그", cup을 "컵", pig를 길게 "피~그"로 읽지 않도록 🔊의 소리를 먼저 듣고 따라 하게 하세요.',
        examples: [
          { label: 'pig', sub: 'i /ɪ/ 짧은 이', audioKey: 'word:pig' },
          { label: 'kid', sub: 'i /ɪ/ 짧은 이', audioKey: 'word:kid' },
          { label: 'hot', sub: 'o /ɑ/ 열린 아', audioKey: 'word:hot' },
          { label: 'dog', sub: 'o /ɑ/ 열린 아', audioKey: 'word:dog' },
          { label: 'sun', sub: 'u /ʌ/ 힘 뺀 어', audioKey: 'word:sun' },
          { label: 'cup', sub: 'u /ʌ/ 힘 뺀 어', audioKey: 'word:cup' }
        ]
      },
      {
        heading: '받침까지 한 덩어리로 — 끝소리 살리기',
        body: '이 앱의 뒷소리(-at, -am, -in)는 받침 소리까지 들어 있습니다. cat을 "캐"까지만 읽고 t를 흘리거나, 반대로 받침 뒤에 "으"를 붙여 "캐트으"라고 하면 안 됩니다 [7]. 받침은 혀나 입술을 대기만 하고 짧게 닫습니다.',
        points: [
          '-at: 혀끝을 윗니 뒤에 대고 막기 (c + at → cat)',
          '-am: 입술을 다물고 끝내기 (h + am → ham)',
          '-in: 혀끝을 대고 코로 울리며 끝내기 (f + in → fin)'
        ],
        tip: '아이가 받침을 흘리면 마지막 소리만 다시 들려 주고("t!") 단어를 다시 읽게 하세요.',
        examples: [
          { label: '-at', sub: '받침 t까지', audioKey: 'rime:at' },
          { label: '-am', sub: '받침 m까지', audioKey: 'rime:am' },
          { label: '-in', sub: '받침 n까지', audioKey: 'rime:in' },
          { label: 'fin', sub: 'f + in', audioKey: 'word:fin' }
        ]
      }
    ]
  },
  {
    id: 'stage2',
    label: '2단계 매직e',
    shortLabel: '2단계 매직e',
    intro: '단어 끝에 조용히 붙는 e는 소리를 내지 않고 앞 모음을 알파벳 이름 소리로 길게 만듭니다(cap → cape). 소리의 길이가 달라지는 단계이므로 앞에 오는 모음을 충분히 길게 들려 주세요.',
    sections: [
      {
        heading: '짧은 소리 → 긴 소리',
        body: 'cap과 cape, kit과 kite, hop과 hope은 글자 하나만 다르고 소리가 완전히 달라집니다. 짝지어 번갈아 들려 주면 아이가 규칙을 발견합니다.',
        points: [
          'a → a_e /eɪ/ (cap → cape)',
          'i → i_e /aɪ/ (kit → kite)',
          'o → o_e /oʊ/ (hop → hope)',
          'u → u_e /juː/ 또는 /uː/ (cub → cube)'
        ],
        tip: '끝 e를 손으로 가렸다 보였다 하며 "e가 없으면? 있으면?" 하고 물어보세요.',
        examples: [
          { label: 'cap', sub: '단모음 /æ/', audioKey: 'word:cap' },
          { label: 'cape', sub: '매직e /eɪ/', audioKey: 'word:cape' },
          { label: 'kit', sub: '단모음 /ɪ/', audioKey: 'word:kit' },
          { label: 'kite', sub: '매직e /aɪ/', audioKey: 'word:kite' },
          { label: 'hop', sub: '단모음 /ɑ/', audioKey: 'word:hop' },
          { label: 'hope', sub: '매직e /oʊ/', audioKey: 'word:hope' }
        ]
      },
      {
        heading: 'u_e의 두 가지 소리와 규칙에 어긋나는 단어들',
        body: 'cube, cute는 "유~(/juː/)", tube, flute는 "우~(/uː/)"로 읽습니다. have, give, come처럼 규칙대로 읽지 않는 자주 쓰는 단어들은 이 앱의 연습 목록에 넣지 않았습니다. 이런 단어는 통째로 외우게 하지 말고 규칙대로 읽히는 부분과 다르게 읽히는 부분을 짚어 주세요.',
        points: [
          'c나 g 뒤에 e, i가 오면 소리가 부드러워지는 규칙(city, gem)도 이 앱에는 없습니다 — 책에서 만나면 따로 알려 주세요.',
          '이 앱은 사이트워드(자주 쓰는 단어)를 가르치는 활동은 없습니다. 책을 읽으며 만난 단어로 짧게 짚어 주세요.'
        ],
        tip: '규칙에 어긋나는 단어는 "여기는 이렇게 읽어"라고 짧게 알려 주고 넘어가세요.',
        examples: [
          { label: 'cub', sub: '단모음 /ʌ/', audioKey: 'word:cub' },
          { label: 'cube', sub: '매직e /juː/', audioKey: 'word:cube' },
          { label: 'tube', sub: '매직e /uː/', audioKey: 'word:tube' }
        ]
      },
      {
        heading: '매직e보다 먼저 둘 수 있는 것: 묶음 자음',
        body: '널리 쓰이는 지도 순서(UFLI Foundations)는 묶음 자음·두 글자 소리(bl, st, sh, ch…)를 매직e보다 먼저 가르칩니다 [4]. 이 앱은 매직e를 2단계에 두었고, 묶음 자음·두 글자 소리 카드는 설정에서 "묶음 자음"을 켜면 1~4단계 낱말에 섞여 나옵니다. 묶음을 먼저 익히게 하려면 그것을 켠 뒤 소리 고정에서 "첫 칸"을 고정하고 고정 소리로 st, bl 같은 묶음을 골라 주세요 — 그 소리로 시작하는 낱말만 모입니다.',
        tip: '순서는 아이에 따라 바꿔도 됩니다. 한 가지 소리를 정확히 읽은 뒤 다음으로 넘어가는 것이 중요합니다.',
        examples: [
          { label: 'stop', sub: 'st + op (묶음 자음)', audioKey: 'word:stop' },
          { label: 'frog', sub: 'fr + og (묶음 자음)', audioKey: 'word:frog' },
          { label: 'clap', sub: 'cl + ap (묶음 자음)', audioKey: 'word:clap' },
          { label: 'ship', sub: 'sh + ip (두 글자 소리)', audioKey: 'word:ship' }
        ]
      }
    ]
  },
  {
    id: 'stage3',
    label: '3단계 묶음·두 글자',
    shortLabel: '3단계 묶음·두 글자',
    intro: '글자 두 개가 나란히 올 때, 두 소리가 모두 살아 있는 것(묶음 자음: bl, fr, st)과 두 글자가 한 소리를 내는 것(두 글자 소리: sh, ch, th, ng)을 구별합니다. 묶음 자음은 설정에서 켤 수 있습니다.',
    sections: [
      {
        heading: '묶음 자음(Blends)과 두 글자 소리(Digraphs)',
        body: 'clap의 cl은 "ㅋ"과 "ㄹ" 두 소리가 순서대로 살아 있고, frog의 fr은 f 바로 뒤에 r이 이어집니다. 반면 sh, ch, th는 두 글자가 한 팀이 되어 새로운 소리 하나를 냅니다. qu는 /k/와 /w/ 두 소리가 이어지는 것이라 묶음 자음처럼 가르칩니다.',
        points: [
          'sh(쉬) · ch(치) · wh(/w/)',
          'th: 혀끝을 앞니 사이에 살짝 대고 바람 — "ㅅ"이나 "ㅌ"이 아님',
          'qu: /kw/ "쿼" — 모음을 붙이지 않기'
        ],
        tip: 'th는 혀끝을 살짝 내밀고 바람을 내보내게 하세요. "스"나 "트"로 들리면 혀끝이 안 보이는 것입니다.',
        examples: [
          { label: 'clap', sub: '묶음 자음 cl', audioKey: 'word:clap' },
          { label: 'frog', sub: '묶음 자음 fr', audioKey: 'word:frog' },
          { label: 'stop', sub: '묶음 자음 st', audioKey: 'word:stop' },
          { label: 'ship', sub: '두 글자 소리 sh', audioKey: 'word:ship' },
          { label: 'chip', sub: '두 글자 소리 ch', audioKey: 'word:chip' },
          { label: 'thin', sub: '두 글자 소리 th', audioKey: 'word:thin' },
          { label: 'quit', sub: 'qu /kw/', audioKey: 'word:quit' }
        ]
      },
      {
        heading: '코로 끝나는 소리 -ng, -nk',
        body: '-ng는 코로 울리는 "응(ŋ)"으로 끝나고, -nk는 "응" 뒤에 k가 살짝 붙습니다. 한국어 받침 "ㅇ"과 비슷하지만 더 길게 울립니다.',
        tip: 'pink를 "핑ㅋ"처럼 코 소리가 살아 있게 k로 넘어가게 읽어 주세요. "핑크"처럼 ㅡ를 넣지 않습니다.',
        examples: [
          { label: 'king', sub: '-ing /ɪŋ/', audioKey: 'word:king' },
          { label: 'sing', sub: '-ing /ɪŋ/', audioKey: 'word:sing' },
          { label: 'pink', sub: '-ink /ɪŋk/', audioKey: 'word:pink' },
          { label: 'bank', sub: '-ank /æŋk/', audioKey: 'word:bank' }
        ]
      },
      {
        heading: '아직 이 앱에 없는 받침 소리',
        body: '짧은 모음 뒤에 자음 두 개가 오는 소리(-ack, -ick, -ock, -uck, -ent, -ist)나 r 뒤에 받침이 오는 소리(-ark, -art, -ork)는 한 칸 카드 단원으로는 아직 없습니다(-ump는 두 칸 낱말 pumpkin에만 있습니다). r이 모음에 붙기만 하는 -orn, -ird, -urn은 4단계에 있습니다. 받침 뭉치가 드는 짧은 단어(milk, park)도 없습니다.',
        points: [
          '종이에 직접 적어 같은 방법으로 연습할 수 있습니다: 앞소리와 뒷소리 두 조각으로 나누고(p + ark), 뒷소리를 통째로 들려 주기.',
          '짧은 모음 + 받침 둘(-st, -mp, -nt)은 소리를 하나씩 정확히 말한 뒤 붙이는 연습부터.'
        ],
        tip: '새로운 받침 소리는 짧은 단어 2~3개로 시작하세요(back·sack, park·dark).',
        examples: [
          { label: '-ing', sub: '코로 끝내기', audioKey: 'rime:ing' },
          { label: '-ink', sub: '코 + 크', audioKey: 'rime:ink' },
          { label: 'think', sub: 'th + ink', audioKey: 'word:think' },
          { label: 'song', sub: 's + ong', audioKey: 'word:song' }
        ]
      }
    ]
  },
  {
    id: 'stage4',
    label: '4단계 모음 팀·긴 단어',
    shortLabel: '4단계 모음 팀·긴 단어',
    intro: '모음 둘이 한 팀이 되는 소리와 r이 이끄는 모음, 그리고 두·세 음절 긴 단어를 끊어 읽는 방법입니다.',
    sections: [
      {
        heading: '모음 팀과 R이 이끄는 모음',
        body: 'ee와 ea는 긴 "이~", ai와 ay는 "에이", oa는 "오우"입니다. oo는 긴 "우~(moon)"과 짧은 "우(book)"로 나뉘고, r이 모음 뒤에 오면 ar, or, ir, ur처럼 모음이 둥글게 바뀝니다.',
        points: [
          'ow는 두 가지 소리가 있습니다: snow는 "오우", cow는 "아우". 이 앱에는 "오우"로 읽는 단어만 있습니다.',
          'ea도 두 가지: sheep은 긴 "이~(iː)", bread는 짧은 "에(ɛ)". 이 앱에는 "이~"로 읽는 단어만 있습니다.',
          'book, look의 oo는 짧은 "우(/ʊ/)"입니다.'
        ],
        tip: '긴 소리는 손으로 길게 그으며, 짧은 소리는 짧게 끊으며 들려 주세요.',
        examples: [
          { label: 'sheep', sub: 'ee /iː/', audioKey: 'word:sheep' },
          { label: 'rain', sub: 'ai /eɪ/', audioKey: 'word:rain' },
          { label: 'boat', sub: 'oa /oʊ/', audioKey: 'word:boat' },
          { label: 'boy', sub: 'oy /ɔɪ/', audioKey: 'word:boy' },
          { label: 'moon', sub: '긴 oo /uː/', audioKey: 'word:moon' },
          { label: 'book', sub: '짧은 oo /ʊ/', audioKey: 'word:book' },
          { label: 'car', sub: 'ar /ɑːɹ/', audioKey: 'word:car' },
          { label: 'bird', sub: 'ir /ɝ/', audioKey: 'word:bird' }
        ]
      },
      {
        heading: '긴 단어: 음절 쪼개기, 강세, 약음',
        body: '긴 단어는 음절 하나씩 떼어 읽은 뒤 한 음절에만 힘을 주어 이어 말합니다. 익숙해진 독자는 자주 나오는 글자 묶음을 음절 단위로 하나처럼 읽습니다 [3]. 힘이 없는 음절의 모음은 흔히 "어(/ə/)"로 줄어드는데, 이것이 영어에서 가장 흔한 모음 소리입니다 [9].',
        points: [
          '한 음절에 힘을 주면 나머지 음절은 힘을 빼고 짧게.',
          'basket의 -ket은 "켓"이 아니라 약한 "컷"에 가깝게.',
          '✅ 스스로 읽기 낱말은 각 칸을 규칙 소리 그대로 읽고(magnet의 net) 전체 소리에서만 모음이 줄어요. ✨ 도전 단어는 칸 소리부터 줄어든 모음으로 들려요.',
          '기차 칸을 하나씩 눌러 소리를 듣고, 🔊으로 전체 소리와 비교하기.'
        ],
        tip: '아이에게 어떤 칸을 세게 읽어야 하는지 먼저 찾게 하세요(👀를 누르면 세게 읽을 칸이 표시됩니다).',
        examples: [
          { label: 'nap-kin', sub: '앞 칸 강세 (2음절)', audioKey: 'multi:napkin' },
          { label: 'pump-kin', sub: '앞 칸 강세 (2음절)', audioKey: 'multi:pumpkin' },
          { label: 'bas-ket', sub: '뒷 칸 약음', audioKey: 'multi:basket' },
          { label: 'fan-tas-tic', sub: '가운데 칸 강세 (3음절)', audioKey: 'multi:fantastic' }
        ]
      },
      {
        heading: '잘 익혔는지 확인하는 방법',
        body: '아이가 그 소리가 든 새로운 단어를 도움 없이, 소리를 듣기 전에 읽어 내면 익힌 것입니다. 몬스터 단어는 외워서 읽을 수 없으므로 소리 규칙을 쓰고 있는지 확인하기에 좋습니다 [8].',
        points: [
          '그 소리가 든 단어 5개를 아이가 먼저 읽게 하기.',
          '틀리면 부모님이 소리를 들려 주고 다음 날 다시 하기.',
          '⭐가 쌓이면 다음 소리로 넘어가기.'
        ],
        tip: '소리를 듣고 따라 읽기만 하는 날과, 아이가 먼저 읽는 날을 번갈아 드세요.',
        examples: [
          { label: 'zam', sub: '몬스터 단어', audioKey: 'word:zam' },
          { label: 'vam', sub: '몬스터 단어', audioKey: 'word:vam' }
        ]
      },
      {
        heading: '참고 자료',
        body: '이 가이드의 대괄호 번호는 아래 자료입니다. 클릭하면 원문으로 연결됩니다.',
        refs: REFS
      }
    ]
  }
]);
