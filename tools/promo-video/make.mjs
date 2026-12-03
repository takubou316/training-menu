// Compstack の紹介動画（約3分、BGMつき）を作るスクリプト（2026-12-03〜）。
//
// 使い方: アプリをローカルで開いた状態（serve.bat で http://localhost:8081/）で
//   node tools/promo-video/make.mjs [land] [port]
// land = 横長1920×1080（YouTube・SNS用）、port = 縦長1080×1920（スマホで見る・送る用）、app = アプリの使い方に入れる版
// （720×1280・音なし、help-img/promo.mp4 と promo.webp。これだけはgitに入れる）。指定が無ければ全部。
// 撮影専用の空のChrome（ヘッドレス）で、舞台のページ（stage.html）の中のスマホ枠にアプリを入れ、見本データ（../help-shots/seed.js）で
// 下の SCENES の台本どおりに操作しながら録画する。字幕は舞台のページに出す。印と指は使い方の動画と同じ ../help-shots/overlay.js。
// 映像はページ内のWebCodecs（H.264）、BGMは bgm/sorairo-pop.mp3 を動画の長さに伸ばして（ループ版の曲）AACにし、
// ../help-shots/mp4.mjs で1つのmp4にする。出力: tools/promo-video/out/compstack-promo-<land|port>.mp4
// **BGMの音楽ファイルと出来上がりの動画はgitに入れない**（.gitignore。曲の配布条件で、音楽ファイル単体の公開が禁止のため）。
// BGM: 「空色ポップ」by shimtone（OpenTracks（旧DOVA-SYNDROME）https://opentracks.com/bgm/detail/11019 、背景音楽として商用可・クレジット原則不要）

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMp4 } from '../help-shots/mp4.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const BASE = 'http://localhost:8081/';
// app = アプリの「使い方」に入れる版（縦長の舞台を720×1280に縮め、音なし。help-img/promo.mp4 と静止画 promo.webp に書く）。
// 音なしにするのは、軽くするためと、BGMの曲を公開リポジトリ（GitHub Pages）の中に置かないため（曲の配布条件）
const LAYOUTS = {
  land: { w: 1920, h: 1080 },
  port: { w: 1080, h: 1920 },
  app: { w: 1080, h: 1920, stage: 'port', out: { w: 720, h: 1280 }, qp: 27, audio: false },
};
const ONLY = process.argv.slice(2).filter((a) => LAYOUTS[a]);
const QP = Number(process.env.PROMO_QP) || 22; // 小さいほど高画質・大きいファイル（スマホの画面の細かい文字が崩れないよう低め）
const SCALE = 2; // 2倍の細かさで描いて縮める（文字の輪郭をくっきりさせる）
const BGM = 'tools/promo-video/bgm/sorairo-pop.mp3';
const TIMEOUT_MS = 30000;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// ===== 台本 =====
// アプリの中で動かすJS（H = overlay.js の window.__H、アプリの関数はそのまま呼べる）
const CLEAR = 'if (typeof currentSession !== "undefined" && currentSession) clearActiveWorkoutState(); closeHelp && closeHelp();';
const OPEN_CUSTOM = `${CLEAR} showScreen('mode'); document.getElementById('mode-custom-btn').click();
  applyCustomTemplate(loadCustomTemplates().find((t) => t.id === 'demo-template')); renderCustomScreen();`;
