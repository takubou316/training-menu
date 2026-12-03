// 使い方（ヘルプ）に載せるスクショを撮り直すスクリプト（2026-12-03〜）。
//
// 使い方: アプリをローカルで開いた状態（例: serve.bat で http://localhost:8081/）で
//   node tools/help-shots/capture.mjs [http://localhost:8081/]
// 撮影専用の空のChrome（ヘッドレス）でアプリを開き、seed.js の見本データを入れてから各画面を撮る。
// 出力: help-img/<id>.webp（2倍の解像度）と js/help-shots.js（画像の大きさと、印を付ける場所の位置＝画像に対する%）。
// **画面の作りを変えたらこのスクリプトを流し直す**（印の位置も一緒に作り直される）。
// 印を付ける場所はセレクタで指定するので、見つからない時はエラーで止まる（古い位置のまま残さないため）。

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, renameSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const BASE = process.argv[2] || 'http://localhost:8081/';
const TIMEOUT_MS = 20000; // CDPの1回の操作・ページ読み込みを待つ上限（固まったまま後片付けされないのを防ぐ）
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];

// ===== 撮る画面の一覧 =====
// prepare: 撮る前にページの中で実行するJS（毎回ページを読み込み直してから）
// clip: 画像にする範囲（from の上端〜to の下端、横は画面幅いっぱい）。viewport: true なら見えている画面そのまま
// targets: 印を付ける場所。'セレクタ' か { sel, text(この文字を含む一番小さい要素), nth, within(この中から探す) }
const CLEAR = 'if (typeof currentSession !== "undefined" && currentSession) clearActiveWorkoutState();';
const SHOTS = [
  {
    id: 'home',
    prepare: `${CLEAR} showScreen('mode');`,
    clip: { from: '.app-header', to: '#mode-cards-details' },
    targets: {
      help: { sel: '.header-actions button', text: '使い方' },
      weight: '#home-bodyweight-section',
      waist: '#home-waist-section',
      quick: '#home-quick-section',
      today: '#today-focus-section',
      start: { sel: '#today-focus-section button', text: '始める' },
      other: '#mode-cards-details',
    },
  },
  {
    id: 'weekly',
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="weekly"]').click();`,
    clip: { from: '#screen-weekly .screen-title-row', to: '#template-manage-add-btn' },
    targets: {
      list: '#routine-list',
      add: '#routine-add-btn',
      templates: '#template-manage-list',
    },
  },
  {
    id: 'weekly-sheet',
    viewport: true,
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="weekly"]').click(); document.querySelector('#routine-list .routine-card').click();`,
    targets: {
      what: '#routine-sheet .segmented',
      when: { sel: '#routine-sheet .choice-chips', nth: 0 },
      perDay: { sel: '#routine-sheet .choice-chips', nth: 1 },
      pause: '#routine-sheet .routine-sheet-manage',
    },
  },
  {
    id: 'record',
    // 見本の記録は前の月に多いので、スタンプが並ぶ前の月を見せる（月初めに撮っても寂しくならないように）
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="record"]').click(); document.getElementById('cal-prev-month').click();`,
    clip: { from: '#screen-record .record-heading-row', to: '.cal-legend' },
    targets: {
      streak: '#training-streak-summary',
      tabs: '#screen-record .primary-tabs',
      calendar: '#cal-grid',
      view: '.view-mode-icon-toggle',
    },
  },
  {
    id: 'graph',
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="record"]').click(); document.getElementById('tab-graph-btn').click();`,
    clip: { from: '#screen-record .primary-tabs', to: { sel: '#graph-tab-content .menu-block', nth: 0 } },
    targets: {
      week: { sel: '#graph-tab-content .menu-block', nth: 0 },
    },
  },
  {
    id: 'knowledge',
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="knowledge"]').click();`,
    clip: { from: '#screen-knowledge .screen-title-row', to: '#knowledge-category-filters' },
    targets: {
      tip: '#knowledge-today-tip',
      search: '#knowledge-search',
      filters: '#knowledge-category-filters',
    },
  },
  {
    id: 'setup',
    prepare: `${CLEAR} showScreen('mode'); document.getElementById('mode-request-btn').click();`,
    clip: { from: '#screen-setup .screen-title-row', to: '#generate-btn' },
    targets: {
      pain: '#screen-setup .precheck-group',
      parts: { sel: '#screen-setup fieldset', nth: 1 },
      equipment: { sel: '#screen-setup fieldset', nth: 2 },
      time: { sel: '#screen-setup fieldset', nth: 3 },
      level: { sel: '#screen-setup fieldset', nth: 4 },
      goal: { sel: '#screen-setup fieldset', nth: 5 },
    },
  },
  {
    id: 'custom',
    prepare: `${CLEAR} showScreen('mode'); document.getElementById('mode-custom-btn').click();
      applyCustomTemplate(loadCustomTemplates().find((t) => t.id === 'demo-template')); renderCustomScreen();`,
    clip: { from: { sel: '#screen-custom > h3', nth: 0 }, to: '#custom-generate-btn' },
    targets: {
      format: '#custom-format-toggle',
      target: { sel: '#custom-exercise-list .custom-target-chevron', nth: 0 },
      add: '#custom-add-exercise-btn',
      save: '#custom-save-template-btn',
    },
  },
  {
    id: 'menu',
    prepare: `${CLEAR} showScreen('mode'); document.getElementById('mode-custom-btn').click();
      applyCustomTemplate(loadCustomTemplates().find((t) => t.id === 'demo-template')); renderCustomScreen();
      document.getElementById('custom-generate-btn').click();`,
    clip: { from: '#screen-menu .screen-title-row', to: '#menu-content .warmup-sets-toggle' },
    targets: {
      time: { sel: '#menu-content .menu-block', nth: 1 },
      warmupSets: '#menu-content .warmup-sets-toggle',
    },
  },
  {
    id: 'menu-list',
    prepare: `${CLEAR} showScreen('mode'); document.getElementById('mode-custom-btn').click();
      applyCustomTemplate(loadCustomTemplates().find((t) => t.id === 'demo-template')); renderCustomScreen();
      document.getElementById('custom-generate-btn').click();`,
    clip: { from: '#menu-content .reorder-list', to: { sel: '#menu-content .button-row', nth: 0 } },
    targets: {
      reorder: '#menu-content .reorder-toolbar',
      add: { sel: '#menu-content button', text: '種目を追加' },
    },
  },
  {
    id: 'log',
    prepare: `${CLEAR} startRoutine('demo-r-menu'); window.scrollTo(0, 0);
      document.querySelector('#screen-log details.section-toggle').open = false;`,
    clip: { from: '.log-title-row', to: { sel: '#screen-log .exercise-card .set-row', nth: 1 } },
    targets: {
      warmup: '#screen-log details.section-toggle > summary',
      suggestion: { sel: '#screen-log .ex-note', nth: 0 },
      warmupSet: '#screen-log .set-row-warmup',
      done: { sel: '#screen-log .set-row .done-toggle', nth: 1 },
      weight: { sel: '.slider-field', nth: 0, within: { sel: '#screen-log .set-row', nth: 1 } },
      reps: { sel: '.slider-field', nth: 1, within: { sel: '#screen-log .set-row', nth: 1 } },
    },
  },
  {
    id: 'log-hold',
    prepare: `${CLEAR} startRoutine('demo-r-menu');`,
    clip: { from: { sel: '#screen-log .exercise-card', nth: 2 }, to: { sel: '.set-row', nth: 0, within: { sel: '#screen-log .exercise-card', nth: 2 } } },
    targets: {
      timer: { sel: '.hold-timer-btn', nth: 0, within: { sel: '#screen-log .exercise-card', nth: 2 } },
      sec: { sel: '.slider-value-editable', nth: 0, within: { sel: '#screen-log .exercise-card', nth: 2 } },
    },
  },
  {
    id: 'log-cardio',
    prepare: `${CLEAR} startRoutine('demo-r-menu');`,
    clip: { from: { sel: '#screen-log .exercise-card', nth: 3 }, to: '#finish-workout-btn' },
    targets: {
      timer: '#screen-log .cardio-timer-btn',
      rpe: '#screen-log .cardio-rpe-field',
      finish: '#finish-workout-btn',
    },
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

// 起動したChromeが自分で選んだポート（--remote-debugging-port=0）をプロファイルのDevToolsActivePortから読む。
// 決め打ちのポートだと、そのポートを使っている別のChromeにつないで中身を書き換えてしまうおそれがある（Codexレビュー指摘）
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

function withTimeout(promise, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`時間切れ: ${label}`)), TIMEOUT_MS); }),
  ]).finally(() => clearTimeout(timer));
}

