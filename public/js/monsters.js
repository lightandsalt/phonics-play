/**
 * Deterministic cute SVG monster generator for reviewed nonwords (monster words).
 * Each word always renders the same friendly monster character.
 */

const PALETTES = [
  { body: '#8B5CF6', belly: '#DDD6FE', horn: '#F59E0B', name: '보라 꼬마' },
  { body: '#EC4899', belly: '#FBCFE8', horn: '#38BDF8', name: '딸기 젤리' },
  { body: '#06B6D4', belly: '#CFFAFE', horn: '#FBBF24', name: '하늘 방울' },
  { body: '#10B981', belly: '#A7F3D0', horn: '#FB7185', name: '초록 콩콩' },
  { body: '#F97316', belly: '#FED7AA', horn: '#6366F1', name: '귤빛 퐁퐁' },
  { body: '#6366F1', belly: '#C7D2FE', horn: '#34D399', name: '별빛 두두' }
];

const TITLES = [
  '방긋 몬스터',
  '반짝 외계인',
  '말랑 친구',
  '콩콩 몬스터',
  '수수께끼 친구',
  '씩씩 몬스터'
];

function hashWord(word) {
  let h = 2166136261;
  const s = String(word || 'monster').toLowerCase();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function renderEyes(eyeCount, bodyShapeOffsetY) {
  const cy = 50 + bodyShapeOffsetY;
  if (eyeCount === 1) {
    return `
      <circle cx="60" cy="${cy}" r="14" fill="#FFFFFF" />
      <circle cx="60" cy="${cy}" r="7.5" fill="#1E293B" />
      <circle cx="57" cy="${cy - 3}" r="2.8" fill="#FFFFFF" />
    `;
  }
  if (eyeCount === 2) {
    return `
      <circle cx="46" cy="${cy}" r="10.5" fill="#FFFFFF" />
      <circle cx="74" cy="${cy}" r="10.5" fill="#FFFFFF" />
      <circle cx="47" cy="${cy}" r="5.5" fill="#1E293B" />
      <circle cx="73" cy="${cy}" r="5.5" fill="#1E293B" />
      <circle cx="44.5" cy="${cy - 2.5}" r="2.2" fill="#FFFFFF" />
      <circle cx="70.5" cy="${cy - 2.5}" r="2.2" fill="#FFFFFF" />
    `;
  }
  return `
    <circle cx="40" cy="${cy + 2}" r="8.2" fill="#FFFFFF" />
    <circle cx="60" cy="${cy - 5}" r="9.5" fill="#FFFFFF" />
    <circle cx="80" cy="${cy + 2}" r="8.2" fill="#FFFFFF" />
    <circle cx="40.5" cy="${cy + 2}" r="4.2" fill="#1E293B" />
    <circle cx="60" cy="${cy - 5}" r="5" fill="#1E293B" />
    <circle cx="79.5" cy="${cy + 2}" r="4.2" fill="#1E293B" />
    <circle cx="38.5" cy="${cy}" r="1.7" fill="#FFFFFF" />
    <circle cx="57.8" cy="${cy - 7}" r="2" fill="#FFFFFF" />
    <circle cx="77.5" cy="${cy}" r="1.7" fill="#FFFFFF" />
  `;
}

function renderTopper(topperType, hornColor) {
  if (topperType === 0) {
    // Twin curved horns
    return `
      <path d="M36 28 Q26 10 38 14 Q42 18 44 26 Z" fill="${hornColor}" />
      <path d="M84 28 Q94 10 82 14 Q78 18 76 26 Z" fill="${hornColor}" />
    `;
  }
  if (topperType === 1) {
    // Antennae
    return `
      <path d="M60 22 L60 10" stroke="${hornColor}" stroke-width="4" stroke-linecap="round" />
      <circle cx="60" cy="9" r="5.5" fill="${hornColor}" />
    `;
  }
  if (topperType === 2) {
    // Round bear-like ears
    return `
      <circle cx="34" cy="26" r="10" fill="${hornColor}" />
      <circle cx="86" cy="26" r="10" fill="${hornColor}" />
      <circle cx="34" cy="26" r="5" fill="#FFFFFF" opacity="0.45" />
      <circle cx="86" cy="26" r="5" fill="#FFFFFF" opacity="0.45" />
    `;
  }
  // Crown tufts
  return `
    <path d="M46 24 L52 10 L60 20 L68 10 L74 24 Z" fill="${hornColor}" stroke="${hornColor}" stroke-linejoin="round" stroke-width="2" />
  `;
}

function renderBody(bodyType, bodyColor, bellyColor) {
  if (bodyType === 0) {
    // Chubby round blob
    return `
      <rect x="24" y="24" width="72" height="72" rx="34" fill="${bodyColor}" />
      <ellipse cx="60" cy="74" rx="22" ry="15" fill="${bellyColor}" opacity="0.7" />
    `;
  }
  if (bodyType === 1) {
    // Friendly rounded square
    return `
      <rect x="26" y="24" width="68" height="72" rx="22" fill="${bodyColor}" />
      <rect x="40" y="64" width="40" height="24" rx="12" fill="${bellyColor}" opacity="0.7" />
    `;
  }
  if (bodyType === 2) {
    // Pear / egg shape
    return `
      <path d="M60 20 C84 20 96 46 94 72 C92 90 78 96 60 96 C42 96 28 90 26 72 C24 46 36 20 60 20 Z" fill="${bodyColor}" />
      <ellipse cx="60" cy="76" rx="21" ry="14" fill="${bellyColor}" opacity="0.72" />
    `;
  }
  // Star-cloud puff
  return `
    <path d="M36 26 Q60 14 84 26 Q98 46 92 74 Q84 96 60 96 Q36 96 28 74 Q22 46 36 26 Z" fill="${bodyColor}" />
    <ellipse cx="60" cy="76" rx="20" ry="13" fill="${bellyColor}" opacity="0.7" />
  `;
}

function renderMouth(mouthType, yOffset) {
  const y = 69 + yOffset;
  if (mouthType === 0) {
    return `
      <path d="M48 ${y} Q60 ${y + 12} 72 ${y}" fill="none" stroke="#1E293B" stroke-width="3.6" stroke-linecap="round" />
    `;
  }
  if (mouthType === 1) {
    return `
      <path d="M47 ${y - 2} Q60 ${y + 13} 73 ${y - 2} Z" fill="#1E293B" />
      <path d="M52 ${y - 2} L55 ${y + 3} L58 ${y - 2}" fill="#FFFFFF" />
      <path d="M62 ${y - 2} L65 ${y + 3} L68 ${y - 2}" fill="#FFFFFF" />
      <ellipse cx="60" cy="${y + 5}" rx="6" ry="3" fill="#FB7185" />
    `;
  }
  return `
    <circle cx="60" cy="${y + 2}" r="6" fill="#1E293B" />
    <circle cx="60" cy="${y + 4}" r="3.2" fill="#FB7185" />
  `;
}

/**
 * Generates deterministic inline SVG and playful Korean monster name.
 * @param {string} seedWord
 * @returns {{ svg: string, nickname: string }}
 */
export function renderMonsterSvg(seedWord) {
  const h = hashWord(seedWord);
  const palette = PALETTES[h % PALETTES.length];
  const bodyType = (h >>> 3) % 4;
  const eyeCount = ((h >>> 6) % 3) + 1;
  const topperType = (h >>> 9) % 4;
  const mouthType = (h >>> 12) % 3;
  const title = TITLES[(h >>> 15) % TITLES.length];
  const yOffset = bodyType === 2 ? 2 : 0;

  const svg = `
    <svg viewBox="0 0 120 120" width="96" height="96" aria-hidden="true" focusable="false">
      <ellipse cx="60" cy="105" rx="30" ry="6" fill="#0F172A" opacity="0.1" />
      <ellipse cx="44" cy="96" rx="10" ry="6" fill="${palette.body}" />
      <ellipse cx="76" cy="96" rx="10" ry="6" fill="${palette.body}" />
      ${renderTopper(topperType, palette.horn)}
      ${renderBody(bodyType, palette.body, palette.belly)}
      <circle cx="36" cy="${62 + yOffset}" r="5" fill="#FDA4AF" opacity="0.65" />
      <circle cx="84" cy="${62 + yOffset}" r="5" fill="#FDA4AF" opacity="0.65" />
      ${renderEyes(eyeCount, yOffset)}
      ${renderMouth(mouthType, yOffset)}
    </svg>
  `.trim();

  return {
    svg,
    nickname: `${palette.name} ${title}`
  };
}