const SCENES = [
  {
    // 本物の「初めて開いた直後」の画面（データが空、クラウド同期の小窓が出る）。次の場面の前に見本データへ入れ替える
    step: 'START', title: '登録なしで、<br>すぐに使える', sub: 'ログインしなくても、<br>記録はこのスマホの中に保存される。',
    script: `
      await H.sleep(1600);
      await H.spot('#sync-choice-skip-btn', 'このまま使うなら');
      await H.sleep(1400); H.clear();
      await H.tap('#sync-choice-skip-btn');
      await H.sleep(1200);
      await H.scrollTo('#mode-request-btn');
      await H.sleep(400);
      await H.spot('#mode-request-btn', 'まずはここから');
      await H.sleep(1800); H.clear();
      await H.tap('#mode-request-btn');
      await H.sleep(1200);`,
  },
  {
    reseed: true, // ここから見本データ（seed.js）の入った状態で撮る
    step: 'MENU', title: '部位と時間を選ぶだけで<br>メニューが完成', sub: '使える器具・レベル・目的に合わせて、<br>準備運動から整理運動まで自動で組み立て。',
    prepare: `${CLEAR} showScreen('mode'); document.getElementById('mode-request-btn').click(); window.scrollTo(0, 0);`,
    script: `
      const fs = (n) => ({ sel: '#screen-setup fieldset', nth: n });
      await H.sleep(800);
      await H.tap({ sel: 'label', text: '胸', within: fs(1) });
      await H.sleep(250);
      await H.tap({ sel: 'label', text: '脚', within: fs(1) });
      await H.sleep(250);
      await H.tap({ sel: 'label', text: 'ダンベル', within: fs(2) });
      await H.sleep(300);
      const sel = H.find('#minutes-select');
      await H.tap(sel, { click: false });
      sel.value = '45'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      await H.sleep(700);
      await H.spot('#generate-btn', 'ここを押すだけ');
      await H.sleep(700); H.clear();
      await H.tap('#generate-btn');
      await H.sleep(1600);
      for (let i = 0; i < 4; i++) { await H.scrollBy(260); await H.sleep(900); }
      await H.sleep(600);`,
  },
  {
    step: 'CUSTOM', title: 'いつものメニューは<br>自分で組んで保存', sub: '回数・セット数・休憩を種目ごとに。<br>サーキット形式にも切り替えられる。',
    prepare: `${OPEN_CUSTOM} const l = document.getElementById('custom-format-toggle'); window.scrollTo(0, l.getBoundingClientRect().top + window.scrollY - 70);`,
    script: `
      await H.sleep(900);
      await H.tap({ sel: '#custom-exercise-list .custom-target-btn', nth: 1 });
      await H.sleep(900);
      await H.wheel({ sel: '#custom-target-sheet .number-wheel-track', nth: 0 }, 25);
      await H.sleep(900);
      await H.tap({ sel: '#custom-target-sheet button.sheet-done-btn' });
      await H.sleep(900);
      await H.tap('[data-custom-format="circuit"]');
      await H.sleep(1800);
      await H.tap('[data-custom-format="sets"]');
      await H.sleep(1200);`,
  },
  {
    step: 'PLAN', title: '毎日・一日おき・曜日で<br>予定を組める', sub: 'やったかどうかは、<br>記録から自動でチェック。',
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="weekly"]').click(); window.scrollTo(0, 0);`,
    script: `
      await H.sleep(900);
      await H.spot('#routine-list', '今日やる・済みがひと目で');
      await H.sleep(2200); H.clear();
      await H.tap({ sel: '#routine-list .routine-card', text: 'いつものメニュー' });
      await H.sleep(900);
      await H.tap('[data-routine-freq="weekdays"]');
      await H.sleep(500);
      await H.tap('[data-routine-weekday="0"]');
      await H.sleep(300);
      await H.tap('[data-routine-weekday="4"]');
      await H.sleep(1200);
      await H.tap('[data-routine-freq="alternate"]');
      await H.sleep(1200);
      await H.tap('#routine-sheet [data-routine-cancel]');
      await H.sleep(900);`,
  },
  {
    step: 'HOME', title: '開けば、<br>今日やることがわかる', sub: '組んだ予定が、ホームに出る。<br>体重も、ちょこっとやった運動も、ここで記録。',
    prepare: `${CLEAR} showScreen('mode'); window.scrollTo(0, 0);`,
    script: `
      await H.sleep(1200);
      await H.spot('#home-bodyweight-section', '毎日の体重');
      await H.sleep(1800);
      await H.spot('#home-quick-section', 'ちょこっと記録');
      await H.sleep(800); H.clear();
      await H.tap('[data-quick-log]');
      await H.sleep(1500);
      await H.spot('#today-focus-section', '今日の予定');
      await H.sleep(2600); H.clear();
      await H.sleep(500);`,
  },
  {
    step: 'WORKOUT', title: '前回の記録から<br>今日の目安を提案', sub: '回数は指で流して、重さはつまみで。<br>キーボードの入力はいらない。',
    // ここから「記録して終了」まで1回のトレーニングを続ける。今日の記録は消しておく（最後にスタンプが付く所を見せる）
    prepare: `${CLEAR} deleteSession('demo-walk-0'); refreshTrainingStreak(); startRoutine('demo-r-menu');
      document.querySelector('#screen-log details.section-toggle').open = false;
      document.querySelectorAll('#screen-log .set-row-warmup .done-toggle').forEach((b) => b.click());
      endRestTimer(); window.scrollTo(0, 0);`,
    script: `
      const row = { sel: '#screen-log .set-row:not(.set-row-warmup)', nth: 0 };
      await H.sleep(700);
      await H.spot({ sel: '#screen-log .ex-note', nth: 0 }, '前回の記録と今日の目安');
      await H.sleep(2600); H.clear();
      await H.scrollTo(row);
      const w = H.find({ sel: 'input[type=range]', within: { sel: '.slider-field', nth: 0, within: row } });
      await H.slider(w, Number(w.value) + 2);
      await H.sleep(400);
      await H.wheel({ sel: '.number-wheel-track', nth: 0, within: row }, 12);
      await H.sleep(900);`,
  },
  {
    step: 'WORKOUT', title: '「完了」を押すと<br>休憩タイマーが自動で', sub: '終わりが近づくと音でお知らせ。<br>そのまま次のセットへ。',
    script: `
      const row = { sel: '#screen-log .set-row:not(.set-row-warmup)', nth: 0 };
      await H.sleep(500);
      await H.spot({ sel: '.done-toggle', within: row }, '1セット終えたら');
      await H.sleep(600); H.clear();
      await H.tap({ sel: '.done-toggle', within: row });
      await H.sleep(4200);
      await H.tap('#rest-timer-end');
      await H.sleep(1200);`,
  },
  {
    step: 'WORKOUT', title: 'プランクなどは<br>計測タイマーで', sub: '5秒の準備のあと、計測スタート。<br>測った秒数がそのまま記録に。',
    script: `
      const card = { sel: '#screen-log .exercise-card', nth: 2 };
      await H.scrollTo(card, 'start');
      await H.sleep(500);
      await H.tap({ sel: '.hold-timer-btn', nth: 0, within: card });
      await H.sleep(9500);
      await H.tap('#hold-timer-cancel');
      await H.sleep(1500);`,
  },
  {
    step: 'CARDIO', title: 'ウォーキングは<br>時間と距離を記録', sub: '目標の時間に届いたらお知らせ。<br>消費カロリーの目安も。',
    prepare: `const ex = currentSession.exercises.find((e) => e.type === 'cardio');
      ex.duration = '1194'; ex.distance = '1.6'; renderLog(currentSession); updateFinishButtonState();
      const c = document.querySelector('#screen-log .cardio-timer-btn'); window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - 260);`,
    script: `
      await H.sleep(700);
      await H.tap('#screen-log .cardio-timer-btn');
      await H.sleep(9000);
      await H.tap('#cardio-timer-stop');
      await H.sleep(900);
      await H.tap({ sel: 'label', text: '3', within: '#screen-log .cardio-rpe-field' });
      await H.sleep(1200);`,
  },
  {
    step: 'RECORD', title: 'やった日は<br>カレンダーにスタンプ', sub: '続いた日数も、ひと目でわかる。',
    prepare: `document.querySelectorAll('#screen-log .done-toggle').forEach((b) => { const cb = b.querySelector('input'); if (cb && !cb.checked) b.click(); });
      endRestTimer(); updateFinishButtonState(); window.scrollTo(0, document.body.scrollHeight);`,
    script: `
      await H.sleep(600);
      await H.spot('#finish-workout-btn', '最後に押す');
      await H.sleep(700); H.clear();
      await H.tap('#finish-workout-btn');
      await H.sleep(1000);
      await H.spot('#cal-grid .cal-day.is-today', '今日にスタンプ');
      await H.sleep(2200);
      await H.spot('#training-streak-summary', '続いた日数');
      await H.sleep(2200); H.clear();
      await H.sleep(400);`,
  },
  {
    step: 'GRAPH', title: '体重や種目の伸びを<br>グラフで', sub: '週のまとめで、<br>部位ごとのセット数もわかる。',
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="record"]').click(); document.getElementById('tab-graph-btn').click();
      const g = document.getElementById('graph-tab-content'); window.scrollTo(0, g.getBoundingClientRect().top + window.scrollY - 70);`,
    script: `
      await H.sleep(2200);
      const svg = [...document.querySelectorAll('#graph-tab-content svg')].find((s) => s.querySelector('.chart-point'));
      if (!svg) throw new Error('グラフが見つかりません');
      await H.scrollTo(svg);
      await H.sleep(600);
      const pts = svg.querySelectorAll('.chart-point');
      await H.tap(pts[Math.floor(pts.length * 0.6)]);
      await H.sleep(2600);`,
  },
  {
    step: 'TIPS', title: 'トレーニングの<br>豆知識も', sub: '教科書をもとにした一般的な知識を、<br>キーワードや分類で探せる。',
    prepare: `${CLEAR} document.querySelector('.nav-btn[data-nav="knowledge"]').click(); window.scrollTo(0, 0);`,
    script: `
      await H.sleep(1500);
      await H.tap({ sel: '#knowledge-category-filters button', nth: 2 });
      await H.sleep(500);
      await H.scrollBy(260);
      await H.sleep(2200);`,
  },
  {
    step: 'HELP', title: '迷ったら「使い方」', sub: '操作の動画つき。<br>各画面の「？」で、その画面の説明が開く。',
    prepare: `${CLEAR} showScreen('mode'); window.scrollTo(0, 0);`,
    script: `
      await H.sleep(600);
      await H.tap({ sel: '.header-actions button', text: '使い方' });
      await H.sleep(4500);`,
  },
];

const CARD_OPEN = `<img src="../../icons/icon-512.png" alt=""><div class="name">Compstack</div>
  <div class="copy">筋トレの「今日なにやる？」に、<br>もう迷わない。</div><div class="note">メニュー作り・記録・予定を、ひとつのアプリで</div>`;
const CARD_END = `<img src="../../icons/icon-512.png" alt=""><div class="name">Compstack</div>
  <div class="copy">今日の1セットから、<br>積み上げよう。</div><div class="note">スマホのホーム画面に追加して使えます</div>`;

// ===== Chrome DevTools Protocol（record.mjs と同じ作り。依存ライブラリなし） =====
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`時間切れ: ${label}`)), ms); })]).finally(() => clearTimeout(timer));
}
function cdpClient(ws) {
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  const handlers = new Map();
  ws.addEventListener('close', () => { pending.forEach(({ reject }) => reject(new Error('Chromeとの接続が切れました'))); pending.clear(); });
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
    once: (method) => withTimeout(new Promise((resolve) => { if (!listeners.has(method)) listeners.set(method, []); listeners.get(method).push(resolve); }), method),
  };
}

const FIND_HELPER = readFileSync(path.join(root, 'tools/help-shots/record.mjs'), 'utf8').match(/const FIND_HELPER = `([\s\S]*?)`;/)[1];

// 舞台のページの中で使う、映像（H.264）と音（AAC）の符号化
const ENCODER_HELPER = `
  window.__b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  window.__encStart = async (width, height, qp) => {
    const st = { chunks: [], description: null, error: null, qp, width, height };
    window.__enc = st;
    st.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !st.description) {
          const d = meta.decoderConfig.description;
          st.description = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
        }
        const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b);
        st.chunks.push({ b, key: chunk.type === 'key', ts: chunk.timestamp });
      },
      error: (e) => { st.error = String(e); },
    });
    const config = { codec: 'avc1.42e02a', width, height, framerate: 30, bitrateMode: 'quantizer', avc: { format: 'avc' }, latencyMode: 'quality' };
    if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new Error('H.264の書き出しに対応していません');
    st.encoder.configure(config);
  };
  window.__encFrame = async (b64, tsMs, durMs, key) => {
    const st = window.__enc;
    const bmp = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + b64)).blob(), { resizeWidth: st.width, resizeHeight: st.height, resizeQuality: 'high' });
    const frame = new VideoFrame(bmp, { timestamp: Math.round(tsMs * 1000), duration: Math.round(durMs * 1000) });
    st.encoder.encode(frame, { keyFrame: key, avc: { quantizer: st.qp } });
    frame.close(); bmp.close();
    while (st.encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 10));
    if (st.error) throw new Error(st.error);
  };
  window.__encFinish = async () => {
    const st = window.__enc;
    await st.encoder.flush(); st.encoder.close();
    if (st.error) throw new Error(st.error);
    return { description: __b64(st.description), count: st.chunks.length };
  };
  window.__poster = async (b64, width, height) => {
    const bmp = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + b64)).blob(), { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
    const c = new OffscreenCanvas(width, height); c.getContext('2d').drawImage(bmp, 0, 0);
    return __b64(new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer()));
  };
  window.__encChunks = (from, n) => window.__enc.chunks.slice(from, from + n).map((c) => ({ b: __b64(c.b), key: c.key, ts: c.ts }));
  // BGMを動画の長さに伸ばし（ループ版の曲を繰り返す）、最初と最後をフェードしてAACにする
  window.__audio = async (url, durSec) => {
    const sr = 44100;
    const src = await new OfflineAudioContext(2, sr, sr).decodeAudioData(await (await fetch(url)).arrayBuffer());
    const len = Math.ceil(durSec * sr);
    const oc = new OfflineAudioContext(2, len, sr);
    const node = oc.createBufferSource(); node.buffer = src; node.loop = true;
    const g = oc.createGain();
    g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.8, 1.0);
    g.gain.setValueAtTime(0.8, Math.max(1.1, durSec - 4)); g.gain.linearRampToValueAtTime(0, durSec - 0.2);
    node.connect(g).connect(oc.destination); node.start();
    const out = await oc.startRendering();
    const frames = []; let asc = null; let err = null;
    const enc = new AudioEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !asc) {
          const d = meta.decoderConfig.description; asc = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
        }
        const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); frames.push(b);
      },
      error: (e) => { err = String(e); },
    });
    const cfg = { codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: 2, bitrate: 160000 };
    if (!(await AudioEncoder.isConfigSupported(cfg)).supported) throw new Error('AACの書き出しに対応していません');
    enc.configure(cfg);
    const L = out.getChannelData(0), R = out.getChannelData(1), F = 4096;
    for (let i = 0; i < len; i += F) {
      const n = Math.min(F, len - i);
      const data = new Float32Array(n * 2); data.set(L.subarray(i, i + n), 0); data.set(R.subarray(i, i + n), n);
      enc.encode(new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / sr) * 1e6), data }));
    }
    await enc.flush(); enc.close();
    if (err) throw new Error(err);
    if (!asc) asc = new Uint8Array([0x12, 0x10]); // AAC-LC・44.1kHz・ステレオ
    return { asc: __b64(asc), frames: frames.map(__b64), sampleRate: sr };
  };`;

async function main() {
  if (!existsSync(path.join(root, BGM))) throw new Error(`BGMがありません: ${BGM}（OpenTracksの「空色ポップ」を置く）`);
  const layouts = ONLY.length ? ONLY : Object.keys(LAYOUTS);
  const outDir = path.join(here, 'out');
  mkdirSync(outDir, { recursive: true });
  const profile = mkdtempSync(path.join(tmpdir(), 'compstack-promo-'));
  const work = mkdtempSync(path.join(root, '.promo-work-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--hide-scrollbars', '--lang=ja', '--autoplay-policy=no-user-gesture-required',
    `--force-device-scale-factor=${SCALE}`, 'about:blank'] /* 録画（screencast）はEmulationの倍率が効かず実寸で届くため、起動時に倍率を決める（2026-12-04） */, { stdio: 'ignore' });
  try {
    const ws = new WebSocket(await connect(profile));
    await withTimeout(new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', () => reject(new Error('Chromeにつなげませんでした')), { once: true }); }), 'WebSocket');
    const cdp = cdpClient(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    const evaluate = async (expression, ms) => {
      const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, ms);
      if (res.exceptionDetails) throw new Error(`ページ内のエラー: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
      return res.result.value;
    };
    const go = async (url) => { const loaded = cdp.once('Page.loadEventFired'); await cdp.send('Page.navigate', { url }); await loaded; await sleep(900); };
    const overlay = readFileSync(path.join(root, 'tools/help-shots/overlay.js'), 'utf8');
    const seed = readFileSync(path.join(root, 'tools/help-shots/seed.js'), 'utf8');

    for (const layout of layouts) {
      const L = LAYOUTS[layout];
      const { w, h } = L;
      const ow = L.out ? L.out.w : w, oh = L.out ? L.out.h : h;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 0, mobile: false });
      // まっさらな見本データ（iframeの中のアプリも同じlocalStorageを使う）
      await go(BASE);
      await evaluate('localStorage.clear()'); // 最初の場面は本物の「初めて開いた」状態。見本データは台本の途中（reseed）で入れる
      await go(`${BASE}tools/promo-video/stage.html?layout=${L.stage || layout}`);
      await evaluate(`S.load(${JSON.stringify(BASE)})`);
      await sleep(1500);
      const INJECT = `(() => { const w = S.win(); w.eval(${JSON.stringify(FIND_HELPER)}); w.eval(${JSON.stringify(overlay)}); w.__H.veil(0); })()`;
      await evaluate(INJECT);
      await evaluate(`S.card(${JSON.stringify(CARD_OPEN)})`);

      // 台本（舞台のページで動かす。アプリの中の処理は S.win().eval で）
      const timeline = `(async () => {
        const app = (code) => S.win().eval('(async () => { const H = window.__H; ' + code + '\\n})()');
        const scenes = ${JSON.stringify(SCENES)};
        await S.veil(false);
        await new Promise((r) => setTimeout(r, 4200));
        for (let i = 0; i < scenes.length; i++) {
          const sc = scenes[i];
          if (sc.reseed) {
            // 画面を暗くしている間に、見本データを入れてアプリを開き直す
            await S.dim(true);
            S.win().localStorage.clear(); S.win().eval(${JSON.stringify(seed)});
            await S.load(${JSON.stringify(BASE)}); await new Promise((r) => setTimeout(r, 1500));
            ${INJECT};
          }
          if (sc.prepare) { if (i > 0 && !sc.reseed) await S.dim(true); await app(sc.prepare); await new Promise((r) => setTimeout(r, 500)); }
          if (i === 0) await S.card(null);
          await S.cap(sc.step, sc.title, sc.sub);
          if ((sc.prepare || sc.reseed) && i > 0) await S.dim(false);
          await app(sc.script);
        }
        S.hideCap();
        await S.card(${JSON.stringify(CARD_END)});
        await new Promise((r) => setTimeout(r, 5200));
        await S.veil(true);
        await new Promise((r) => setTimeout(r, 300));
      })()`;

      // 画面が変わるたびに届く画像を、届いた時刻つきでファイルに書く（3分ぶんをメモリに持たない）
      const frames = [];
      const frameDir = path.join(work, layout);
      mkdirSync(frameDir, { recursive: true });
      cdp.on('Page.screencastFrame', (p) => {
        const file = path.join(frameDir, `${frames.length}.jpg`);
        writeFileSync(file, Buffer.from(p.data, 'base64'));
        frames.push({ t: p.metadata.timestamp * 1000, file });
        cdp.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 2, maxWidth: w * SCALE, maxHeight: h * SCALE });
      await sleep(300);
      const shot0 = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95 });
      const start = Date.now();
      const f0 = path.join(frameDir, 'first.jpg');
      writeFileSync(f0, Buffer.from(shot0.data, 'base64'));
      frames.unshift({ t: start, file: f0 });
      console.log(`${layout}: 録画中（約3分）…`);
      try {
        await evaluate(timeline, 400000);
      } finally {
        await cdp.send('Page.stopScreencast');
        cdp.on('Page.screencastFrame', null);
      }
      const end = Date.now();
      for (let i = frames.length - 1; i > 0; i--) if (frames[i].t < start) frames.splice(i, 1);
      frames.sort((x, y) => x.t - y.t);

      // 映像
      await evaluate(ENCODER_HELPER);
      await evaluate(`__encStart(${ow}, ${oh}, ${L.qp || QP})`);
      const bounds = [...frames.map((f) => Math.round(f.t - start)), Math.round(end - start)];
      const durations = frames.map((f, i) => Math.max(1, bounds[i + 1] - bounds[i]));
      const inputTs = [];
      let ts = 0, lastKey = -Infinity;
      for (let i = 0; i < frames.length; i++) {
        const key = ts - lastKey >= 2000;
        if (key) lastKey = ts;
        inputTs.push(Math.round(ts * 1000));
        await evaluate(`__encFrame(${JSON.stringify(readFileSync(frames[i].file).toString('base64'))}, ${ts}, ${durations[i]}, ${key})`, 60000);
        ts += durations[i];
      }
      const enc = await evaluate('__encFinish()', 120000);
      if (enc.count !== frames.length) throw new Error(`フレーム数が合いません（${frames.length}枚→${enc.count}）`);
      const chunks = [];
      for (let i = 0; i < enc.count; i += 200) chunks.push(...await evaluate(`__encChunks(${i}, 200)`, 60000));
      chunks.forEach((c, i) => { if (c.ts !== inputTs[i]) throw new Error(`フレームの順番が入れ替わっています（${i}番目）`); });

      // 音
      const audio = L.audio === false ? null : await evaluate(`__audio(${JSON.stringify(BASE + BGM)}, ${ts / 1000})`, 120000);
      const mp4 = buildMp4({
        width: ow, height: oh, avcC: Buffer.from(enc.description, 'base64'),
        samples: chunks.map((c, i) => ({ data: Buffer.from(c.b, 'base64'), durationMs: durations[i], key: c.key })),
        audio: audio && { sampleRate: audio.sampleRate, channels: 2, asc: Buffer.from(audio.asc, 'base64'), frames: audio.frames.map((f) => Buffer.from(f, 'base64')), frameSamples: 1024 },
      });
      const outFile = layout === 'app' ? path.join(root, 'help-img', 'promo.mp4') : path.join(outDir, `compstack-promo-${layout}.mp4`);
      if (layout === 'app') {
        // 再生前に出す静止画（最初のカードが出そろった所）
        const pf = frames.find((f) => f.t - start >= 3600) || frames[0];
        const webp = await evaluate(`__poster(${JSON.stringify(readFileSync(pf.file).toString('base64'))}, ${ow}, ${oh})`, 60000);
        writeFileSync(path.join(root, 'help-img', 'promo.webp'), Buffer.from(webp, 'base64'));
      }
      writeFileSync(outFile, mp4);
      console.log(`${layout}: ${(ts / 1000).toFixed(1)}秒・${frames.length}フレーム・${(mp4.length / 1024 / 1024).toFixed(1)}MB → ${path.relative(root, outFile)}`);
    }
    ws.close();
  } finally {
    chrome.kill();
    await sleep(500);
    try { rmSync(profile, { recursive: true, force: true }); } catch (e) { /* 使用中なら残す */ }
    try { rmSync(work, { recursive: true, force: true }); } catch (e) { /* 残す */ }
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