function cdpClient(ws) {
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  // 接続が切れたら待っている操作をすべて失敗させる（待ち続けて後片付けに進めなくなるのを防ぐ）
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
    } else if (msg.method && listeners.has(msg.method)) {
      listeners.get(msg.method).splice(0).forEach((fn) => fn(msg.params));
    }
  });
  return {
    send: (method, params = {}) => withTimeout(new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    }), method),
    once: (method) => withTimeout(new Promise((resolve) => {
      if (!listeners.has(method)) listeners.set(method, []);
      listeners.get(method).push(resolve);
    }), method),
  };
}

async function main() {
  const profile = mkdtempSync(path.join(tmpdir(), 'compstack-help-shots-'));
  const chrome = spawn(findChrome(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--lang=ja', 'about:blank',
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
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });

    const evaluate = async (expression) => {
      const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw new Error(`ページ内のエラー: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
      return res.result.value;
    };
    const load = async () => {
      const loaded = cdp.once('Page.loadEventFired');
      await cdp.send('Page.navigate', { url: BASE });
      await loaded;
      await sleep(900);
    };

    await load();
    await evaluate(readFileSync(path.join(here, 'seed.js'), 'utf8'));

    // ページの中で使う、場所を探す関数（印の位置は画像の左上を0とした%で返す）
    const helper = `
      window.__helpFind = (t, root = document) => {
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
      };
      window.__helpRect = (t, fixed) => {
        const r = window.__helpFind(t).getBoundingClientRect();
        const dy = fixed ? 0 : window.scrollY;
        return { x: r.left, y: r.top + dy, w: r.width, h: r.height };
      };`;

    // 途中で失敗した時に今の画像と位置データを壊さないよう、一時フォルダに全部撮ってから最後に入れ替える（Codexレビュー指摘）
    const outDir = path.join(root, 'help-img');
    const workDir = mkdtempSync(path.join(tmpdir(), 'compstack-help-img-'));
    const data = {};
    for (const shot of SHOTS) {
      await load();
      await evaluate(helper);
      await evaluate(`(async () => { ${shot.prepare} })()`);
      await sleep(700);
      // 下のメニューは画像の途中に重なるので、見えている画面そのままを撮る時以外は隠す
      if (!shot.viewport) await evaluate(`document.querySelector('.bottom-nav').style.display = 'none'; window.scrollTo(0, 0);`);
      await sleep(200);
      const measured = await evaluate(`(() => {
        const shot = ${JSON.stringify(shot)};
        const fixed = !!shot.viewport;
        let clip;
        if (fixed) {
          clip = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
        } else {
          const a = window.__helpRect(shot.clip.from), b = window.__helpRect(shot.clip.to);
          const top = Math.max(0, a.y - 8);
          clip = { x: 0, y: top, w: document.documentElement.clientWidth, h: b.y + b.h + 12 - top };
        }
        const targets = {};
        for (const [k, t] of Object.entries(shot.targets)) {
          const r = window.__helpRect(t, fixed);
          if (r.y < clip.y - 1 || r.y + r.h > clip.y + clip.h + 1 || r.x < clip.x - 1 || r.x + r.w > clip.x + clip.w + 1) {
            throw new Error('範囲の外: ' + shot.id + '.' + k);
          }
          const pct = (v) => Math.round(v * 1000) / 10;
          targets[k] = [pct(r.x / clip.w), pct((r.y - clip.y) / clip.h), pct(r.w / clip.w), pct(r.h / clip.h)];
        }
        return { clip, targets };
      })()`);
      const { clip } = measured;
      const shotRes = await cdp.send('Page.captureScreenshot', {
        format: 'webp', quality: 82, captureBeyondViewport: !shot.viewport,
        clip: { x: clip.x, y: clip.y, width: clip.w, height: clip.h, scale: 1 },
      });
      writeFileSync(path.join(workDir, `${shot.id}.webp`), Buffer.from(shotRes.data, 'base64'));
      data[shot.id] = { w: Math.round(clip.w), h: Math.round(clip.h), targets: measured.targets };
      console.log(`${shot.id}: ${Math.round(clip.w)}x${Math.round(clip.h)}`);
    }

    const js = `// 自動生成（tools/help-shots/capture.mjs）。手で直さず、スクリプトを流し直すこと。\n`
      + `// 画像は help-img/<id>.webp。w/hは画面上の大きさ(px)、targetsは印を付ける場所 [左, 上, 幅, 高さ]（画像に対する%）。\n`
      + `const HELP_SHOTS = ${JSON.stringify(data, null, 2)};\n`;
    ws.close();
    // ここまで全部成功した時だけ入れ替える
    rmSync(outDir, { recursive: true, force: true });
    try {
      renameSync(workDir, outDir);
    } catch (e) { // 別のドライブ等で移動できない時は写す
      mkdirSync(outDir, { recursive: true });
      for (const shot of SHOTS) writeFileSync(path.join(outDir, `${shot.id}.webp`), readFileSync(path.join(workDir, `${shot.id}.webp`)));
      rmSync(workDir, { recursive: true, force: true });
    }
    writeFileSync(path.join(root, 'js', 'help-shots.js'), js);
    console.log(`画像${SHOTS.length}枚: ${SHOTS.map((x) => `help-img/${x.id}.webp`).join(', ')}`);
  } finally {
    chrome.kill();
    await sleep(500);
    try { rmSync(profile, { recursive: true, force: true }); } catch (e) { /* 使用中なら残す */ }
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
