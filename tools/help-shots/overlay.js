// 使い方の動画を録画する時に、アプリのページの中へ入れる「印」と「指」（record.mjs が読み込む）。
// 撮影専用のヘッドレスChromeの中だけで使い、アプリ本体には入らない。
// window.__H の関数を台本（record.mjs の VIDEOS の script）から呼ぶ。
(() => {
  const YELLOW = '#ffd23f';
  const style = document.createElement('style');
  style.textContent = `
    #__hv { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; }
    .hv-box { position: fixed; border: 3px solid ${YELLOW}; border-radius: 10px; box-shadow: 0 0 0 2px rgba(0,0,0,.35);
      opacity: 0; transform: scale(1.12); transition: opacity .25s, transform .25s; }
    .hv-box.on { opacity: 1; transform: scale(1); }
    .hv-num { position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%; background: ${YELLOW};
      color: #1a1a1a; font: 700 16px/28px system-ui, sans-serif; text-align: center; box-shadow: 0 1px 4px rgba(0,0,0,.5); }
    .hv-spot { position: fixed; border: 3px solid ${YELLOW}; border-radius: 10px; box-shadow: 0 0 0 9999px rgba(0,0,0,.5);
      opacity: 0; transition: opacity .3s; }
    .hv-spot.on { opacity: 1; }
    .hv-tip { position: fixed; background: ${YELLOW}; color: #1a1a1a; font: 700 15px/1.3 system-ui, sans-serif; padding: 7px 12px;
      border-radius: 8px; white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,.4); opacity: 0; transition: opacity .3s; }
    .hv-tip.on { opacity: 1; }
    .hv-finger { position: fixed; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%;
      background: rgba(255,255,255,.5); border: 3px solid ${YELLOW}; box-shadow: 0 2px 10px rgba(0,0,0,.5);
      opacity: 0; transition: left .5s ease, top .5s ease, opacity .2s, transform .15s; }
    .hv-finger.on { opacity: 1; }
    .hv-finger.press { transform: scale(.72); }
    .hv-ripple { position: fixed; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%;
      border: 3px solid ${YELLOW}; animation: hv-ripple .55s ease-out forwards; }
    @keyframes hv-ripple { from { transform: scale(.6); opacity: 1; } to { transform: scale(1.9); opacity: 0; } }`;
  document.head.appendChild(style);
  const layer = document.createElement('div');
  layer.id = '__hv';
  document.body.appendChild(layer);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const find = (t) => window.__helpFind(t);
  const tracked = []; // { el, node, pad, tip }

  // 印は対象の要素を毎フレーム追いかける（スクロールや画面の変化でずれないように）
  const follow = () => {
    for (const t of tracked) {
      if (!t.el.isConnected) { t.node.style.display = 'none'; if (t.tip) t.tip.style.display = 'none'; continue; }
      const r = t.el.getBoundingClientRect();
      // 全画面のタイマーやシートで隠れている間は印も消す（印はpointer-events:noneなのでelementFromPointに当たらない）
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const inView = cx >= 0 && cx <= window.innerWidth && cy >= 0 && cy <= window.innerHeight;
      const hit = inView ? document.elementFromPoint(cx, cy) : null;
      if (inView && hit && !t.el.contains(hit) && !hit.contains(t.el)) {
        t.node.style.display = 'none'; if (t.tip) t.tip.style.display = 'none'; continue;
      }
      Object.assign(t.node.style, { display: '', left: `${r.left - t.pad}px`, top: `${r.top - t.pad}px`, width: `${r.width + t.pad * 2}px`, height: `${r.height + t.pad * 2}px` });
      if (t.tip) {
        t.tip.style.display = '';
        const tw = t.tip.offsetWidth, th = t.tip.offsetHeight;
        const below = r.bottom + t.pad + 10;
        const top = below + th < window.innerHeight - 4 ? below : Math.max(4, r.top - t.pad - 10 - th);
        const left = Math.min(Math.max(6, r.left + r.width / 2 - tw / 2), window.innerWidth - tw - 6);
        Object.assign(t.tip.style, { left: `${left}px`, top: `${top}px` });
      }
    }
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);

  const finger = document.createElement('div');
  finger.className = 'hv-finger';
  layer.appendChild(finger);
  let fingerShown = false;

  // help-data.js と同じ数え方で、画面ごとの説明の番号を求める（js/ui.js の helpScreenItemsHtml と揃える）
  const markNum = (videoId, key) => {
    for (const screen of Object.values(HELP_SCREENS)) {
      let num = 0;
      for (const it of screen.items) {
        if (!it.marks || it.marks.length === 0) continue;
        num++;
        if (it.marks.some(([v, k]) => v === videoId && k === key)) return num;
      }
    }
    throw new Error(`番号が見つかりません: ${videoId}.${key}`);
  };

  const H = {
    sleep,
    find,
    // 番号つきの枠（画面ごとの説明）。key は help-data.js の marks の名前
    async mark(videoId, key, target) {
      const el = find(target);
      const node = document.createElement('div');
      node.className = 'hv-box';
      node.innerHTML = `<span class="hv-num">${markNum(videoId, key)}</span>`;
      layer.appendChild(node);
      tracked.push({ el, node, pad: 4 });
      await sleep(30);
      node.classList.add('on');
      await sleep(600);
    },
    // 周りを暗くして「ここ」（使い方の流れ）
    async spot(target, tip) {
      const el = await H.ensure(target);
      const node = document.createElement('div');
      node.className = 'hv-spot';
      layer.appendChild(node);
      let tipNode = null;
      if (tip) {
        tipNode = document.createElement('div');
        tipNode.className = 'hv-tip';
        tipNode.textContent = tip;
        layer.appendChild(tipNode);
      }
      tracked.push({ el, node, pad: 5, tip: tipNode });
      await sleep(30);
      node.classList.add('on');
      if (tipNode) tipNode.classList.add('on');
      await sleep(700);
    },
    clear() {
      tracked.splice(0).forEach((t) => { t.node.remove(); if (t.tip) t.tip.remove(); });
    },
    async scrollTo(target, block = 'center') {
      find(target).scrollIntoView({ behavior: 'smooth', block });
      await sleep(800);
    },
    // 画面に収まっていない（上のヘッダーやシートの外に隠れている）時だけ、見える所までスクロールする
    async ensure(target, block = 'center') {
      const el = find(target);
      const header = document.querySelector('.app-header');
      if (header && header.contains(el)) {
        if (window.scrollY > 0) { window.scrollTo({ top: 0, behavior: 'smooth' }); await sleep(800); }
        return el;
      }
      const r = el.getBoundingClientRect();
      const topLimit = header ? header.getBoundingClientRect().bottom : 0;
      const hit = document.elementFromPoint(r.left + r.width / 2, Math.min(r.top + r.height / 2, window.innerHeight - 1));
      const covered = !hit || !(el.contains(hit) || hit.contains(el));
      if (r.top < topLimit + 8 || r.bottom > window.innerHeight - 8 || covered) {
        el.scrollIntoView({ behavior: 'smooth', block });
        await sleep(800);
      }
      return el;
    },
    // 番号の枠を、見える所までスクロールしてから出す
    async show(videoId, key, target, block = 'center') {
      await H.ensure(target, block);
      await H.mark(videoId, key, target);
    },
    async scrollBy(y) {
      window.scrollBy({ top: y, behavior: 'smooth' });
      await sleep(800);
    },
    // 指を対象の真ん中へ動かして押す（click: false なら押す見た目だけ）
    async tap(target, { click = true, at } = {}) {
      const el = await H.ensure(target);
      const r = el.getBoundingClientRect();
      const x = at ? r.left + r.width * at[0] : r.left + r.width / 2;
      const y = at ? r.top + r.height * at[1] : r.top + r.height / 2;
      if (!fingerShown) {
        finger.style.transition = 'none';
        Object.assign(finger.style, { left: `${x + 40}px`, top: `${y + 70}px` });
        void finger.offsetWidth;
        finger.style.transition = '';
        finger.classList.add('on');
        fingerShown = true;
        await sleep(150);
      }
      Object.assign(finger.style, { left: `${x}px`, top: `${y}px` });
      await sleep(550);
      finger.classList.add('press');
      const ripple = document.createElement('div');
      ripple.className = 'hv-ripple';
      Object.assign(ripple.style, { left: `${x}px`, top: `${y}px` });
      layer.appendChild(ripple);
      setTimeout(() => ripple.remove(), 600);
      await sleep(160);
      if (click) { if (typeof el.click === 'function') el.click(); else el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
      finger.classList.remove('press');
      await sleep(350);
    },
    // 数字の帯を指で流して value に合わせる
    async wheel(target, value) {
      const track = find(target);
      const r = track.getBoundingClientRect();
      await H.tap(track, { click: false, at: [0.75, 0.5] });
      finger.classList.add('press');
      Object.assign(finger.style, { left: `${r.left + r.width * 0.3}px` });
      numberWheelSetValue(track, value);
      await sleep(600);
      finger.classList.remove('press');
      await sleep(400);
    },
    async type(target, text) {
      const el = find(target);
      el.focus();
      for (const ch of text) {
        el.value += ch;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(140);
      }
    },
    async fingerAway() {
      finger.classList.remove('on');
      fingerShown = false;
      await sleep(250);
    },
  };
  window.__H = H;
})();
