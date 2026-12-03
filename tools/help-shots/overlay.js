// 使い方の動画を録画する時に、アプリのページの中へ入れる「印」と「指」（record.mjs が読み込む）。
// 撮影専用のヘッドレスChromeの中だけで使い、アプリ本体には入らない。
// window.__H の関数を台本（record.mjs の VIDEOS の script）から呼ぶ。
// 見せ方の決まり（2026-12-03 Codexレビューを受けて）:
//  - 番号の枠は今の項目のものだけ出す（前の枠は消す。同じ番号の枠は一緒に出す）
//  - 指は押したら消す（押した結果を指で隠さない）。次に押す時はその近くから出す
//  - 動画の最初と最後は黒からふわっと出す／消える（繰り返しのつなぎ目で画面が飛んで見えないように）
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
    .hv-box.num-side .hv-num { top: calc(50% - 14px); left: -32px; }
    .hv-box.num-in .hv-num { top: calc(50% - 14px); left: 4px; }
    .hv-spot { position: fixed; border: 3px solid ${YELLOW}; border-radius: 10px; box-shadow: 0 0 0 9999px rgba(0,0,0,.5);
      opacity: 0; transition: opacity .3s; }
    .hv-spot.on { opacity: 1; }
    .hv-tip { position: fixed; background: ${YELLOW}; color: #1a1a1a; font: 700 15px/1.3 system-ui, sans-serif; padding: 7px 12px;
      border-radius: 8px; white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,.4); opacity: 0; transition: opacity .3s; }
    .hv-tip.on { opacity: 1; }
    .hv-finger { position: fixed; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%;
      background: rgba(255,255,255,.5); border: 3px solid ${YELLOW}; box-shadow: 0 2px 10px rgba(0,0,0,.5);
      opacity: 0; transition: left .45s ease, top .45s ease, opacity .12s, transform .15s; }
    .hv-finger.on { opacity: 1; }
    .hv-finger.press { transform: scale(.72); }
    .hv-finger.slow { transition: left .8s ease-in-out, top .8s ease-in-out, opacity .12s, transform .15s; }
    .hv-ripple { position: fixed; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%;
      border: 3px solid ${YELLOW}; animation: hv-ripple .55s ease-out forwards; }
    @keyframes hv-ripple { from { transform: scale(.6); opacity: 1; } to { transform: scale(1.9); opacity: 0; } }
    .hv-veil { position: fixed; inset: 0; background: #000; opacity: 0; transition: opacity .35s; }`;
  document.head.appendChild(style);
  const layer = document.createElement('div');
  layer.id = '__hv';
  document.body.appendChild(layer);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const find = (t) => window.__helpFind(t);
  const tracked = []; // { el, node, pad, tip, num }
  const headerBottom = () => {
    const h = document.querySelector('.app-header');
    return h ? h.getBoundingClientRect().bottom : 0;
  };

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
      // 番号が画面の上の端で欠けないよう、枠が上に寄っている時は枠の左横（左も無理なら枠の中）に出す
      if (t.num != null) {
        const nearTop = r.top - t.pad < 16;
        t.node.classList.toggle('num-side', nearTop && r.left - t.pad >= 36);
        t.node.classList.toggle('num-in', nearTop && r.left - t.pad < 36);
      }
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
  const veil = document.createElement('div');
  veil.className = 'hv-veil';
  layer.appendChild(veil);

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

  const removeTracked = (pred) => {
    for (let i = tracked.length - 1; i >= 0; i--) {
      if (!pred(tracked[i])) continue;
      const t = tracked[i];
      t.node.classList.remove('on');
      if (t.tip) t.tip.classList.remove('on');
      setTimeout(() => { t.node.remove(); if (t.tip) t.tip.remove(); }, 300);
      tracked.splice(i, 1);
    }
  };

  // 指を (x, y) に出す。消えていれば近くから出てくる
  const fingerTo = async (x, y) => {
    if (!finger.classList.contains('on')) {
      finger.style.transition = 'none';
      Object.assign(finger.style, { left: `${x + 26}px`, top: `${y + 44}px` });
      void finger.offsetWidth;
      finger.style.transition = '';
      finger.classList.add('on');
      await sleep(120);
    }
    Object.assign(finger.style, { left: `${x}px`, top: `${y}px` });
    await sleep(480);
  };
  const ripple = (x, y) => {
    const r = document.createElement('div');
    r.className = 'hv-ripple';
    Object.assign(r.style, { left: `${x}px`, top: `${y}px` });
    layer.appendChild(r);
    setTimeout(() => r.remove(), 600);
  };
  const fingerHide = async () => {
    finger.classList.remove('on', 'press', 'slow');
    await sleep(250);
  };

  const H = {
    sleep,
    find,
    // 動画の最初と最後（record.mjs が呼ぶ）
    veil(op) { veil.style.transition = 'none'; veil.style.opacity = String(op); void veil.offsetWidth; veil.style.transition = ''; },
    async fadeIn() { veil.style.opacity = '0'; await sleep(400); },
    async fadeOut() { layer.appendChild(veil); finger.classList.remove('on'); veil.style.opacity = '1'; await sleep(450); },
    // 番号の枠（画面ごとの説明）。key は help-data.js の marks の名前。違う番号の枠は消す
    async mark(videoId, key, target) {
      const el = find(target);
      const num = markNum(videoId, key);
      removeTracked((t) => t.num !== num);
      const node = document.createElement('div');
      node.className = 'hv-box';
      node.innerHTML = `<span class="hv-num">${num}</span>`;
      layer.appendChild(node);
      tracked.push({ el, node, pad: 4, num });
      await sleep(30);
      node.classList.add('on');
      await sleep(700);
    },
    // 周りを暗くして「ここ」（使い方の流れ）
    async spot(target, tip) {
      const el = await H.ensure(target);
      removeTracked(() => true);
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
      tracked.push({ el, node, pad: 5, tip: tipNode, num: null });
      await sleep(30);
      node.classList.add('on');
      if (tipNode) tipNode.classList.add('on');
      await sleep(800);
    },
    clear() { removeTracked(() => true); },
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
      const hit = document.elementFromPoint(r.left + r.width / 2, Math.min(r.top + r.height / 2, window.innerHeight - 1));
      const covered = !hit || !(el.contains(hit) || hit.contains(el));
      if (r.top < headerBottom() + 8 || r.bottom > window.innerHeight - 8 || covered) {
        el.scrollIntoView({ behavior: 'smooth', block });
        await sleep(800);
      }
      return el;
    },
    // 番号の枠を出す。前の項目の枠はスクロールする前に消す（流れていく枠を残さない）
    async show(videoId, key, target, block = 'center') {
      const num = markNum(videoId, key);
      removeTracked((t) => t.num !== num);
      await H.ensure(target, block);
      await H.mark(videoId, key, target);
    },
    async scrollBy(y) {
      window.scrollBy({ top: y, behavior: 'smooth' });
      await sleep(800);
    },
    // 指を対象の真ん中へ動かして押し、押したら指を消す（click: false なら押す見た目だけ）
    async tap(target, { click = true, at, keep = false } = {}) {
      const el = await H.ensure(target);
      const r = el.getBoundingClientRect();
      const x = at ? r.left + r.width * at[0] : r.left + r.width / 2;
      const y = at ? r.top + r.height * at[1] : r.top + r.height / 2;
      await fingerTo(x, y);
      finger.classList.add('press');
      ripple(x, y);
      await sleep(160);
      if (click && !keep) {
        // 押した結果で画面が変わる。描き直しの間は指の消える動きも止まり、次の画面の別の所を押しているように残るので、
        // 指と波紋を一瞬で消して、消えた画面を描いてからクリックする
        finger.style.transition = 'none';
        finger.classList.remove('on', 'press', 'slow');
        layer.querySelectorAll('.hv-ripple').forEach((n) => n.remove());
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await sleep(40);
        finger.style.transition = '';
      }
      if (click) { if (typeof el.click === 'function') el.click(); else el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
      finger.classList.remove('press');
      if (!keep) await fingerHide(); else await sleep(220);
    },
    // 数字の帯を指で横に流して value に合わせる
    async wheel(target, value) {
      const track = await H.ensure(target);
      const r = track.getBoundingClientRect();
      await fingerTo(r.left + r.width * 0.72, r.top + r.height / 2);
      finger.classList.add('press', 'slow');
      Object.assign(finger.style, { left: `${r.left + r.width * 0.3}px` });
      numberWheelSetValue(track, value);
      await sleep(850);
      finger.classList.remove('press');
      await sleep(200);
      await fingerHide();
    },
    // 棒（スライダー）のつまみを指で動かして value にする
    async slider(target, value) {
      const input = await H.ensure(target);
      const r = input.getBoundingClientRect();
      const min = Number(input.min), max = Number(input.max), step = Number(input.step) || 1;
      const xOf = (v) => r.left + 13 + (r.width - 26) * ((v - min) / (max - min));
      const from = Number(input.value);
      await fingerTo(xOf(from), r.top + r.height / 2);
      finger.classList.add('press');
      const steps = 12;
      for (let i = 1; i <= steps; i++) {
        const v = Math.round((from + (value - from) * (i / steps)) / step) * step;
        input.value = String(v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        finger.style.transition = 'none';
        finger.style.left = `${xOf(v)}px`;
        await sleep(55);
      }
      input.dispatchEvent(new Event('change', { bubbles: true }));
      finger.style.transition = '';
      finger.classList.remove('press');
      await sleep(250);
      await fingerHide();
    },
    // 長押ししてから縦に動かす（並べ替え）。アプリはマウスの操作でも長押しの並べ替えができる
    async longPressDrag(target, dy) {
      const el = await H.ensure(target);
      const r = el.getBoundingClientRect();
      const x = r.left + r.width * 0.4, y = r.top + r.height / 2;
      await fingerTo(x, y);
      finger.classList.add('press');
      ripple(x, y);
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: x, clientY: y }));
      await sleep(700);
      const steps = 14;
      for (let i = 1; i <= steps; i++) {
        const yy = y + (dy * i) / steps;
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: yy }));
        finger.style.transition = 'none';
        finger.style.top = `${yy}px`;
        await sleep(45);
      }
      await sleep(300);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: x, clientY: y + dy }));
      finger.style.transition = '';
      finger.classList.remove('press');
      await sleep(250);
      await fingerHide();
    },
    async fingerAway() { await fingerHide(); },
  };
  window.__H = H;
})();
