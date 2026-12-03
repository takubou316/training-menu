// 使い方（ヘルプ）に載せる、操作の短い繰り返し動画を録画するスクリプト（2026-12-03〜、v82）。
//
// 使い方: アプリをローカルで開いた状態（例: serve.bat で http://localhost:8081/）で
//   node tools/help-shots/record.mjs [http://localhost:8081/] [動画のid ...]
// 撮影専用の空のChrome（ヘッドレス）でアプリを開き、seed.js の見本データを入れてから、下の VIDEOS の台本どおりに
// 操作しながら画面を撮り続け、Chrome内蔵の動画エンコーダ（WebCodecs、H.264）で mp4 にする。
// 出力: help-img/<id>.mp4（動画）・help-img/<id>.webp（最後の場面の静止画。動画を読み込む前・電波が無い時に出す）・
//       js/help-videos.js（動画の大きさ）。idを指定した時はその動画だけ撮り直す。
// **画面の作りを変えたらこのスクリプトを流し直す**。台本の場所はセレクタで指定するので、見つからない時はエラーで止まる。
// 番号の枠の番号は js/help-data.js の項目の順番から決まる（overlay.js の markNum）。

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, renameSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMp4 } from './mp4.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const args = process.argv.slice(2);
const BASE = args[0] && args[0].startsWith('http') ? args.shift() : 'http://localhost:8081/';
const ONLY = args;
const TIMEOUT_MS = 20000; // CDPの1回の操作を待つ上限（台本の実行は SCRIPT_TIMEOUT_MS）
const SCRIPT_TIMEOUT_MS = 90000;
const WIDTH = 375;
const DPR = Number(process.env.HELP_DPR) || 3; // iPhone（画面の細かさ3倍）で引き伸ばされて粗く見えないよう3倍で撮る（2026-12-04、2倍では粗いと指摘）
// ただしH.264（Baseline レベル4.2、この環境で書き出せる上限）の1コマの大きさ（8704マクロブロック）を超える高い動画は、収まる倍率に下げる
const dprFor = (height) => { for (let d = DPR; d > 1; d -= 0.25) if (Math.ceil((WIDTH * d) / 16) * Math.ceil((height * d) / 16) <= 8704) return d; return 1; };
const QP = Number(process.env.HELP_QP) || 22; // 2026-12-04: 32では粗いと指摘され22に（容量は約2倍） // 画質（H.264の量子化。小さいほどきれいで重い）
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];

// ===== 動画の一覧 =====
// height: 画面の高さ（CSS px、幅は375）。prepare: 録画の前にページで実行するJS。
// script: 録画しながら実行する台本（H = overlay.js の window.__H）。最後の場面がそのまま静止画（webp）になるので、
//         画面ごとの説明は「全部の枠が出ている状態」で終える。
const CLEAR = 'if (typeof currentSession !== "undefined" && currentSession) clearActiveWorkoutState();';
const START_MENU = `${CLEAR} startRoutine('demo-r-menu'); window.scrollTo(0, 0);
  document.querySelector('#screen-log details.section-toggle').open = false;`;
// ウォームアップセット（重りを使う種目の最初の軽いセット）を済ませておく（本セットから見せるため）
const WARMUP_SET_DONE = `document.querySelectorAll('#screen-log .set-row-warmup .done-toggle').forEach((b) => b.click());
  endRestTimer(); window.scrollTo(0, 0);`;
const OPEN_CUSTOM = `${CLEAR} showScreen('mode'); document.getElementById('mode-custom-btn').click();
  applyCustomTemplate(loadCustomTemplates().find((t) => t.id === 'demo-template')); renderCustomScreen();`;
