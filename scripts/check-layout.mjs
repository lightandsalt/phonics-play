#!/usr/bin/env node
/**
 * Zero-scroll layout check for 파닉스 놀이터.
 *
 * Every activity must fit on ONE screen at reference phone / tablet sizes in both
 * orientations: no page scroll, no control off-screen, no two controls overlapping, and the word's
 * letters inside their cards. Overlays (sound list, parent guide, settings, celebration) must fit
 * the screen and scroll only on the inside.
 *
 *   node scripts/check-layout.mjs                  # measure; exit code 1 on any failure
 *   node scripts/check-layout.mjs --shots=_shots   # also save one screenshot per state
 *   node scripts/check-layout.mjs --filter=phoneL  # only viewports whose name contains "phoneL"
 *
 * States that need several taps to reach are always exercised: the quiz AFTER a correct answer
 * and the celebration dialog after a finished deck.
 *
 * Zero dependencies: needs Node >= 22 (global WebSocket + fetch) and Edge or Chrome.
 * Without a browser the check prints SKIP and exits 0.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './serve.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.find((a) => a.startsWith(`--${name}=`)) || '').split('=').slice(1).join('=') || fallback;

// [name, width, height] in CSS px = the visible area with browser toolbars shown
const VIEWPORTS = [
  ['phoneP_tiny', 320, 480],   // smallest phones / large system font
  ['phoneP_narrow', 352, 662], // the student's phone, portrait (address bar shown)
  ['phoneP_small', 360, 560],  // Android phone portrait with toolbars
  ['phoneP', 390, 664],        // iPhone 13/14 portrait, Safari toolbars
  ['phoneL_tiny', 762, 267],   // the student's phone, landscape (status + address bar take 84 px)
  ['phoneL_small', 568, 320],  // iPhone SE landscape
  ['phoneL_se', 667, 375],     // iPhone 8/SE2 landscape
  ['phoneL', 780, 330],        // iPhone 13/14 landscape
  ['phoneL_big', 873, 404],    // large phone landscape
  ['phoneL_android', 915, 412],// Pixel-class phone landscape
  ['split', 600, 400],         // split view / slide-over
  ['split_tall', 700, 500],    // split view with room (between a phone and a tablet, sideways)
  ['tabP_small', 600, 960],    // low-cost Android tablet portrait
  ['tabP', 820, 1180],         // iPad portrait
  ['tabL_small', 960, 520],    // low-cost Android tablet landscape
  ['tabL', 1024, 690],         // iPad landscape
  ['tabL_big', 1180, 744],     // iPad Air landscape
  ['desk_narrow', 1100, 700],  // the narrowest desktop window that shows every long label
  ['desktop', 1280, 720]
].filter(([name]) => !opt('filter', '') || name.includes(opt('filter', '')));

// viewports repeated with 150 % text (root font-size 24px): the page may then scroll, but nothing may
// be cut off sideways, overlap, or push a dialog wider than the screen
const LARGE_TEXT_VIEWPORTS = ['phoneP_narrow', 'phoneP_small', 'phoneP', 'phoneL', 'tabL'];
const LARGE_TEXT_STATES = ['read_rime', 'train2', 'fixed_train3', 'quiz1_onset', 'quiz2', 'celebration', 'overlay_settings', 'overlay_deck'];

// [state, how to reach it]. There are two pages (읽기 · 퀴즈), flipped with the button at the top left;
// what is on screen is set with the top bar's one-tap controls: mode = the reading page (quiz = the
// quiz page), len = cards per word, pos = the fixed card, focus = the quiz's question type.
const STATES = [
  ['read_rime', { mode: 'fixed', len: 1, pos: 2 }],
  ['read_onset', { mode: 'fixed', len: 1, pos: 1 }],
  ['read_mix', { mode: 'mix', len: 1 }],
  ['fixed_train2', { mode: 'fixed', len: 2, pos: 1 }],
  ['fixed_train3', { mode: 'fixed', len: 3, pos: 3 }],
  ['train2', { mode: 'mix', len: 2 }],
  ['train3', { mode: 'mix', len: 3 }],
  ['train_nonsense', { mode: 'nonsense', len: 2 }],
  ['quiz1_onset', { mode: 'quiz', len: 1, focus: 'onset' }],
  ['quiz1_rime', { mode: 'quiz', len: 1, focus: 'rime' }],
  ['quiz1_mixed', { mode: 'quiz', len: 1, focus: 'mixed' }],
  ['quiz2', { mode: 'quiz', len: 2 }],
  ['quiz3', { mode: 'quiz', len: 3 }]
];
const viewOf = (state) =>
  state.startsWith('quiz') ? 'quiz' : state.startsWith('train') || state.startsWith('fixed_train') ? 'train' : 's1';

// [state, opener, dialog selector]
const OVERLAYS = [
  ['overlay_guide', '#openGuideBtn', '#guideModal'],
  ['overlay_settings', '#openSettingsBtn', '#settingsDrawer']
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function freePort(start) {
  for (let port = start; port < start + 40; port += 1) {
    try {
      await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(600) })).json();
    } catch {
      return port;
    }
  }
  throw new Error('no free debugging port');
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.waiters = new Set();
    this.events = [];
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8'));
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      } else if (message.method) {
        this.events.push(message);
        for (const waiter of this.waiters) waiter(message);
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = (this.id += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  waitEvent(method, sessionId, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const waiter = (message) => {
        if (message.method === method && message.sessionId === sessionId) {
          clearTimeout(timer);
          this.waiters.delete(waiter);
          resolve(message.params);
        }
      };
      const timer = setTimeout(() => {
        this.waiters.delete(waiter);
        reject(new Error(`timeout waiting for ${method}`));
      }, timeoutMs);
      this.waiters.add(waiter);
    });
  }
}

const MEASURE = `(() => {
  const rect = (node) => { const b = node.getBoundingClientRect();
    return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }; };
  const visible = (node) => !!node && !node.hidden && getComputedStyle(node).display !== 'none'
    && node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0;
  const name = (node) => (node.id ? '#' + node.id : node.className) + ' ' + node.textContent.trim().slice(0, 8);
  const shell = document.querySelector('.app-shell');
  // pills inside a horizontal scroller are allowed to sit beyond the right edge
  const clipped = (node) => { for (let a = node.parentElement; a && a !== document.body; a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX;
      if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') { if (a.getBoundingClientRect().right <= innerWidth + 1) return true; } }
    return false; };
  // … and a scrolled-away pill is not "over" the pager that clips it
  const inScroller = (node) => { for (let a = node.parentElement; a && a !== document.body; a = a.parentElement) {
      const ox = getComputedStyle(a).overflowX; if (ox === 'auto' || ox === 'scroll') return true; }
    return false; };
  const controls = [...shell.querySelectorAll('button, [role="button"], input')]
    .filter((node) => visible(node) && !node.closest('.drawer-backdrop') && !node.closest('.modal-backdrop'));
  const offRight = controls.filter((node) => !clipped(node) && (rect(node).r > innerWidth + 1 || rect(node).l < -1)).map(name);
  const offscreen = controls.filter((node) => !clipped(node) &&
    (rect(node).b > innerHeight || rect(node).t < 0 || rect(node).r > innerWidth + 1 || rect(node).l < -1)).map(name);
  const tiles = [...document.querySelectorAll('.phonics-tile, .train-car, .quiz-slot-car')].filter(visible);
  // two controls drawn on top of each other make one of them untappable
  // (the top bar incl. the quiz's score and the star total, the play area: card, its small action buttons,
  // the bottom strip / answer row)
  const stageControls = [...document.querySelectorAll('.top-bar button, .top-bar #quizScorePills, .top-bar .stat-pill, .stage button, .stage .phonics-tile, .stage .train-car, .strip-zone button, .quiz-answer-area button')]
    .filter((node) => visible(node) && !inScroller(node) && !node.closest('.card-corner')).map((node) => [name(node), rect(node)]);
  const overlaps = [];
  for (let i = 0; i < stageControls.length; i += 1) for (let j = i + 1; j < stageControls.length; j += 1) {
    const a = stageControls[i][1], b = stageControls[j][1];
    if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2) overlaps.push(stageControls[i][0] + ' × ' + stageControls[j][0]);
  }
  // everything on a card (the word, the meaning band…) must stay inside that card
  const escapes = [];
  for (const card of document.querySelectorAll('.card-box')) {
    if (!visible(card)) continue;
    const c = rect(card);
    for (const child of card.children) {
      if (child.classList.contains('card-corner') || !visible(child)) continue;
      const r = rect(child);
      if (r.l < c.l - 1 || r.r > c.r + 1 || r.t < c.t - 1 || r.b > c.b + 1) escapes.push(name(child).slice(0, 26) + ' leaves the card');
    }
  }
  // which activity family is really on screen (guards against measuring the wrong view)
  const on = (sel) => visible(document.querySelector(sel));
  const visibleView = on('#quizModeView') ? 'quiz' : on('#trainPlayStage') ? 'train' : on('#s1PlayStage') ? 's1' : 'none';
  // a label that does not fit its button is cut off — it must get room or a shorter label
  const cutLabels = [...shell.querySelectorAll('.top-bar button, #quizChoicesGrid button')]
    .filter((node) => visible(node) && node.scrollWidth > node.clientWidth + 1).map(name);
  // the answer tiles of the quiz sit on ONE line (the student's rule) from 360px up
  const choiceLines = new Set([...document.querySelectorAll('#quizChoicesGrid button')].filter(visible).map((node) => Math.round(rect(node).t / 8))).size;
  // only the current page's own toggles may be on screen (never the reading page's in the quiz, or the reverse)
  const wrongToggles = [];
  for (const sel of visibleView === 'quiz'
    ? ['#fixedPosSeg', '#anchorMenuBtn', '#readLenSeg', '#trainOrderSeg', '#readModeSeg']
    : ['#quizLenSeg', '#quizScorePills']) {
    if (on(sel)) wrongToggles.push(sel);
  }
  return {
    innerW: innerWidth, innerH: innerHeight,
    scrollW: document.documentElement.scrollWidth,
    scrollH: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
    visibleView,
    // every segmented control that is on screen must show exactly one chosen option (a broken marker
    // once left every toggle without a highlight while all geometry checks still passed)
    segments: [...document.querySelectorAll('.top-bar .top-seg, #quizFocusTabs')].filter(visible)
      .map((seg) => ({ id: seg.id, active: [...seg.querySelectorAll('.pill-tab')].filter((b) => visible(b) && b.classList.contains('is-active')).map((b) => b.textContent.trim()) })),
    lowestControl: Math.max(0, ...controls.map((node) => rect(node).b)),
    controls: controls.length, offscreen, offRight, overlaps: overlaps.slice(0, 3), escapes: escapes.slice(0, 3),
    // a word must never spill out of its card
    wordOverflow: tiles.some((node) => node.scrollWidth > node.clientWidth + 1),
    cutLabels: cutLabels.slice(0, 3), wrongToggles, choiceLines
  };
})()`;

const OVERLAY_MEASURE = (selector) => `(() => {
  const card = document.querySelector(${JSON.stringify(selector)});
  if (!card || card.hidden || card.closest('[hidden]')) return { shown: false, fits: false };
  const b = card.getBoundingClientRect();
  const body = card.querySelector('.sheet-body, .drawer-content') || card;
  return { shown: true,
    fits: b.top >= -1 && b.bottom <= innerHeight + 1 && b.left >= -1 && b.right <= innerWidth + 1,
    bodyScrolls: body.scrollHeight > body.clientHeight + 1,
    rect: [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)], inner: [innerWidth, innerHeight] };
})()`;

// Multi-tap states are driven inside the page so they stay fast and deterministic.
const REACH = {
  // try the choices until the right one is found -> the "after a correct answer" layout
  quizSolved: `(() => { for (let i = 0; i < 12; i += 1) {
      if (!document.querySelector('#quizRevealPanel').hidden) return true;
      const choice = [...document.querySelectorAll('#quizChoicesGrid button')].find((b) => !b.disabled);
      if (!choice) return false; choice.click(); }
    return !document.querySelector('#quizRevealPanel').hidden; })()`,
  // 2/3-syllable quiz: try every ordering of the bank tiles until the slots are filled correctly
  // (the grid is re-rendered after every tap, so tiles are looked up by their text each time)
  quizMultiSolved: `(() => {
    const order = (arr, k, acc = []) => k === 0 ? [acc] : arr.flatMap((x, i) => order(arr.slice(0, i).concat(arr.slice(i + 1)), k - 1, acc.concat([x])));
    const texts = [...document.querySelectorAll('#quizChoicesGrid button')].map((b) => b.textContent.trim());
    const attempt = (seq) => {
      const clear = document.querySelector('#quizClearSlotsBtn');
      if (!clear.hidden) clear.click();
      for (const text of seq) {
        const tile = [...document.querySelectorAll('#quizChoicesGrid button')].find((b) => b.textContent.trim() === text && !b.disabled);
        if (!tile) return false; tile.click(); }
      return !document.querySelector('#quizRevealPanel').hidden; };
    for (const seq of order(texts, document.querySelectorAll('#quizMultiSlotsRow .quiz-slot-car').length)) {
      if (attempt(seq)) return true; }
    return false; })()`,
  // star every card of the deck -> the celebration dialog. The app ignores a second ⭐ within 350 ms
  // (double-tap guard), so the page clock is advanced by a fake, monotonic counter during the taps.
  // (why it did not get there is left in window.__checkDiag: no star to tap, or the deck longer than 200 cards —
  // the 2-syllable train alone has had 100 cards since the words of 2026-11-30 were merged in)
  celebration: `(() => { const real = Date.now; window.__checkClock = Math.max(window.__checkClock || 0, real()); window.__checkDiag = '';
    let clock = window.__checkClock; Date.now = () => (clock += 1000);
    const visibleStar = () => [...document.querySelectorAll('#toggleDoneBtn, #trainDoneBtn')]
      .find((b) => b.getClientRects().length > 0 && !b.closest('[hidden]'));
    try { for (let i = 0; i < 200; i += 1) {
        if (!document.querySelector('#celebrationBackdrop').hidden) return true;
        const star = visibleStar(); if (!star) { window.__checkDiag = 'no star to tap after ' + i + ' taps (word: ' + ((document.querySelector('#trainWord') || document.querySelector('.word-text') || {}).textContent || '?').trim().slice(0, 30) + ')'; return false; } star.click(); }
      window.__checkDiag = 'the celebration did not open in 200 taps';
      return !document.querySelector('#celebrationBackdrop').hidden; }
    finally { window.__checkClock = clock; Date.now = real; } })()`
};

class Page {
  static async launch(executable) {
    const port = await freePort(9411);
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'phonics-layout-'));
    const launcher = spawn(executable, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`,
      '--remote-allow-origins=*', `--user-data-dir=${profile}`, '--no-first-run',
      '--no-default-browser-check', '--disable-extensions', 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    const page = new Page(port, profile, launcher);
    try {
      let version = null;
      for (let i = 0; i < 1500 && !version; i += 1) {
        try {
          version = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })).json();
        } catch {
          await sleep(100);
        }
      }
      if (!version) throw new Error('browser DevTools endpoint did not come up');
      const ws = new WebSocket(version.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve);
        ws.addEventListener('error', reject);
      });
      page.cdp = new Cdp(ws);
      const { targetId } = await page.cdp.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await page.cdp.send('Target.attachToTarget', { targetId, flatten: true });
      page.sessionId = sessionId;
      for (const domain of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) {
        await page.cdp.send(domain, {}, sessionId);
      }
      return page;
    } catch (error) {
      await page.close();
      throw error;
    }
  }

  constructor(port, profile, launcher) {
    this.port = port;
    this.profile = profile;
    this.launcher = launcher;
    this.mark = 0;
  }

  async viewport(width, height) {
    await this.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true }, this.sessionId);
  }

  async goto(url, settleMs = 2200) {
    const loaded = this.cdp.waitEvent('Page.loadEventFired', this.sessionId);
    await this.cdp.send('Page.navigate', { url }, this.sessionId);
    await loaded;
    await sleep(settleMs);
  }

  async eval(expression) {
    const out = await this.cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, this.sessionId);
    if (out.exceptionDetails) {
      throw new Error(out.exceptionDetails.exception?.description || out.exceptionDetails.text);
    }
    return out.result.value;
  }

  async click(selector, settleMs = 260) {
    const ok = await this.eval(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return false; node.click(); return true; })()`);
    if (!ok) throw new Error(`click target not found: ${selector}`);
    await sleep(settleMs);
  }

  resetErrors() {
    this.mark = this.cdp.events.length;
  }

  errors() {
    const events = this.cdp.events.slice(this.mark);
    const consoleErrors = events
      .filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'))
      .map((e) => (e.params.exceptionDetails?.exception?.description || e.params.entry?.text || '').slice(0, 200));
    const httpErrors = events
      .filter((e) => e.method === 'Network.responseReceived' && e.params.response.status >= 400)
      .map((e) => `HTTP ${e.params.response.status} ${e.params.response.url.replace(/^https?:\/\/[^/]+/, '')}`);
    const failed = events.filter((e) => e.method === 'Network.loadingFailed').map((e) => e.params.errorText);
    return [...consoleErrors, ...httpErrors, ...failed];
  }

  async screenshot(file) {
    const { data } = await this.cdp.send('Page.captureScreenshot', { format: 'png' }, this.sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }

  async close() {
    // stop only the browser processes started with this run's private profile
    const tag = path.basename(this.profile);
    if (process.platform === 'win32') {
      try {
        spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          `Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${tag}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
        ], { stdio: 'ignore', timeout: 60000 });
      } catch {
        // best effort
      }
    }
    try {
      this.launcher.kill();
    } catch {
      // launcher already gone
    }
    await sleep(1200);
    try {
      fs.rmSync(this.profile, { recursive: true, force: true });
    } catch {
      // locked temp directory; harmless
    }
  }
}

async function main() {
  const executable = findBrowser();
  if (!executable) {
    console.log('SKIP check-layout: no Edge/Chrome found (set BROWSER_PATH to enable).');
    return 0;
  }

  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const shotsDir = opt('shots', '');
  const shotsRoot = shotsDir ? path.resolve(ROOT_DIR, shotsDir) : null;

  const page = await Page.launch(executable);
  const failures = [];
  let checked = 0;
  const record = (name, size, state, ok, detail, shotFile) => {
    checked += 1;
    const line = `${name.padEnd(16)} ${size.padEnd(10)} ${state.padEnd(18)}`;
    console.log(ok ? `ok   ${line} ${detail}` : `FAIL ${line} <- ${detail}`);
    if (!ok) failures.push({ name, state, problems: [detail] });
    return shotFile;
  };
  // open a page of the activity map and set its options; a control that is missing or switched off is an error
  const pick = async ({ mode, len, pos, focus }) => {
    const key = mode === 'quiz' ? 'quiz' : 'read';
    // 읽기 ↔ 소리 퀴즈: one button at the left of the top bar shows where a tap takes you
    await page.eval(`(() => { const isQuiz = !document.querySelector('#quizModeView').hidden; if (${key === 'quiz'} !== isQuiz) document.querySelector('#appModeBtn').click(); return true; })()`);
    await sleep(500);
    if (mode !== 'quiz') {
      await page.eval(`(() => { const b = document.querySelector('#readModeSeg [data-page="${mode}"]'); if (!b || b.hidden) throw new Error('reading-mode control is not available'); b.click(); return true; })()`);
      await sleep(450);
    }
    if (len) {
      const seg = key === 'quiz' ? '#quizLenSeg' : '#readLenSeg';
      await page.eval(`(() => { const b = document.querySelector('${seg} [data-len="${len}"]'); if (!b || b.hidden) throw new Error('word-length control is not available'); b.click(); return true; })()`);
      await sleep(450);
    }
    if (pos) {
      await page.eval(`(() => { const b = document.querySelector('#fixedPosSeg [data-pos="${pos}"]'); if (!b || b.disabled || b.hidden) throw new Error('fixed-card control is not available'); b.click(); return true; })()`);
      await sleep(450);
    }
    if (focus) await page.click(`#quizFocusTabs [data-quizfocus="${focus}"]`, 300);
  };
  const reach = async (kind) => {
    await page.eval(REACH[kind]);
    await sleep(550);
  };
  const overlay = async (name, size, opener, selector, state, file) => {
    await page.click(opener, 350);
    const o = await page.eval(OVERLAY_MEASURE(selector));
    const ok = Boolean(o && o.shown && o.fits);
    if (shotsRoot && file) await page.screenshot(file);
    record(name, size, state, ok, ok ? `fits (inner scroll: ${o.bodyScrolls ? 'yes' : 'no'})` : `dialog does not fit / is not shown: ${JSON.stringify(o)}`);
    await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(260);
  };
  /** star the whole deck, then check the celebration dialog */
  const celebration = async (name, size, state, file) => {
    const reached = await page.eval(REACH.celebration);
    await sleep(550);
    const o = await page.eval(OVERLAY_MEASURE('#celebrationBackdrop .modal-card'));
    const ok = reached && Boolean(o && o.shown && o.fits);
    const diag = ok ? '' : await page.eval('window.__checkDiag || ""');
    if (shotsRoot && file) await page.screenshot(file);
    record(name, size, state, ok, ok ? `fits (inner scroll: ${o.bodyScrolls ? 'yes' : 'no'})` : `reached=${reached}${diag ? ` (${diag})` : ''} ${JSON.stringify(o)}`);
    await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(260);
  };

  /** measure the state on screen; `largeText` relaxes the vertical rule (the page may scroll) */
  const measure = async (name, size, state, expectedView, { largeText = false, file = null } = {}) => {
    const m = await page.eval(MEASURE);
    const over = Math.max(0, m.scrollH - m.innerH, m.lowestControl - m.innerH);
    const problems = [];
    if (m.visibleView !== expectedView) problems.push(`wrong view on screen: expected ${expectedView}, got ${m.visibleView}`);
    if (m.scrollW > m.innerW + 1) problems.push(`page is wider than the screen (${m.scrollW} > ${m.innerW})`);
    if (m.offRight.length) problems.push(`controls cut off sideways: ${m.offRight.slice(0, 3).join(', ')}`);
    if (m.overlaps.length) problems.push(`controls overlap: ${m.overlaps.join(' | ')}`);
    const badSegments = (m.segments || []).filter((s) => s.active.length !== 1);
    if (badSegments.length) problems.push(`a toggle on screen does not show exactly one chosen option: ${badSegments.map((s) => `${s.id}=[${s.active.join(',') || 'none'}]`).join(' ')}`);
    if (m.escapes && m.escapes.length) problems.push(`content leaves its card: ${m.escapes.join(' | ')}`);
    if (m.wordOverflow) problems.push('word does not fit inside its card');
    // (with the root font at 150 % — how this check enlarges text — the labels grow but the px-based frame
    // does not: a label may then end in "…". A real "large text" device setting widens the frame as well,
    // because the label breakpoints are in em.)
    if (!largeText && m.cutLabels && m.cutLabels.length) problems.push(`label cut off inside its button: ${m.cutLabels.join(' | ')}`);
    if (!largeText && m.innerW >= 360 && m.choiceLines > 1) problems.push(`the answer tiles take ${m.choiceLines} lines (one line from 360px up)`);
    if (m.wrongToggles && m.wrongToggles.length) problems.push(`toggles of the other page on screen: ${m.wrongToggles.join(', ')}`);
    if (!largeText && over > 1) problems.push(`page overflows by ${over}px (scrollH ${m.scrollH} > ${m.innerH})`);
    if (!largeText && m.offscreen.length) problems.push(`off-screen controls: ${m.offscreen.slice(0, 4).join(', ')}`);
    const detail = problems.length
      ? problems.join('; ')
      : `controls=${m.controls} lowest=${m.lowestControl}/${m.innerH}${largeText ? ` (scrollH ${m.scrollH})` : ''}`;
    if (shotsRoot && file) await page.screenshot(file);
    record(name, size, state, problems.length === 0, detail);
  };

  try {
    for (const [name, width, height] of VIEWPORTS) {
      const size = `${width}x${height}`;
      await page.viewport(width, height);
      await page.goto(`${base}/`);
      page.resetErrors();

      for (const [state, spec] of STATES) {
        await pick(spec);
        await sleep(300);
        const view = viewOf(state);
        const file = shotsRoot ? path.join(shotsRoot, `${name}__${state}.png`) : null;
        await measure(name, size, state, view, { file });
        // the meaning card / the solved quiz take more room: measure those states too
        if (view === 's1') await page.click('#revealOnlyBtn', 550);
        else if (view === 'train') await page.click('#trainRevealBtn', 550);
        else await reach(spec.len >= 2 ? 'quizMultiSolved' : 'quizSolved');
        if (shotsRoot && file) await page.screenshot(file.replace(/\.png$/, '__revealed.png'));
        await measure(name, size, `${state}+revealed`, view, {});
      }

      // celebration after a finished deck (1-syllable everywhere; word train on the tight sizes)
      await pick({ mode: 'fixed', len: 1, pos: 2 });
      await celebration(name, size, 'celebration', path.join(shotsRoot || '.', `${name}__celebration.png`));
      if (['phoneP_tiny', 'phoneP_small', 'phoneP', 'phoneL_small', 'phoneL_se', 'phoneL', 'split', 'phoneL_big'].includes(name)) {
        await pick({ mode: 'mix', len: 2 });
        await celebration(name, size, 'celebration_train', path.join(shotsRoot || '.', `${name}__celebration_train.png`));
      }

      for (const [state, opener, selector] of OVERLAYS) {
        await overlay(name, size, opener, selector, state, path.join(shotsRoot || '.', `${name}__${state}.png`));
      }

      // sound list with EVERY stage enabled: 67 sound chips must stay reachable by scrolling
      // (the list belongs to "소리 고정": go back to a one-card word there first)
      await pick({ mode: 'fixed', len: 1, pos: 2 });
      await page.click('#openSettingsBtn', 300);
      await page.click('.preset-btn[data-preset="all"]', 450);
      await page.click('#closeSettingsBtn', 300);
      await overlay(name, size, '#anchorMenuBtn', '#anchorPopover', 'overlay_deck', path.join(shotsRoot || '.', `${name}__overlay_deck.png`));
      // the sound list of a FIXED TRAIN (two cards, first card fixed) must fit as well
      await pick({ mode: 'fixed', len: 2, pos: 1 });
      await overlay(name, size, '#anchorMenuBtn', '#anchorPopover', 'overlay_deck_train', path.join(shotsRoot || '.', `${name}__overlay_deck_train.png`));
      await page.click('#openSettingsBtn', 300);
      await page.click('.preset-btn[data-preset="u1-4-ip"]', 450);
      await page.click('#closeSettingsBtn', 300);

      // 150 % text
      if (LARGE_TEXT_VIEWPORTS.includes(name)) {
        await page.eval(`document.documentElement.style.fontSize = '24px'`);
        for (const state of LARGE_TEXT_STATES) {
          if (state === 'celebration') {
            await pick({ mode: 'fixed', len: 1, pos: 2 });
            await celebration(name, size, '150%:celebration', path.join(shotsRoot || '.', `${name}__150__celebration.png`));
            continue;
          }
          if (state.startsWith('overlay_')) {
            const opener = state === 'overlay_settings' ? '#openSettingsBtn' : '#anchorMenuBtn';
            const selector = state === 'overlay_settings' ? '#settingsDrawer' : '#anchorPopover';
            if (state === 'overlay_deck') await pick({ mode: 'fixed', len: 1, pos: 2 });
            await overlay(name, size, opener, selector, `150%:${state}`, path.join(shotsRoot || '.', `${name}__150__${state}.png`));
            continue;
          }
          const meta = STATES.find(([s]) => s === state);
          const view = viewOf(state);
          await pick(meta[1]);
          await sleep(300);
          await measure(name, size, `150%:${state}`, view, { largeText: true });
          if (view === 's1') await page.click('#revealOnlyBtn', 550);
          else if (view === 'train') await page.click('#trainRevealBtn', 550);
          else await reach('quizSolved');
          await measure(name, size, `150%:${state}+revealed`, view, { largeText: true });
        }
        await page.eval(`document.documentElement.style.fontSize = ''`);
      }

      const errors = page.errors();
      if (errors.length) {
        console.log(`FAIL ${name.padEnd(16)} ${size.padEnd(10)} browser errors     <- ${errors.slice(0, 3).join(' | ')}`);
        failures.push({ name, state: 'console', problems: errors });
      }
    }
  } finally {
    await page.close();
    await new Promise((resolve) => server.close(resolve));
  }

  console.log(failures.length
    ? `\n${failures.length} of ${checked} measured states FAIL (zero-scroll rule).`
    : `\nAll ${checked} measured states fit on one screen.`);
  return failures.length ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error('check-layout failed to run:', error.message);
    process.exit(2);
  });