const VIDEOS = [
  // ----- 使い方の流れ -----
  {
    // 予定がまだ1つも無い状態から、保存した組み合わせを一日おきの予定にする
    id: 'flow-plan', height: 600,
    prepare: `${CLEAR} saveRoutineState({ version: 1, items: [], allPaused: false, migratedPlanId: null });
      document.querySelector('.nav-btn[data-nav="weekly"]').click();`,
    script: `
      await H.spot('#routine-add-btn', 'ここを押す');
      await H.sleep(700); H.clear();
      await H.tap('#routine-add-btn');
      await H.sleep(700);
      await H.tap('[data-routine-kind="template"]');
      const sel = H.find('#routine-sheet [data-routine-field="templateId"]');
      sel.value = 'demo-template'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      await H.sleep(500);
      await H.tap('[data-routine-freq="alternate"]');
      await H.sleep(500);
      await H.spot('#routine-save-btn', '保存');
      await H.sleep(500); H.clear();
      await H.tap('#routine-save-btn');
      await H.sleep(700);
      await H.spot({ sel: '#routine-list .routine-card', nth: 0 }, '予定ができた');
      await H.sleep(900);`,
  },
  {
    id: 'flow-start', height: 560,
    prepare: `${CLEAR} showScreen('mode');
      const s = document.getElementById('today-focus-section'); window.scrollTo(0, Math.max(0, s.getBoundingClientRect().top + window.scrollY - 120));`,
    script: `
      await H.spot({ sel: '#today-focus-section button', text: '始める' }, 'ここを押す');
      await H.sleep(700); H.clear();
      await H.tap({ sel: '#today-focus-section button', text: '始める' });
      await H.sleep(1400);`,
  },
  {
    id: 'flow-done', height: 600,
    prepare: `${START_MENU} ${WARMUP_SET_DONE}`,
    script: `
      const row = { sel: '#screen-log .set-row:not(.set-row-warmup)', nth: 0 };
      await H.scrollTo(row);
      await H.wheel({ sel: '.number-wheel-track', nth: 0, within: row }, 11);
      await H.spot({ sel: '.done-toggle', within: row }, '1セット終えたら押す');
      await H.sleep(500); H.clear();
      await H.tap({ sel: '.done-toggle', within: row });
      await H.sleep(2600);
      await H.tap('#rest-timer-end');
      await H.sleep(900);`,
  },
  {
    // 今日はまだ記録が無い状態で、全部やり終えてから「記録して終了」→ 今日にスタンプ
    id: 'flow-finish', height: 600,
    prepare: `deleteSession('demo-walk-0'); refreshTrainingStreak(); ${START_MENU}
      const ex = currentSession.exercises.find((e) => e.type === 'cardio');
      if (ex) { ex.duration = '1500'; ex.distance = '2'; }
      renderLog(currentSession);
      document.querySelectorAll('#screen-log .done-toggle').forEach((b) => { const cb = b.querySelector('input'); if (cb && !cb.checked) b.click(); });
      endRestTimer(); updateFinishButtonState(); window.scrollTo(0, document.body.scrollHeight);`,
    script: `
      await H.spot('#finish-workout-btn', '最後に押す');
      await H.sleep(600); H.clear();
      await H.tap('#finish-workout-btn');
      await H.sleep(900);
      await H.spot('#cal-grid .cal-day.is-today', '今日にスタンプ');
      await H.sleep(1000);`,
  },
  {
    id: 'flow-record', height: 600,
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="record"]').click(); document.getElementById('cal-prev-month').click();`,
    script: `
      const day = { sel: '#cal-grid .cal-day.has-record', nth: 9 };
      await H.spot(day, '日にちを押す');
      await H.sleep(500); H.clear();
      await H.tap(day);
      await H.sleep(400);
      await H.scrollBy(260);
      await H.sleep(1200);
      await H.spot('#tab-graph-btn', 'グラフで推移を見る');
      await H.sleep(400); H.clear();
      await H.tap('#tab-graph-btn');
      await H.sleep(500);
      const svg = [...document.querySelectorAll('#graph-tab-content svg')].find((s) => s.querySelector('.chart-point'));
      if (svg) await H.scrollTo(svg);
      await H.sleep(800);`,
  },

  // ----- 画面ごとの説明（番号の枠を順に出し、できる所は実際に操作して見せる） -----
  {
    id: 'home', height: 640,
    prepare: `${CLEAR} showScreen('mode');`,
    script: `
      const V = 'home';
      await H.show(V, 'weight', '#home-bodyweight-section');
      await H.show(V, 'waist', '#home-waist-section');
      await H.show(V, 'quick', '#home-quick-section');
      await H.tap('[data-quick-log]');
      await H.sleep(500);
      await H.show(V, 'today', '#today-focus-section');
      await H.show(V, 'other', '#mode-cards-details');
      H.clear();
      await H.tap('#mode-cards-details > summary');
      await H.scrollTo('#mode-cards-details');
      await H.sleep(600);
      await H.show(V, 'help', { sel: '.header-actions button', text: '使い方' });`,
  },
  {
    id: 'weekly', height: 640,
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="weekly"]').click();`,
    script: `
      const V = 'weekly';
      await H.show(V, 'list', '#routine-list');
      await H.show(V, 'add', '#routine-add-btn');
      await H.show(V, 'templates', '#template-manage-list');`,
  },
  {
    id: 'weekly-sheet', height: 720,
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="weekly"]').click();`,
    script: `
      const V = 'weekly-sheet';
      await H.tap({ sel: '#routine-list .routine-card', text: 'いつものメニュー' });
      await H.sleep(600);
      await H.show(V, 'what', '#routine-sheet .segmented');
      await H.show(V, 'when', { sel: '#routine-sheet .choice-chips', nth: 0 });
      await H.tap('[data-routine-freq="weekdays"]');
      await H.sleep(500);
      await H.tap('[data-routine-weekday="2"]');
      await H.sleep(600);
      await H.show(V, 'perDay', '#routine-sheet [aria-label="1日に何回"]');
      await H.show(V, 'pause', { sel: '#routine-sheet .routine-sheet-manage button', text: '休止' });`,
  },
  {
    id: 'record', height: 640,
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="record"]').click(); document.getElementById('cal-prev-month').click();`,
    script: `
      const V = 'record';
      await H.show(V, 'streak', '#training-streak-summary');
      await H.show(V, 'calendar', '#cal-grid');
      await H.tap({ sel: '#cal-grid .cal-day.has-record', nth: 9 });
      H.clear();
      await H.scrollBy(260);
      await H.sleep(1300);
      await H.scrollTo('#screen-record .record-heading-row', 'start');
      await H.show(V, 'view', '.view-mode-icon-toggle');
      await H.tap('#view-mode-list-btn');
      await H.sleep(1500);
      await H.tap('#view-mode-calendar-btn');
      await H.sleep(500);
      await H.show(V, 'view', '.view-mode-icon-toggle');
      await H.show(V, 'tabs', '#screen-record .primary-tabs');`,
  },
  {
    id: 'graph', height: 640,
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="record"]').click(); document.getElementById('tab-graph-btn').click();`,
    script: `
      await H.show('graph', 'week', { sel: '#graph-tab-content .menu-block', nth: 0 }, 'start');
      await H.sleep(800);
      H.clear();
      const svg = [...document.querySelectorAll('#graph-tab-content svg')].find((s) => s.querySelector('.chart-point'));
      if (svg) {
        await H.scrollTo(svg);
        const pts = svg.querySelectorAll('.chart-point');
        await H.tap(pts[Math.floor(pts.length / 2)]);
      }
      await H.sleep(1000);`,
  },
  {
    id: 'knowledge', height: 600,
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="knowledge"]').click();`,
    script: `
      const V = 'knowledge';
      await H.show(V, 'tip', '#knowledge-today-tip');
      await H.show(V, 'search', '#knowledge-search');
      await H.show(V, 'filters', '#knowledge-category-filters');
      await H.tap({ sel: '#knowledge-category-filters button', nth: 2 });
      await H.sleep(400);
      H.clear();
      await H.scrollBy(300);
      await H.sleep(800);`,
  },
  {
    id: 'setup', height: 640,
    prepare: `${CLEAR} showScreen('mode'); document.getElementById('mode-request-btn').click();`,
    script: `
      const V = 'setup';
      const fs = (n) => ({ sel: '#screen-setup fieldset', nth: n });
      await H.show(V, 'parts', fs(1));
      await H.tap({ sel: 'label', nth: 1, within: fs(1) });
      await H.sleep(300);
      await H.tap({ sel: 'label', nth: 5, within: fs(1) });
      await H.show(V, 'equipment', fs(2));
      await H.show(V, 'time', fs(3));
      await H.show(V, 'level', fs(4));
      await H.show(V, 'goal', fs(5));
      await H.sleep(400);
      H.clear();
      await H.spot('#generate-btn', '最後に押す');
      await H.sleep(500); H.clear();
      await H.tap('#generate-btn');
      await H.sleep(1500);`,
  },
  {
    id: 'custom', height: 680,
    prepare: OPEN_CUSTOM,
    script: `
      const V = 'custom';
      await H.show(V, 'format', '#custom-format-toggle');
      await H.tap('[data-custom-format="circuit"]');
      await H.sleep(1600);
      await H.tap('[data-custom-format="sets"]');
      await H.sleep(900);
      await H.show(V, 'target', { sel: '#custom-exercise-list .custom-target-btn', nth: 0 });
      await H.tap({ sel: '#custom-exercise-list .custom-target-btn', nth: 0 });
      await H.sleep(1800);
      await H.tap({ sel: '#custom-target-sheet button.sheet-done-btn' });
      await H.sleep(600);
      await H.show(V, 'add', '#custom-add-exercise-btn');
      await H.show(V, 'save', '#custom-save-template-btn');`,
  },
  {
    id: 'menu', height: 640,
    prepare: `${OPEN_CUSTOM} document.getElementById('custom-generate-btn').click();`,
    script: `
      const V = 'menu';
      const toggle = '#menu-content .warmup-sets-toggle';
      await H.show(V, 'time', { sel: '#menu-content .menu-block', nth: 1 });
      await H.show(V, 'warmupSets', toggle);
      await H.tap(toggle, { at: [0.9, 0.5] });
      await H.sleep(1600);
      await H.tap(toggle, { at: [0.9, 0.5] });
      await H.sleep(900);
      await H.show(V, 'warmupSets', toggle);`,
  },
  {
    id: 'menu-list', height: 600,
    prepare: `${OPEN_CUSTOM} document.getElementById('custom-generate-btn').click();`,
    script: `
      const V = 'menu-list';
      await H.show(V, 'reorder', '#menu-content .reorder-toolbar', 'start');
      await H.sleep(300);
      await H.longPressDrag({ sel: '#menu-content .reorder-item', nth: 0 }, 90);
      await H.sleep(900);
      const done = document.querySelector('#menu-content [data-reorder-done]');
      if (done && done.getBoundingClientRect().width > 0) { await H.tap(done); await H.sleep(500); }
      await H.show(V, 'add', { sel: '#menu-content button', text: '種目を追加' });`,
  },
  {
    id: 'log', height: 680,
    prepare: `${START_MENU} ${WARMUP_SET_DONE}`,
    script: `
      const V = 'log';
      const row = { sel: '#screen-log .set-row:not(.set-row-warmup)', nth: 0 };
      await H.show(V, 'warmup', '#screen-log details.section-toggle > summary');
      await H.tap('#screen-log details.section-toggle > summary');
      await H.sleep(900);
      await H.tap('#screen-log details.section-toggle > summary');
      await H.show(V, 'suggestion', { sel: '#screen-log .ex-note', nth: 0 });
      await H.show(V, 'warmupSet', '#screen-log .set-row-warmup');
      await H.show(V, 'weight', { sel: '.slider-field', nth: 0, within: row });
      const w = H.find({ sel: 'input[type=range]', within: { sel: '.slider-field', nth: 0, within: row } });
      await H.slider(w, Number(w.value) + 2);
      await H.show(V, 'reps', { sel: '.slider-field', nth: 1, within: row });
      await H.wheel({ sel: '.number-wheel-track', nth: 0, within: row }, 12);
      await H.show(V, 'done', { sel: '.done-toggle', within: row });
      await H.tap({ sel: '.done-toggle', within: row });
      await H.sleep(2200);
      await H.tap('#rest-timer-end');`,
  },
  {
    id: 'log-hold', height: 600,
    prepare: START_MENU,
    script: `
      const V = 'log-hold';
      const card = { sel: '#screen-log .exercise-card', nth: 2 };
      await H.scrollTo(card, 'start');
      await H.show(V, 'timer', { sel: '.hold-timer-btn', nth: 0, within: card });
      await H.show(V, 'sec', { sel: '.slider-value-editable', nth: 0, within: card });
      await H.tap({ sel: '.hold-timer-btn', nth: 0, within: card });
      await H.sleep(8800);
      await H.tap('#hold-timer-cancel');
      await H.sleep(600);`,
  },
  {
    // 歩いた分（20分・1.6km）が入っている所から、続きを測って終える
    id: 'log-cardio', height: 640,
    prepare: `${START_MENU}
      const ex = currentSession.exercises.find((e) => e.type === 'cardio');
      ex.duration = '1200'; ex.distance = '1.6';
      renderLog(currentSession); updateFinishButtonState(); window.scrollTo(0, 0);`,
    script: `
      const V = 'log-cardio';
      await H.show(V, 'timer', '#screen-log .cardio-timer-btn');
      await H.tap('#screen-log .cardio-timer-btn');
      await H.sleep(2800);
      await H.tap('#cardio-timer-stop');
      await H.show(V, 'rpe', '#screen-log .cardio-rpe-field');
      await H.tap({ sel: 'label', text: '3', within: '#screen-log .cardio-rpe-field' });
      await H.show(V, 'finish', '#finish-workout-btn');`,
  },
];

// ===== Chrome DevTools Protocol（依存ライブラリなし。Node 22以降の WebSocket を使う） =====
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    try { readFileSync(p, { flag: 'r' }); return p; } catch (e) { /* 次を試す */ }
  }
  throw new Error('Chrome / Edge が見つかりません');
}

// 起動したChromeが自分で選んだポート（--remote-debugging-port=0）をプロファイルのDevToolsActivePortから読む
async function connect(profile) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    try {
      if (existsSync(portFile)) {
        const port = readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim();
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const page = list.find((t) => t.type === 'page');
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch (e) { /* 起動待ち */ }
    await sleep(200);
  }
  throw new Error('Chromeに接続できませんでした');
}

function withTimeout(promise, label, ms = TIMEOUT_MS) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`時間切れ: ${label}`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function cdpClient(ws) {
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  const handlers = new Map(); // 続けて届くイベント（画面の変化）を受け取る
  ws.addEventListener('close', () => {
    pending.forEach(({ reject }) => reject(new Error('Chromeとの接続が切れました')));
    pending.clear();
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    } else if (msg.method) {
      if (listeners.has(msg.method)) listeners.get(msg.method).splice(0).forEach((fn) => fn(msg.params));
      if (handlers.has(msg.method)) handlers.get(msg.method)(msg.params);
    }
  });
  return {
    send: (method, params = {}, ms) => withTimeout(new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    }), method, ms),
    on: (method, fn) => { if (fn) handlers.set(method, fn); else handlers.delete(method); },
    once: (method) => withTimeout(new Promise((resolve) => {
      if (!listeners.has(method)) listeners.set(method, []);
      listeners.get(method).push(resolve);
    }), method),
  };
}

// ページの中で使う、場所を探す関数（'セレクタ' か { sel, text, nth, within }）
const FIND_HELPER = `
  window.__helpFind = (t, root = document) => {
    if (t instanceof Element) return t;
    if (typeof t === 'string') t = { sel: t };
    const base = t.within ? window.__helpFind(t.within, root) : root;
    let els = [...base.querySelectorAll(t.sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (t.text) {
      els = els.filter((e) => (e.innerText || '').includes(t.text));
      els.sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height);
    }
    const el = els[t.nth || 0];
    if (!el) throw new Error('見つかりません: ' + JSON.stringify(t));
    return el;
  };`;

// 撮った画像（jpeg）を、ページの中のVideoEncoderでH.264にする関数
const ENCODER_HELPER = `
  window.__encStart = async (width, height, qp) => { window.__encW = width; window.__encH = height;
    window.__encQp = qp;
    const st = { chunks: [], description: null, error: null };
    window.__enc = st;
    st.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !st.description) {
          const d = meta.decoderConfig.description;
          st.description = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
        }
        const b = new Uint8Array(chunk.byteLength);
        chunk.copyTo(b);
        st.chunks.push({ b, key: chunk.type === 'key', ts: chunk.timestamp });
      },
      error: (e) => { st.error = String(e); },
    });
    const config = { codec: 'avc1.42e02a', width, height, framerate: 30, bitrateMode: 'quantizer', avc: { format: 'avc' }, latencyMode: 'quality' };
    const support = await VideoEncoder.isConfigSupported(config);
    if (!support.supported) throw new Error('H.264の書き出しに対応していません');
    st.encoder.configure(config);
  };
  window.__encFrame = async (b64, tsMs, durMs, key) => {
    const st = window.__enc;
    const blob = await (await fetch('data:image/jpeg;base64,' + b64)).blob();
    // 倍率が半端（2.75倍など）だとコマの大きさが1ピクセルずれることがあるので、書き出す大きさにそろえる
    const bmp = await createImageBitmap(blob, { resizeWidth: window.__encW, resizeHeight: window.__encH, resizeQuality: 'high' });
    const frame = new VideoFrame(bmp, { timestamp: Math.round(tsMs * 1000), duration: Math.round(durMs * 1000) });
    st.encoder.encode(frame, { keyFrame: key, avc: { quantizer: window.__encQp } });
    frame.close();
    bmp.close();
    while (st.encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 10));
    if (st.error) throw new Error(st.error);
  };
  window.__encFinish = async () => {
    const st = window.__enc;
    await st.encoder.flush();
    st.encoder.close();
    if (st.error) throw new Error(st.error);
    const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    return { description: toB64(st.description), chunks: st.chunks.map((c) => ({ b: toB64(c.b), key: c.key, ts: c.ts })) };
  };`;

async function main() {
  const videos = ONLY.length ? VIDEOS.filter((v) => ONLY.includes(v.id)) : VIDEOS;
  if (ONLY.length && videos.length !== ONLY.length) throw new Error(`知らない動画のid: ${ONLY.filter((id) => !VIDEOS.some((v) => v.id === id)).join(', ')}`);
  let workDir = null;
  const profile = mkdtempSync(path.join(tmpdir(), 'compstack-help-video-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--lang=ja',
    // 画面の細かさはここで決める（2026-12-04）。Emulationで指定した倍率は静止画の撮影には効くが、録画（Page.startScreencast）は
    // 実寸（横375px）のまま届き、それを引き伸ばしていたので文字がギザギザだった。ブラウザ自体をこの倍率の画面として起動すると録画も細かくなる
    `--force-device-scale-factor=${DPR}`, 'about:blank',
  ], { stdio: 'ignore' });
  try {
    const ws = new WebSocket(await connect(profile));
    await withTimeout(new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('Chromeにつなげませんでした')), { once: true });
    }), 'WebSocket');
    const cdp = cdpClient(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const evaluate = async (expression, ms) => {
      const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, ms);
      if (res.exceptionDetails) throw new Error(`ページ内のエラー: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
      return res.result.value;
    };
    const load = async () => {
      const loaded = cdp.once('Page.loadEventFired');
      await cdp.send('Page.navigate', { url: BASE });
      await loaded;
      await sleep(900);
    };
    const overlay = readFileSync(path.join(here, 'overlay.js'), 'utf8');
    const seed = readFileSync(path.join(here, 'seed.js'), 'utf8');

    // 途中で失敗した時に今の動画を壊さないよう、一時フォルダに全部作ってから最後に入れ替える
    const outDir = path.join(root, 'help-img');
    // 置き場所と同じドライブに作る（別のドライブだと最後の入れ替え(rename)が失敗するため。Codexレビュー指摘）
    workDir = mkdtempSync(path.join(root, '.help-video-work-'));
    const dataPath = path.join(root, 'js', 'help-videos.js');
    const data = {};
    for (const video of videos) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: video.height, deviceScaleFactor: 0, mobile: true /* 倍率は起動時の --force-device-scale-factor のまま（高い動画は書き出す時に縮める） */ });
      // 毎回まっさらな見本データから始める（前の台本で足した予定などを持ち越さない）
      await load();
      await evaluate('localStorage.clear()');
      await evaluate(seed);
      await load();
      await evaluate(FIND_HELPER);
      await evaluate(`(async () => { ${video.prepare} })()`);
      await sleep(700);
      await evaluate(`document.querySelector('.bottom-nav').style.display = 'none';`);
      await evaluate(overlay);
      await evaluate('window.__H.veil(1)'); // 黒から始める（繰り返しのつなぎ目を自然に）
      await sleep(300);

      // 台本を動かしている間、画面が変わるたびにChromeから届く画像（screencast）を集める（届いた時刻で再生の速さを実際と揃える）
      const frames = [];
      cdp.on('Page.screencastFrame', (p) => {
        frames.push({ t: p.metadata.timestamp * 1000, data: p.data });
        cdp.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
      await sleep(300);
      const shot0 = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 }); // 最初の場面（変化が無いと届かないため）
      const start = Date.now();
      frames.unshift({ t: start, data: shot0.data });
      let posterB64 = null;
      try {
        await evaluate(`(async () => { const H = window.__H; await H.fadeIn(); await H.sleep(300); ${video.script}
          await H.sleep(1500); })()`, SCRIPT_TIMEOUT_MS);
        // 最後の場面を静止画に（黒く消える前）
        posterB64 = (await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 82 })).data;
        await evaluate('window.__H.fadeOut()');
        await sleep(150);
      } finally {
        await cdp.send('Page.stopScreencast');
        cdp.on('Page.screencastFrame', null);
      }
      const end = Date.now();
      // 撮り始める前に届いた分を除き、時刻順に並べる
      for (let i = frames.length - 1; i > 0; i--) if (frames[i].t < start) frames.splice(i, 1);
      frames.sort((x, y) => x.t - y.t);

      // H.264にする（フレームごとの長さは撮った時刻の差、最後のフレームは終わりまで）
      await evaluate(ENCODER_HELPER);
      const dpr = dprFor(video.height);
      const w = Math.round(WIDTH * dpr / 2) * 2, h = Math.round(video.height * dpr / 2) * 2; // H.264は偶数の大きさ
      await evaluate(`window.__encStart(${w}, ${h}, ${QP})`);
      let lastKeyAt = -Infinity;
      // フレームの境目の時刻を先に丸めてから差をとる（1つずつ丸めると誤差がたまる）
      const bounds = [...frames.map((f) => Math.round(f.t - start)), Math.round(end - start)];
      const durations = frames.map((f, i) => Math.max(1, bounds[i + 1] - bounds[i]));
      const inputTs = [];
      let ts = 0;
      for (let i = 0; i < frames.length; i++) {
        const key = ts - lastKeyAt >= 3000; // 3秒ごとにキーフレーム
        if (key) lastKeyAt = ts;
        inputTs.push(Math.round(ts * 1000));
        await evaluate(`window.__encFrame(${JSON.stringify(frames[i].data)}, ${ts}, ${durations[i]}, ${key})`);
        ts += durations[i];
      }
      const enc = await evaluate('window.__encFinish()', SCRIPT_TIMEOUT_MS);
      if (enc.chunks.length !== frames.length) throw new Error(`${video.id}: フレーム数が合いません（${frames.length}枚→${enc.chunks.length}）`);
      // このmp4の書き出しは表示順＝符号化順が前提（ctts無し）。出てきた順番が入れた順番と違えば止める（Codexレビュー指摘）
      enc.chunks.forEach((c, i) => { if (c.ts !== inputTs[i]) throw new Error(`${video.id}: フレームの順番が入れ替わっています（${i}番目）`); });
      const mp4 = buildMp4({
        width: w, height: h,
        avcC: Buffer.from(enc.description, 'base64'),
        samples: enc.chunks.map((c, i) => ({ data: Buffer.from(c.b, 'base64'), durationMs: durations[i], key: c.key })),
      });
      writeFileSync(path.join(workDir, `${video.id}.mp4`), mp4);
      writeFileSync(path.join(workDir, `${video.id}.webp`), Buffer.from(posterB64, 'base64'));
      data[video.id] = { w: WIDTH, h: video.height };
      console.log(`${video.id}: ${(ts / 1000).toFixed(1)}秒・${frames.length}フレーム・${Math.round(mp4.length / 1024)}KB`);
    }
    ws.close();

    // ここまで全部成功した時だけ入れ替える（idを指定した時は、その動画だけ）。
    // 大きさのデータ(help-videos.js)も先に作っておき、入れ替えの途中で失敗したら元のファイルに戻す（Codexレビュー指摘）
    let all = {};
    if (ONLY.length && existsSync(dataPath)) {
      const m = readFileSync(dataPath, 'utf8').match(/const HELP_VIDEOS = (\{[\s\S]*\});/);
      if (m) all = JSON.parse(m[1]);
    }
    for (const v of VIDEOS) if (data[v.id]) all[v.id] = data[v.id];
    const ordered = Object.fromEntries(VIDEOS.filter((v) => all[v.id]).map((v) => [v.id, all[v.id]]));
    writeFileSync(path.join(workDir, 'help-videos.js'), '// 自動生成（tools/help-shots/record.mjs）。手で直さず、スクリプトを流し直すこと。\n'
      + '// 動画は help-img/<id>.mp4、最後の場面の静止画は help-img/<id>.webp。w/hは画面の大きさ(CSS px)。\n'
      + `const HELP_VIDEOS = ${JSON.stringify(ordered, null, 2)};\n`);
    mkdirSync(outDir, { recursive: true });
    const moves = videos.flatMap((v) => ['mp4', 'webp'].map((ext) => [path.join(workDir, `${v.id}.${ext}`), path.join(outDir, `${v.id}.${ext}`)]));
    moves.push([path.join(workDir, 'help-videos.js'), dataPath]);
    const done = []; // [退避したファイル or null, 置き場所]
    try {
      for (const [src, dest] of moves) {
        let bak = null;
        if (existsSync(dest)) { bak = path.join(workDir, `bak-${done.length}`); renameSync(dest, bak); }
        done.push([bak, dest]);
        renameSync(src, dest);
      }
    } catch (e) {
      for (const [bak, dest] of done.reverse()) {
        try { rmSync(dest, { force: true }); if (bak) renameSync(bak, dest); } catch (e2) { console.error(`元に戻せませんでした: ${dest}（${bak}に残っています）`); }
      }
      throw e;
    }
    // 全部入れ替えられたので、退避した古いファイルごと作業フォルダを消す
    rmSync(workDir, { recursive: true, force: true });
    workDir = null;
    console.log(`動画${videos.length}本: ${videos.map((v) => `help-img/${v.id}.mp4`).join(', ')}`);
  } finally {
    chrome.kill();
    await sleep(500);
    try { rmSync(profile, { recursive: true, force: true }); } catch (e) { /* 使用中なら残す */ }
    // 失敗した時も作りかけの動画を残さない（ただし元に戻せなかった退避ファイルがある時は残す）
    if (workDir) { try { if (!readdirSync(workDir).some((f) => f.startsWith('bak-'))) rmSync(workDir, { recursive: true, force: true }); } catch (e) { /* 残す */ } }
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
