// DOM描画。状態(state)は持たず、渡されたデータをそのまま画面に反映するだけ。

// テンプレート名などユーザーが自由入力した文字列をinnerHTMLに埋め込む前にエスケープする。
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function showScreen(name) {
  const target = document.getElementById(`screen-${name}`);
  const changed = !target.classList.contains('active');
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
  target.classList.add('active');
  // 別の画面に切り替えた時は、前の画面のスクロール位置を持ち越さず一番上から見せる(2026-10-07、実機報告
  // 「次の画面に移った時にスクロールの途中から始まる」)。以前は記録の開始など一部の経路だけがscrollToしており、
  // 経路を足すたびに漏れていたので、ここで一括して行う。下から出るシートを開いたまま呼ぶと、閉じた時に
  // lockBodyScrollが覚えた位置へ戻ってしまうので、その場合は覚えた位置の方を先頭に書き換える。
  if (changed) {
    if (document.body.classList.contains('modal-open') && typeof bodyScrollLockSavedY !== 'undefined') {
      bodyScrollLockSavedY = 0;
      document.body.style.top = '0px';
    } else {
      window.scrollTo(0, 0);
    }
  }
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === name);
  });
  // ホームへはナビ以外(設定画面の戻る等)からも来るため、ここで毎回描き直す。今日の予定も、途中のトレーニングの
  // 有無で「始める」か「続きから始める」かが変わるので一緒に描き直す(2026-10-25〜)
  if (name === 'mode') {
    // 保存済みの記録が途中のまま残っていたら、描く前に片付ける(先に予定の行を描くと、押しても何も起きない
    // 「トレーニング中」の行が残る。Codexレビュー指摘)
    if (typeof dropActiveWorkoutIfAlreadySaved === 'function') dropActiveWorkoutIfAlreadySaved();
    renderTodayFocus();
    renderHomeResumeWorkout();
  }
}

function goalLabel(goalKey) {
  return GOALS[goalKey] ? GOALS[goalKey].label : goalKey;
}

// 種目名の左に置く★お気に入りトグル。表示箇所を問わず共通で使う。
function favoriteStarHtml(exerciseId) {
  const fav = isFavoriteExercise(exerciseId);
  return `<button type="button" class="fav-star${fav ? ' active' : ''}" data-fav-toggle="${exerciseId}" aria-label="${fav ? 'お気に入りから外す' : 'お気に入りに追加'}">${fav ? '★' : '☆'}</button>`;
}

function toggleInfoPanel(button) {
  const panel = button.closest('.menu-block, .exercise-card, .circuit-row, .warmup-item').querySelector('.ex-info-panel');
  if (!panel) return;
  const isHidden = panel.hasAttribute('hidden');
  if (isHidden) {
    panel.removeAttribute('hidden');
  } else {
    panel.setAttribute('hidden', '');
  }
  button.classList.toggle('active', isHidden);
}

function openDemoModal(url) {
  const modal = document.getElementById('demo-modal');
  const video = document.getElementById('demo-video');
  video.src = url;
  video.play().catch(() => {});
  modal.classList.add('open');
}

function openRpeInfoModal() {
  document.getElementById('rpe-info-modal').classList.add('open');
  lockBodyScroll();
}

function closeRpeInfoModal() {
  const modal = document.getElementById('rpe-info-modal');
  // 開いていない時はロック数を減らさない(他のシート・タイマーのロックが外れるため)
  if (!modal.classList.contains('open')) return;
  modal.classList.remove('open');
  unlockBodyScroll();
}

function closeDemoModal() {
  const modal = document.getElementById('demo-modal');
  const video = document.getElementById('demo-video');
  modal.classList.remove('open');
  video.pause();
  video.removeAttribute('src');
  video.load();
}

// クラウド同期(js/sync.js)関連のUI。2026-09-07追加。
// 初回起動時の「ログインする/しない」選択モーダルと、記録画面「その他の設定」の同期状態行を描画する。

function openSyncChoiceModal() {
  document.getElementById('sync-choice-modal').classList.add('open');
}

function closeSyncChoiceModal() {
  document.getElementById('sync-choice-modal').classList.remove('open');
}

// initSupabaseAuth()完了後にapp.jsのinit()から呼ばれる。まだ選択していない場合だけ表示する
// (一度選んだら二度と出さない。設定から後でいつでも変更できる)。
function maybeShowSyncChoiceModal() {
  if (hasSyncChoiceBeenMade()) return;
  openSyncChoiceModal();
}

// 記録画面「その他の設定」内、#sync-status-rowの中身を現在の状態に応じて描画し直す。
// クラウド同期の状態が変わるたび(ログイン成功・ログアウト・初期化完了)に呼ばれる。
// 2026-09-07Codexレビュー指摘を反映: ログイン/ログアウトどちらのボタンも結果(error)を見て
// 失敗時にエラー文言を表示するようにした(以前はfire-and-forgetで失敗時に何もフィードバックが
// 無かった)。
// 2026-09-07実機バグ修正: 「有効」表示の判定をcurrentSupabaseSessionの有無だけでなく
// isCloudSyncActive()（同期フラグも見る）に変更した。以前はセッションさえあれば無条件で
// 「有効」と表示していたため、setSyncEnabled(true)が実行されずに同期フラグが立っていない
// 状態でも画面上は「有効」に見えてしまい、実際には記録が一切同期されない不具合に気づけなかった。
// 同期欄のエラーメッセージ(ログイン/ログアウト/再送の失敗)。送信が終わるたびにrenderSyncStatusで
// 欄ごと描き直すため、DOMではなくここに覚えておき、描き直しても消えないようにする(2026-10-04 Codexレビュー指摘)。
let syncStatusMessage = '';

function renderSyncStatus() {
  // ログイン状態で出し方が変わる「目標時間の通知」の行も一緒に描き直す(js/push.js)
  if (typeof renderCardioPushSetting === 'function') renderCardioPushSetting();
  const container = document.getElementById('sync-status-row');
  if (!container) return; // 記録画面をまだ開いていない場合はDOMが無いので何もしない
  const counts = SUPABASE_AVAILABLE && isCloudSyncActive() ? syncQueueCounts() : null;
  // 記録タブ上部の「送れなかった記録があります」(詳細は折りたたみの中なので、気付けるように上にも出す)
  const notice = document.getElementById('sync-failed-notice');
  if (notice) notice.hidden = !(counts && counts.failed > 0);
  if (!SUPABASE_AVAILABLE) {
    container.innerHTML = `<p class="hint-text">クラウド同期は現在利用できません（読み込みに失敗した可能性があります）。記録はこの端末のみに保存されます。</p>`;
    return;
  }
  if (counts) {
    const email = escapeHtml(currentSupabaseSession.user?.email || '');
    // 送信待ち・送れなかった記録・最後に送れた日時(2026-10-04〜。以前は「有効」としか出さず、
    // 送れていないことに気付けなかった)。
    const { pending, failed, lastSuccessAt } = counts;
    const lastDate = lastSuccessAt ? new Date(lastSuccessAt) : null;
    const lastText = lastDate && !Number.isNaN(lastDate.getTime())
      ? `${lastDate.getMonth() + 1}月${lastDate.getDate()}日 ${lastDate.getHours()}:${String(lastDate.getMinutes()).padStart(2, '0')}`
      : '';
    container.innerHTML = `
      <p class="hint-text">クラウド同期: 有効${email ? `（${email}）` : ''}</p>
      <p class="hint-text">クラウドに送るのはトレーニング記録だけです。体重・腹囲はこの端末にだけ保存されます（下の「データを書き出す」には含まれます）。</p>
      ${pending > 0 ? `<p class="hint-text sync-pending-text">送信待ち: ${pending}件（ネットにつながっている時に自動で送ります）</p>` : ''}
      ${failed > 0 ? `
      <div class="sync-failed-row">
        <p class="error-text sync-failed-text">送れなかった記録: ${failed}件</p>
        <button type="button" class="ghost-pill-btn sync-retry-btn" id="sync-retry-btn">もう一度送る</button>
      </div>` : ''}
      ${lastText ? `<p class="hint-text">最後に送れた日時: ${lastText}</p>` : ''}
      <button type="button" class="secondary-btn" id="sync-signout-btn">ログアウトする</button>
      <p class="error-text" id="sync-status-error">${escapeHtml(syncStatusMessage)}</p>`;
    const retryBtn = document.getElementById('sync-retry-btn');
    if (retryBtn) retryBtn.addEventListener('click', async () => {
      retryBtn.disabled = true;
      retryBtn.textContent = '送信中…';
      syncStatusMessage = '';
      try {
        await retryFailedSyncEntries();
      } catch (e) {
        syncStatusMessage = '再送の準備に失敗しました。端末の空き容量を確認してください。';
      } finally {
        renderSyncStatus();
      }
    });
    const btn = document.getElementById('sync-signout-btn');
    if (btn) btn.addEventListener('click', async () => {
      syncStatusMessage = '';
      const { error } = await signOutFromSync();
      if (error) syncStatusMessage = 'ログアウトに失敗しました。もう一度お試しください。';
      renderSyncStatus();
    });
  } else {
    container.innerHTML = `
      <p class="hint-text">クラウド同期: 未使用（この端末だけで記録しています）</p>
      <button type="button" class="secondary-btn" id="sync-signin-btn">Googleでログインする</button>
      <p class="error-text" id="sync-status-error">${escapeHtml(syncStatusMessage)}</p>`;
    const btn = document.getElementById('sync-signin-btn');
    if (btn) btn.addEventListener('click', async () => {
      syncStatusMessage = '';
      const { error } = await signInWithGoogleForSync();
      if (error) {
        syncStatusMessage = 'ログインに失敗しました。もう一度お試しください。';
        renderSyncStatus();
      }
    });
  }
}

const PAIN_AREA_LABELS = { 肩: '肩', 腰: '腰', 膝: '膝', 手首: '手首' };

// 部位の表示名(#part-groupのdata-part値に対応。トレーニング予定の「部位」の予定でも使う)。
const PART_LABELS = { fullbody: '全身', chest: '胸', back: '背中', shoulders: '肩', arms: '腕', legs: '脚', core: '体幹・腹筋' };

// ===== トレーニング予定（2026-10-07〜、旧「週間プラン」の作り直し。データと判定はjs/storage.js） =====
const ROUTINE_FREQ_LABELS = { daily: '毎日', alternate: '一日おき', weekdays: '曜日を選ぶ' };
const ROUTINE_TARGET_CHOICES = [10, 15, 20, 30, 45, 60];

// 今日の曜日を予定の並び(0=月〜6=日)に合わせたインデックスで返す(Date.getDay()は0=日曜始まり)。
function todayWeekdayIndex(date = new Date()) {
  return (date.getDay() + 6) % 7;
}

function shortDateKeyLabel(dateKey) {
  const [, m, d] = dateKey.split('-').map(Number);
  return `${m}/${d}`;
}

// 予定の「何をやる」を短い文にする
function routineContentText(r, templates) {
  if (r.kind === 'template') {
    const t = templates.find((tpl) => tpl.id === r.templateId);
    return t ? t.name : '（削除された組み合わせ）';
  }
  if (r.kind === 'exercise') {
    const ex = findExerciseById(r.exerciseId);
    return ex ? ex.name : '（見つからない種目）';
  }
  if (r.kind === 'parts') return (r.parts || []).map((p) => PART_LABELS[p] || p).join('・');
  if (r.kind === 'custom') return customContentNamesText(r.custom);
  if (r.kind === 'video') return r.title || '';
  return '';
}

// 「その場で選ぶ」予定・組み合わせの中身を種目名で短く言う(「プッシュアップ・スクワット ほか3種目」)
function customContentNamesText(content) {
  const names = ((content && content.exerciseIds) || []).map((id) => findExerciseById(id)).filter(Boolean).map((ex) => ex.name);
  if (names.length === 0) return '（種目が見つかりません）';
  const shown = names.slice(0, 2).join('・');
  return names.length > 2 ? `${shown} ほか${names.length - 2}種目` : shown;
}

// 始められる内容か(削除された組み合わせ・見つからない種目は始められない)
function routineActionable(r, templates) {
  if (r.kind === 'template') return templates.some((t) => t.id === r.templateId);
  if (r.kind === 'exercise') return !!findExerciseById(r.exerciseId);
  if (r.kind === 'custom') return !!r.custom && (r.custom.exerciseIds || []).some((id) => findExerciseById(id));
  if (r.kind === 'video') return isValidVideoUrl(r.videoUrl);
  return r.kind === 'parts' && (r.parts || []).length > 0;
}

function routineFreqText(r) {
  if (r.freq === 'weekdays') return [...r.weekdays].sort((a, b) => a - b).map((d) => WEEKDAY_LABELS[d]).join('・');
  return ROUTINE_FREQ_LABELS[r.freq] || '';
}

// 今日の状態。due=今日やる日か、done=今日やったか(1日に2回以上の予定は回数を満たしたか)、doneSec=今日の有酸素の合計秒(種目1つの予定)、
// doneCount=今日やった回数、perDay=1日に何回の予定か、next=今日やる日でない時の次の日の言い方、last=前回やった日。
// countsはroutineDoneCountsの結果(無ければ「やった日は1回」とみなす)。
function routineTodayStatus(r, doneDays, now = new Date(), counts = null) {
  const today = localDateKey(now);
  const perDay = routinePerDay(r);
  const doneCount = counts ? (counts.get(today) || 0) : (doneDays.has(today) ? 1 : 0);
  const done = doneCount >= perDay;
  const doneSec = doneDays.get(today) || 0;
  const base = { done, doneSec, doneCount, perDay };
  if (r.freq === 'daily') return { ...base, due: true };
  if (r.freq === 'weekdays') {
    const todayIdx = todayWeekdayIndex(now);
    if (r.weekdays.includes(todayIdx)) return { ...base, due: true };
    const ahead = [1, 2, 3, 4, 5, 6].find((n) => r.weekdays.includes((todayIdx + n) % 7));
    const nextIdx = (todayIdx + ahead) % 7;
    return { ...base, due: false, next: ahead === 1 ? '明日' : `${WEEKDAY_LABELS[nextIdx]}曜` };
  }
  // 一日おき: やった日の次の日は休み、その次の日からまた出る(やるまで出し続ける)
  const last = [...doneDays.keys()].filter((k) => k <= today).sort().pop() || null;
  if (last === today) return { ...base, due: true, last };
  if (last && last === previousDateKey(today)) return { ...base, due: false, done: false, doneSec: 0, doneCount: 0, next: '明日', last };
  return { ...base, due: true, done: false, doneSec: 0, doneCount: 0, last };
}

// 種目1つ(有酸素)の予定の「済み・10/30分」。1日に2回以上の予定は「済み・2/2回」
function routineDoneText(r, status) {
  if (!status.done) return '';
  if (status.perDay > 1) return `済み・${status.doneCount}/${status.perDay}回`;
  if (r.kind === 'exercise' && r.targetMin) {
    const min = Math.floor(status.doneSec / 60);
    return min >= r.targetMin ? '済み・目標達成' : `済み・${min}/${r.targetMin}分`;
  }
  return '済み';
}

function routineSubText(r, status) {
  const perDay = routinePerDay(r);
  const parts = [routineFreqText(r)];
  if (perDay > 1) parts.push(`1日${perDay}回`);
  if (perDay > 1 && status.doneCount > 0 && !status.done) parts.push(`今日${status.doneCount}/${perDay}回済み`);
  if (r.kind === 'exercise' && r.targetMin) parts.push(`目標${r.targetMin}分`);
  if (r.remindAt) parts.push(`${r.remindAt}に通知`);
  if (r.freq === 'alternate' && status.last) parts.push(`前回 ${shortDateKeyLabel(status.last)}`);
  return parts.join('・');
}

function routineStatusPack() {
  const state = loadRoutineState();
  const templates = loadCustomTemplates();
  const history = loadHistory();
  const rows = state.items.map((r) => {
    const doneDays = routineDoneDays(r, history);
    return { r, status: routineTodayStatus(r, doneDays, new Date(), routineDoneCounts(r, history)), actionable: routineActionable(r, templates) };
  });
  return { state, templates, rows };
}

// 予定から始めて、まだ記録して終了していないトレーニングの予定id(無ければnull)。
function activeWorkoutRoutineId() {
  return (typeof currentSession !== 'undefined' && currentSession && currentSession.routineId) || null;
}

// 今日の予定の行に途中のトレーニングを出しているか(renderTodayFocusが決める)。出している時は、ホーム一番下の
// 「トレーニング中」欄は同じものの二重表示になるので隠す(syncHomeResumeVisibility)。
let todayFocusShowsActiveWorkout = false;

function syncHomeResumeVisibility() {
  const section = document.getElementById('home-resume-workout-section');
  if (section) section.hidden = todayFocusShowsActiveWorkout && !!activeWorkoutRoutineId();
}

// ホーム最上部の「今日の予定」。予定が無ければ何も出さない(「他のメニューを作る」の2枚を開いたまま)。
// 今日やる日でまだやっていないものがあれば「始める」を並べ、2枚のカードは折りたたむ。
// 済んだものは小さく残し、今日が休みの予定は「ほかの予定」として一行で添える。
function renderTodayFocus() {
  const container = document.getElementById('today-focus-section');
  const detailsEl = document.getElementById('mode-cards-details');
  if (!container) return;
  const setCardsFlat = (flat) => {
    if (!detailsEl) return;
    detailsEl.classList.toggle('mode-cards-flat', flat);
    if (flat) detailsEl.open = true;
  };

  // 前回の描画の結果を持ち越さない(予定を全部休止・削除して下の早期returnに入った時に、下の欄が隠れたままにならないように。Codexレビュー指摘)
  todayFocusShowsActiveWorkout = false;
  const { state, templates, rows } = routineStatusPack();
  // 予定の時刻の通知を今の状態(済み・予定の変更・日付)に合わせて入れ直す。中身が前回と同じなら何もしない(js/push.js)
  if (typeof scheduleRoutinePushSync === 'function') scheduleRoutinePushSync();
  const active = state.allPaused ? [] : rows.filter((x) => !x.r.paused);
  if (active.length === 0) {
    container.innerHTML = state.items.length > 0 && state.allPaused
      ? '<p class="today-focus-rest">予定は全部休止中です</p>'
      : '';
    setCardsFlat(true);
    syncHomeResumeVisibility();
    return;
  }

  const todo = active.filter((x) => x.status.due && !x.status.done && x.actionable);
  // 予定から始めて終えていないトレーニングは、その予定の行を「トレーニング中」にして「続きから始める」「破棄する」を出す
  // (2026-10-25、ユーザー報告: 予定の「始める」とホーム下の「トレーニングに戻る」が並び、どちらを押せばいいか分からない)
  const activeRoutineId = activeWorkoutRoutineId();
  // 組み合わせが削除された等で始められない予定も黙って消さず、選び直す案内を出す(Codexレビュー指摘)
  const broken = active.filter((x) => x.status.due && !x.status.done && !x.actionable);
  const done = active.filter((x) => x.status.done);
  // 済みの予定の「もう1回」から始めた途中のトレーニングも、その行で続ける(2026-10-27〜)
  const isActiveRow = (r) => !!activeRoutineId && r.id === activeRoutineId && r.kind !== 'video';
  todayFocusShowsActiveWorkout = todo.some(({ r }) => isActiveRow(r)) || done.some(({ r, actionable }) => actionable && isActiveRow(r));
  const later = active.filter((x) => !x.status.due && !x.status.done);

  // 動画の予定は「動画を開く」(YouTubeのアプリへ)と「やった」の2つ。トレーニングの記録は作らない
  const activeRowHtml = (r) => `
      <div class="routine-today-row routine-today-active">
        <div class="routine-today-text">
          <div class="today-focus-title">${escapeHtml(routineContentText(r, templates))}</div>
          <div class="today-focus-sub routine-active-sub"><span class="routine-active-badge">トレーニング中</span>${activeSessionSummaryParts(currentSession, sessionStartTime).map((p) => `<span class="home-resume-desc-part">${escapeHtml(p)}</span>`).join('・')}</div>
        </div>
        <div class="routine-active-actions">
          <button type="button" class="today-focus-start-btn" data-resume-workout>続きから始める</button>
          <button type="button" class="ghost-pill-btn" data-discard-workout>破棄する</button>
        </div>
      </div>`;
  const todoHtml = todo.map(({ r, status }) => isActiveRow(r) ? activeRowHtml(r) : r.kind === 'video' ? `
      <div class="routine-today-row routine-today-video">
        <div class="routine-today-text">
          <div class="today-focus-title">${escapeHtml(routineContentText(r, templates))}</div>
          <div class="today-focus-sub">${escapeHtml(routineSubText(r, status))}</div>
        </div>
        <div class="routine-video-actions">
          <a class="ghost-pill-btn routine-video-open" href="${escapeHtml(r.videoUrl)}" target="_blank" rel="noopener">▶ 動画を開く</a>
          <button type="button" class="today-focus-start-btn" data-routine-check="${escapeHtml(r.id)}">やった</button>
        </div>
      </div>` : `
      <div class="routine-today-row">
        <div class="routine-today-text">
          <div class="today-focus-title">${escapeHtml(routineContentText(r, templates))}</div>
          <div class="today-focus-sub">${escapeHtml(routineSubText(r, status))}</div>
        </div>
        <button type="button" class="today-focus-start-btn" data-routine-start="${escapeHtml(r.id)}">${status.perDay > 1 && status.doneCount > 0 ? `${status.doneCount + 1}回目を始める` : '始める'}</button>
      </div>`).join('');
  const brokenHtml = broken.map(({ r }) => `
      <div class="routine-today-row">
        <div class="routine-today-text">
          <div class="today-focus-title">${escapeHtml(routineContentText(r, templates))}</div>
          <div class="today-focus-sub">内容が見つかりません。選び直してください</div>
        </div>
        <button type="button" class="ghost-pill-btn" data-routine-fix="${escapeHtml(r.id)}">選び直す</button>
      </div>`).join('');
  // 済みの予定(動画以外)には小さく「もう1回」(予定より多くやった日も記録できるように、2026-10-27〜)
  const doneHtml = done.map(({ r, status, actionable }) => (actionable && isActiveRow(r)) ? activeRowHtml(r) : `
      <div class="routine-today-row routine-today-done">
        <span>${escapeHtml(routineContentText(r, templates))}</span>
        <span class="routine-done-side">${r.kind === 'video'
          ? `<button type="button" class="routine-uncheck-btn" data-routine-uncheck="${escapeHtml(r.id)}">取り消す</button>`
          : actionable ? `<button type="button" class="routine-uncheck-btn" data-routine-start="${escapeHtml(r.id)}">もう1回</button>` : ''}<span class="routine-done-badge">${escapeHtml(routineDoneText(r, status))}</span></span>
      </div>`).join('');
  const laterHtml = later.length > 0
    ? `<p class="routine-today-later">ほかの予定：${later.map(({ r, status }) => `${escapeHtml(routineContentText(r, templates))}（${escapeHtml(status.next || '')}）`).join('、')}</p>`
    : '';
  const headline = todo.length === 0 && broken.length === 0 && !todayFocusShowsActiveWorkout
    ?`<p class="today-focus-rest">${done.length > 0 ? '今日の予定は終わりました' : '今日やる予定はありません'}</p>`
    : '';

  container.innerHTML = `
    <div class="today-focus-panel routine-today-panel">
      <div class="routine-today-heading">今日の予定</div>
      ${headline}${todoHtml}${brokenHtml}${doneHtml}${laterHtml}
    </div>`;
  setCardsFlat(todo.length === 0);
  if (todo.length > 0 && detailsEl) detailsEl.open = false;
  syncHomeResumeVisibility();
}

// 予定の画面(ボトムナビ「予定」)の一覧
function renderRoutineScreen() {
  const list = document.getElementById('routine-list');
  const footer = document.getElementById('routine-footer');
  if (!list) return;
  const { state, templates, rows } = routineStatusPack();

  if (rows.length === 0) {
    list.innerHTML = '<p class="hint-text routine-empty">まだ予定がありません。「＋ 予定を追加」から、やることと、いつやるかを決めてください。</p>';
  } else {
    list.innerHTML = rows.map(({ r, status, actionable }) => {
      const paused = r.paused || state.allPaused;
      let statusText;
      if (paused) statusText = '休止中';
      else if (!actionable) statusText = r.kind === 'template' ? '組み合わせが削除されています。内容を選び直してください' : '内容を選び直してください';
      else if (status.done) statusText = `今日 ${routineDoneText(r, status)}`;
      else if (status.due) statusText = status.doneCount > 0 ? `今日 ${status.doneCount}/${status.perDay}回済み` : '今日やる日';
      else statusText = `次は${status.next}`;
      return `
      <button type="button" class="routine-card${paused ? ' is-paused' : ''}" data-routine-edit="${escapeHtml(r.id)}">
        <span class="routine-card-main">
          <span class="routine-card-name">${escapeHtml(routineContentText(r, templates))}</span>
          <span class="routine-card-sub">${escapeHtml(routineSubText(r, status))}</span>
          <span class="routine-card-status${status.done && !paused ? ' is-done' : ''}">${escapeHtml(statusText)}</span>
        </span>
        <span class="custom-target-chevron" aria-hidden="true">変更 ›</span>
      </button>`;
    }).join('');
  }

  if (!footer) return;
  const pauseHtml = rows.length > 0
    ? `<button type="button" class="ghost-pill-btn routine-pause-all-btn" data-routine-pause-all>${state.allPaused ? '全部を再開する' : '全部を休止する'}</button>`
    : '';
  // 旧週間プランのうち、まだ取り込んでいないもの(変換元にしたプランは除く)
  const legacy = loadWeeklyPlans().filter((p) => p.id !== state.migratedPlanId && routinesFromWeeklyPlan(p).length > 0);
  const legacyHtml = legacy.length > 0 ? `
      <details class="routine-legacy">
        <summary class="ghost-pill-btn">以前の週間プランから取り込む（${legacy.length}件）</summary>
        <p class="hint-text">取り込んだ予定は休止中の状態で追加されます。使うものだけ再開してください。</p>
        ${legacy.map((p) => `
        <div class="template-item">
          <div class="template-item-main"><div class="template-name">${escapeHtml(p.name)}</div></div>
          <button type="button" class="ghost-pill-btn" data-routine-import="${escapeHtml(p.id)}">取り込む</button>
        </div>`).join('')}
      </details>` : '';
  footer.innerHTML = `${pauseHtml}${legacyHtml}`;
  renderRoutineTemplateManager(templates, state.items);
}

// 予定画面の「保存した組み合わせ」欄(一覧・編集・新規作成。削除は編集画面の中、2026-10-07〜)
function renderRoutineTemplateManager(templates, routines) {
  const list = document.getElementById('template-manage-list');
  if (!list) return;
  if (templates.length === 0) {
    list.innerHTML = '<p class="hint-text">まだありません。よくやる種目の組み合わせを保存しておくと、予定やホームから選べます。</p>';
    return;
  }
  list.innerHTML = templates.map((t) => {
    const used = routines.filter((r) => r.kind === 'template' && r.templateId === t.id).length;
    const meta = [
      t.format === 'circuit' ? 'サーキット' : '種目ごと',
      `${t.exerciseIds.length}種目`,
      used > 0 ? `予定で使用中${used > 1 ? `（${used}件）` : ''}` : '',
    ].filter(Boolean).join('・');
    return `
      <button type="button" class="routine-card" data-template-edit="${escapeHtml(t.id)}">
        <span class="routine-card-main">
          <span class="routine-card-name">${escapeHtml(t.name)}</span>
          <span class="routine-card-sub">${escapeHtml(customContentNamesText(t))}</span>
          <span class="routine-card-status">${escapeHtml(meta)}</span>
        </span>
        <span class="custom-target-chevron" aria-hidden="true">編集 ›</span>
      </button>`;
  }).join('');
}

// 予定の追加・変更シート。draftは編集中の内容(保存を押すまで予定には反映しない)。
function renderRoutineSheet(draft, isNew) {
  const body = document.getElementById('routine-sheet-body');
  const title = document.getElementById('routine-sheet-title');
  if (!body) return;
  if (title) title.textContent = isNew ? '予定を追加' : '予定を変更';
  const templates = loadCustomTemplates();
  const cardio = EXERCISES.filter((e) => e.type === 'cardio');

  const kindOptions = [['template', '保存したもの'], ['custom', 'その場で選ぶ'], ['exercise', '有酸素1つ'], ['video', '動画']];
  if (draft.kind === 'parts') kindOptions.push(['parts', '部位（以前の予定）']);
  const kindHtml = `
      <div class="sheet-field-head"><span class="sheet-field-label">何をやる</span></div>
      <div class="segmented" role="radiogroup" aria-label="何をやる">
        ${kindOptions.map(([k, label]) => `<button type="button" class="segmented-btn" role="radio" aria-checked="${draft.kind === k}" data-routine-kind="${k}">${label}</button>`).join('')}
      </div>`;

  let contentHtml = '';
  if (draft.kind === 'template') {
    contentHtml = `${templates.length > 0 ? `
      <select class="routine-select" data-routine-field="templateId" aria-label="保存した組み合わせ">
        <option value="">選んでください</option>
        ${templates.map((t) => `<option value="${escapeHtml(t.id)}" ${t.id === draft.templateId ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
      </select>`
      : '<p class="hint-text">保存した組み合わせがまだありません。下のボタンから作れます。</p>'}
      <div class="routine-template-actions">
        ${templates.some((t) => t.id === draft.templateId) ? '<button type="button" class="ghost-pill-btn" data-routine-edit-template>選んだ組み合わせを編集</button>' : ''}
        <button type="button" class="ghost-pill-btn" data-routine-new-template>＋ 新しく作って保存</button>
      </div>
      <p class="hint-text">組み合わせを編集すると、同じ組み合わせを使うほかの予定も変わります。この予定だけの中身にしたい時は「その場で選ぶ」へ。</p>`;
  } else if (draft.kind === 'custom') {
    const has = draft.custom && (draft.custom.exerciseIds || []).length > 0;
    contentHtml = `
      ${has ? `<p class="routine-custom-summary">${escapeHtml(draft.custom.format === 'circuit' ? 'サーキット・' : '')}${escapeHtml(customContentNamesText(draft.custom))}</p>` : '<p class="hint-text">この予定だけで使う種目を選びます（保存した組み合わせの一覧には出ません）。</p>'}
      <button type="button" class="ghost-pill-btn routine-new-template-btn" data-routine-edit-custom>${has ? '種目・回数を変える' : '種目を選ぶ'}</button>`;
  } else if (draft.kind === 'exercise') {
    const targetChoices = [null, ...ROUTINE_TARGET_CHOICES];
    if (draft.targetMin && !ROUTINE_TARGET_CHOICES.includes(draft.targetMin)) targetChoices.push(draft.targetMin);
    contentHtml = `
      <select class="routine-select" data-routine-field="exerciseId" aria-label="種目">
        <option value="">選んでください</option>
        ${cardio.map((e) => `<option value="${e.id}" ${e.id === draft.exerciseId ? 'selected' : ''}>${escapeHtml(e.name)}</option>`).join('')}
      </select>
      <div class="sheet-field-head"><span class="sheet-field-label">目標時間</span></div>
      <div class="choice-chips" role="radiogroup" aria-label="目標時間">
        ${targetChoices.map((m) => `<button type="button" class="choice-chip" role="radio" aria-checked="${(draft.targetMin || null) === m}" data-routine-target="${m || ''}">${m ? `${m}分` : 'なし'}</button>`).join('')}
      </div>`;
  } else if (draft.kind === 'video') {
    contentHtml = `
      <label class="routine-video-field">
        <span class="sheet-field-label">名前</span>
        <input type="text" class="routine-select" maxlength="40" placeholder="例: 全身ストレッチ" value="${escapeHtml(draft.title || '')}" data-routine-field="title">
      </label>
      <label class="routine-video-field">
        <span class="sheet-field-label">動画のリンク</span>
        <input type="url" class="routine-select" inputmode="url" autocomplete="off" placeholder="https://youtu.be/..." value="${escapeHtml(draft.videoUrl || '')}" data-routine-field="videoUrl">
      </label>
      <p class="hint-text">YouTubeアプリで動画の「共有」→「コピー」して貼り付けてください。ホームの「動画を開く」から見られて、終わったら「やった」で済みにできます（トレーニングの記録・グラフには入りません）。</p>`;
  } else if (draft.kind === 'parts') {
    contentHtml = `<p class="hint-text">${escapeHtml((draft.parts || []).map((p) => PART_LABELS[p] || p).join('・'))}（以前の週間プランから引き継いだ予定です。「始める」で前回の条件のままメニューを作ります）</p>`;
  }

  const freqHtml = `
      <div class="sheet-field-head"><span class="sheet-field-label">いつやる</span></div>
      <div class="choice-chips" role="radiogroup" aria-label="いつやる">
        ${Object.entries(ROUTINE_FREQ_LABELS).map(([f, label]) => `<button type="button" class="choice-chip" role="radio" aria-checked="${draft.freq === f}" data-routine-freq="${f}">${label}</button>`).join('')}
      </div>
      ${draft.freq === 'weekdays' ? `
      <div class="choice-chips routine-weekday-chips" role="group" aria-label="曜日">
        ${WEEKDAY_LABELS.map((label, i) => `<button type="button" class="choice-chip" aria-pressed="${draft.weekdays.includes(i)}" data-routine-weekday="${i}">${label}</button>`).join('')}
      </div>` : ''}
      <p class="hint-text">${{
        daily: '毎日ホームに出ます。',
        alternate: 'やった日の次の日は休みで、その次の日にまた出ます。やり忘れて間が空いた時は、やるまで出し続けます。',
        weekdays: '選んだ曜日にホームに出ます。やらなかった日の分は持ち越しません。',
      }[draft.freq]}</p>`;

  // 1日に何回(2026-10-27〜、「朝と夜にエアロバイク」のように分けてやる時)。動画は「やった」が日付だけなので出さない
  const perDay = Number.isInteger(draft.perDay) ? draft.perDay : 1;
  const perDayHtml = draft.kind === 'video' ? '' : `
      <div class="sheet-field-head"><span class="sheet-field-label">1日に何回</span></div>
      <div class="choice-chips" role="radiogroup" aria-label="1日に何回">
        ${[1, 2, 3].map((n) => `<button type="button" class="choice-chip" role="radio" aria-checked="${perDay === n}" data-routine-per-day="${n}">${n}回</button>`).join('')}
      </div>
      ${perDay > 1 ? `<p class="hint-text">${perDay}回やるまでホームに「始める」が出ます（朝と夜に分けてやる時など）。</p>` : ''}`;

  // 通知する時刻(1つ、2026-10-07〜)。iPhoneの時刻選びはそのまま使う(<input type="time">)
  const pushReady = typeof isCardioPushReady === 'function' && isCardioPushReady();
  const remindHtml = `
      <div class="sheet-field-head"><span class="sheet-field-label">通知</span></div>
      <div class="choice-chips" role="radiogroup" aria-label="通知">
        <button type="button" class="choice-chip" role="radio" aria-checked="${!draft.remindAt}" data-routine-remind="off">しない</button>
        <button type="button" class="choice-chip" role="radio" aria-checked="${!!draft.remindAt}" data-routine-remind="on">時刻に知らせる</button>
      </div>
      ${draft.remindAt ? `
      <label class="routine-remind-time">
        <input type="time" class="routine-select" value="${draft.remindAt}" step="300" data-routine-field="remindAt" aria-label="通知する時刻">
      </label>
      <p class="hint-text">やる日のこの時刻に、まだやっていなければ通知します。${pushReady ? '' : '<b>届くようにするには、記録タブ「その他の設定」の「通知」をオンにしてください（Googleでログイン中のみ）。</b>'}</p>` : ''}`;

  const manageHtml = isNew ? '' : `
      <div class="routine-sheet-manage">
        <button type="button" class="ghost-pill-btn" data-routine-toggle-pause>${draft.paused ? '再開する' : '休止する'}</button>
        <button type="button" class="danger-link-btn" data-routine-delete>この予定を削除する</button>
      </div>`;

  body.innerHTML = `${kindHtml}${contentHtml}${freqHtml}${perDayHtml}${remindHtml}
      <p class="error-text" id="routine-sheet-error"></p>${manageHtml}`;
}

// 記録中のトレーニングの概要(「10:32開始」「2/5種目を記録」)。ホームの「トレーニングに戻る」と、
// 別のメニューで開始しようとした時の確認(js/app.jsのhandleStartWorkout)で使う。
function activeSessionSummaryParts(session, startTime) {
  const parts = [];
  if (startTime != null) {
    const d = new Date(startTime);
    const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    const sameDay = localDateKey(d) === localDateKey(new Date());
    parts.push(`${sameDay ? '' : `${d.getMonth() + 1}月${d.getDate()}日 `}${time}開始`);
  }
  const recorded = session.exercises.filter(exerciseHasRecord).length;
  parts.push(`${recorded}/${session.exercises.length}種目を記録`);
  return parts;
}

function activeSessionSummaryText(session, startTime) {
  return activeSessionSummaryParts(session, startTime).join('・');
}

// ホームの一番下の「トレーニングに戻る」。記録中(currentSession)の時だけ出す(2026-10-04)。
// ボトムナビで別画面へ移ると記録画面に戻る手段が無く、もう一度「開始」すると記録が上書きされていた。
function renderHomeResumeWorkout() {
  const container = document.getElementById('home-resume-workout-section');
  if (!container) return;
  // 保存済みのトレーニングが途中の記録として残っていたら、出さずに片付ける(js/app.jsのdropActiveWorkoutIfAlreadySaved)
  if (typeof dropActiveWorkoutIfAlreadySaved === 'function') dropActiveWorkoutIfAlreadySaved();
  if (typeof currentSession === 'undefined' || !currentSession) {
    container.innerHTML = '';
    return;
  }
  syncHomeResumeVisibility();
  container.innerHTML = `
    <div class="today-focus-panel home-resume-panel">
      <div class="home-resume-text">
        <div class="today-focus-title">トレーニング中</div>
        <div class="home-resume-desc">${activeSessionSummaryParts(currentSession, sessionStartTime).map((p) => `<span class="home-resume-desc-part">${escapeHtml(p)}</span>`).join('・')}</div>
      </div>
      <div class="home-resume-actions">
        <button type="button" class="today-focus-start-btn" data-resume-workout>トレーニングに戻る</button>
        <button type="button" class="ghost-pill-btn home-resume-discard-btn" data-discard-workout>やめる（記録しない）</button>
      </div>
    </div>`;
}

// hasStrengthExercise: 本編に有酸素以外(重量・ウォームアップセットの概念がある種目)が1つでもあるか。
// 無ければ「軽い重量・回数で慣らしましょう」の案内は文脈に合わないため省く
// （有酸素だけのメニューには重量もウォームアップセットも存在しないため）。
function buildWarmupHtml(warmup, hasStrengthExercise) {
  // 「何をするか」(howTo)は常に見える場所に出し、「なぜやるか」と対象の種目はⓘの中(2026-10-07〜)。
  // 古いメニュー・記録中のデータの体操はhowToを持たないので、従来どおり名前とⓘだけ。
  const dynamicWarmupHtml = (warmup.dynamic || [])
    .map((d) => `
    <div class="warmup-item">
      <div class="ex-header">
        <div class="ex-meta">${d.label}${d.howTo ? `<span class="warmup-howto">${d.howTo}</span>` : ''}</div>
        <div class="ex-icons">
          <button type="button" class="icon-btn" data-info-toggle aria-label="この動きの説明">ⓘ</button>
        </div>
      </div>
      <div class="ex-info-panel" hidden>
        <p>${d.description}${d.forExercises.length ? `<br>→ このあとの「${d.forExercises.join('・')}」の準備。` : ''}</p>
      </div>
    </div>`)
    .join('');

  // 準備の10秒ストレッチ(warmup.staticStretch)は2026-10-07に廃止(静的ストレッチはクールダウンだけ、ユーザー判断)。
  // 古いメニュー・記録中のデータに残っていても表示しない。

  // 各種目の最初にウォームアップセットを入れるかのON/OFF。設定はlocalStorageに保存され、
  // 自分で切り替えるまで維持される(js/storage.jsのloadWarmupSetsEnabled、切り替え処理はjs/app.jsの
  // handleWarmupSetsToggle)。メニュー確認画面・記録画面の両方に同じスイッチが出る。
  const warmupSetsEnabled = loadWarmupSetsEnabled();
  const warmupSetNoteHtml = hasStrengthExercise
    ? `<label class="warmup-item warmup-sets-toggle">
        <span class="warmup-sets-toggle-text">
          <span class="warmup-sets-toggle-title">各種目の最初にウォームアップセットを入れる</span>
          <span class="warmup-sets-toggle-desc">${warmupSetsEnabled
    ? 'オン：重りを使う種目の本セットの前に、軽い重さで5回ほど慣らすセットが入ります'
    : 'オフ：ウォームアップセットなしで本セットから始めます'}</span>
        </span>
        <input type="checkbox" class="switch-input" data-warmup-sets-toggle ${warmupSetsEnabled ? 'checked' : ''}>
        <span class="switch-track" aria-hidden="true"></span>
      </label>`
    : '';

  return `
    <div class="menu-block">
      <h3>ウォームアップ</h3>
      ${warmup.general ? `<div class="warmup-item"><div class="ex-meta">${warmup.general}</div></div>` : ''}
      ${dynamicWarmupHtml}
      ${warmup.note ? `<p class="hint-text warmup-note">${warmup.note}</p>` : ''}
      ${warmupSetNoteHtml}
    </div>`;
}

function buildCooldownHtml(cooldown) {
  return `
    <div class="menu-block">
      <div class="ex-header">
        <h3 style="margin:0;">クールダウン</h3>
        <div class="ex-icons">
          <button type="button" class="icon-btn" data-info-toggle aria-label="クールダウンのやり方">ⓘ</button>
        </div>
      </div>
      <ul>
        ${cooldown.general ? `<li>${cooldown.general}</li>` : ''}
        ${cooldown.static.map((s) => `<li>${s.label}</li>`).join('')}
      </ul>
      ${cooldown.static.length ? '<p class="hint-text warmup-note">ストレッチは時間がある時に。反動をつけず、痛みのない範囲で。</p>' : ''}
      <div class="ex-info-panel" hidden>
        ${cooldown.static.map((s) => `<p><strong>${s.label.split('（')[0]}</strong><br>${s.description}</p>`).join('')}
      </div>
    </div>`;
}

// セット間の休憩の表示。0秒は「休憩なし」(2026-11-04〜、以前は「休憩0秒」と出ていた)
function setRestText(sec) {
  return Number(sec) > 0 ? `休憩${sec}秒` : '休憩なし';
}

// メニュー確認画面の種目1つ分の「何セット×何回」。
function menuItemMetaText(item, isCircuit) {
  if (item.type === 'cardio') {
    return `有酸素種目（${item.hasDistance ? '時間・距離' : '時間'}を記録${item.targetSec ? `・目標${Math.round(item.targetSec / 60)}分` : ''}）`;
  }
  const valueText = item.holdBased
    ? `${item.targetSec != null ? item.targetSec : loadHoldTargetSec(item.exerciseId)}秒`
    : item.fixedTarget ? `${item.repsMin}回` : `${item.repsMin}〜${item.repsMax}回`;
  if (isCircuit) return valueText;
  const warmupText = item.warmupSets > 0 && loadWarmupSetsEnabled() ? `ウォームアップ${item.warmupSets}セット＋` : '';
  return `${warmupText}${item.sets}セット × ${valueText}　${setRestText(item.restSec)}`;
}

// サーキットの「今日の周回数」「1周ごとの休憩」。周回数は日によって変える前提なので、組み合わせには
// 保存せず、ここ(始める直前)で選ぶ(ユーザー判断、2026-10-06)。前回選んだ値が最初から選ばれている。
function buildCircuitStartHtml(circuit, hasCardio) {
  const restLabel = (sec) => (sec === 0 ? 'なし' : `${sec}秒`);
  return `
    <div class="menu-block circuit-start-block">
      <h3>サーキット</h3>
      <p class="ex-meta">上から順に1セットずつ行い、最後の種目までで1周です。種目の間は休まず次へ進み、周と周の間で下の「1周ごとの休憩」をとります（最後の周の後は休憩なし）。${hasCardio ? '有酸素種目は周回に入れず、全部の周が終わった後に1回だけ行います。' : ''}</p>
      <div class="sheet-field-head"><span class="sheet-field-label">今日の周回数</span></div>
      <div class="choice-chips" role="radiogroup" aria-label="今日の周回数">
        ${CIRCUIT_ROUNDS_OPTIONS.map((n) => `<button type="button" class="choice-chip" role="radio" aria-checked="${circuit.rounds === n}" data-circuit-rounds="${n}">${n}周</button>`).join('')}
      </div>
      <div class="sheet-field-head"><span class="sheet-field-label">1周ごとの休憩</span></div>
      <div class="choice-chips" role="radiogroup" aria-label="1周ごとの休憩">
        ${CIRCUIT_ROUND_REST_OPTIONS.map((sec) => `<button type="button" class="choice-chip" role="radio" aria-checked="${circuit.roundRestSec === sec}" data-circuit-rest="${sec}">${restLabel(sec)}</button>`).join('')}
      </div>
    </div>`;
}

function renderMenu(menu) {
  const container = document.getElementById('menu-content');
  const isCircuit = menu.params.format === 'circuit';

  const goalBlockHtml = menu.params.custom
    ? (isCircuit ? buildCircuitStartHtml(menu.circuit, menu.main.some((item) => item.type === 'cardio')) : `<div class="menu-block"><h3>種目の組み方</h3><div class="ex-meta">自分で選んだ種目</div></div>`)
    : `<div class="menu-block"><h3>目的</h3><div class="ex-meta">${goalLabel(menu.params.goal)}</div></div>`;

  const painNoteHtml = menu.params.painAreas && menu.params.painAreas.length > 0
    ? `<div class="menu-block"><div class="ex-note">気になる部位（${menu.params.painAreas.join('・')}）に負担がかかりやすい種目は除外して作成しています。痛みが続く場合は自己判断せず医療・専門家にご相談ください。</div></div>`
    : '';

  // 所要時間の目安(ウォームアップ・クールダウン込み)。種目の追加・削除にも追従するよう、描画のたびに
  // 今の内容から見積もる。作成時に指定時間へ収めるために行った調整(timeAdjustments)も一言添える(2026-10-04)。
  const estMin = Math.max(1, Math.round(estimateMenuSeconds(menu) / 60));
  const targetMin = Number(menu.params.minutes) || 0;
  const adjustTexts = (menu.timeAdjustments || []).map((a) => {
    if (a === 'rest') return '休憩を短めに';
    if (a === 'warmupSets') return 'ウォームアップセットを1セットに';
    const [, from, to] = String(a).split(':');
    return a.startsWith('drop:') ? `種目を${from}→${to}つに` : '';
  }).filter(Boolean);
  const overTarget = menuOverBudget(menu, targetMin); // 調整処理(fitMenuToTime)と同じ秒単位の基準
  const timeBlockHtml = `
    <div class="menu-block">
      <h3>所要時間</h3>
      <div class="ex-meta">目安 約${estMin}分（ウォームアップ・クールダウン込み）${targetMin > 0 ? `・指定 ${targetMin}分` : ''}</div>
      ${adjustTexts.length && !overTarget ? `<div class="ex-note">${targetMin}分に収めるため、${adjustTexts.join('・')}調整しました。</div>` : ''}
      ${overTarget ? `<div class="ex-note">指定の${targetMin}分より長くなりそうです。種目を減らすか、時間を長めに選び直してください。</div>` : ''}
    </div>`;

  // 時間に収めるために減らした分は「条件に合う種目が少ない」とは別なので、選べた数(availableCount)で判定する
  const shortfallNoteHtml = menu.requestedCount && (menu.availableCount != null ? menu.availableCount : menu.main.length) < menu.requestedCount
    ? `<div class="menu-block"><div class="ex-note">選んだ条件（器具・レベル・部位など）に合う種目が少なく、目安の${menu.requestedCount}種目に対して${menu.availableCount != null ? menu.availableCount : menu.main.length}種目しか選べませんでした。器具を増やす、レベルを上げる、鍛えたい部位を広げるなどすると種目を増やせます。</div></div>`
    : '';

  // サーキットにはウォームアップセットが無い(各種目1セットずつ)ので、その切り替えスイッチも出さない
  const warmupHtml = buildWarmupHtml(menu.warmup, !isCircuit && menu.main.some((item) => item.type !== 'cardio'));

  const mainItemsHtml = menu.main
    .map((item, i) => `
    <div class="menu-block reorder-item" data-reorder-key="${item.exerciseId}">
      <button type="button" class="reorder-delete-badge" aria-label="この種目を削除">×</button>
      <div class="ex-header">
        <div class="ex-name">${favoriteStarHtml(item.exerciseId)}${i + 1}. ${item.name}${item.unilateral ? '（左右それぞれ）' : ''}</div>
        <div class="ex-icons">
          ${item.description ? `<button type="button" class="icon-btn" data-info-toggle aria-label="フォームのポイント">ⓘ</button>` : ''}
          ${item.demoMedia ? `<button type="button" class="icon-btn" data-demo="${item.demoMedia}" aria-label="動きを見る">▶</button>` : ''}
        </div>
      </div>
      <div class="ex-meta">${menuItemMetaText(item, isCircuit)}</div>
      ${item.note ? `<div class="ex-note">${item.note}</div>` : ''}
      ${item.description ? `<div class="ex-info-panel" hidden><p>${item.description}</p></div>` : ''}
    </div>`)
    .join('');

  // 生成後に✕で全種目を削除すると0件になりうる(2026-09-16、Codexレビュー指摘)。
  // その場合は並べ替えツールバーの代わりに空状態の案内を出し、開始ボタンも
  // 無効化する(以前はボタンが押せる状態のまま残り、押すとalert()が出るだけだった)。
  const mainHtml = menu.main.length === 0
    ? `<div class="reorder-list" id="menu-exercise-list"><p class="ex-note">種目がありません。「＋ 種目を追加」から追加してください。</p></div>`
    : `
    <div class="reorder-list" id="menu-exercise-list">
      <div class="reorder-toolbar">
        <span class="reorder-hint">カードを長押しすると並べ替え・削除ができます</span>
        <button type="button" class="reorder-done-btn" data-reorder-done>完了</button>
      </div>
      ${mainItemsHtml}
    </div>`;

  const cooldownHtml = buildCooldownHtml(menu.cooldown);

  container.innerHTML = `
    ${goalBlockHtml}
    ${timeBlockHtml}
    ${painNoteHtml}
    ${shortfallNoteHtml}
    ${warmupHtml}
    <h3 style="margin-top:16px;">本編（${menu.main.length}種目）</h3>
    ${mainHtml}
    <div class="button-row">
      <button type="button" class="secondary-btn" id="menu-add-exercise-btn">＋ 種目を追加</button>
      <button type="button" class="secondary-btn" id="menu-auto-sort-btn">↕ 並び順を自動で整える</button>
    </div>
    <div style="height:16px;"></div>
    ${cooldownHtml}
  `;
  const startBtn = document.getElementById('start-workout-btn');
  if (startBtn) {
    startBtn.disabled = menu.main.length === 0;
    // サーキットは今回の量(何周か)を開始ボタンでも確かめられるようにする
    startBtn.textContent = isCircuit ? `${menu.circuit.rounds}周で開始` : 'このメニューで開始';
  }
}

// 器具ごとの現実的な重量スライダー範囲。bodyweightは重量を扱わないためスライダー自体を出さない。
const WEIGHT_RANGE_BY_EQUIPMENT = {
  dumbbell: { max: 60, step: 0.5 },
  barbell: { max: 200, step: 2.5 },
  machine: { max: 150, step: 2.5 },
};
// 単関節(isolation)のダンベル種目(ハンマーカール等)は軽い重さしか使わないので、範囲を0〜30kgに狭めて
// 7.5kgのような値を選びやすくする(2026-10-07 ユーザー指摘「最大60kgで7.5kgにしたいのに小さくてやりにくい」)。
// 記録の値が30kgを超えている時だけ、その値が入るよう10kg単位で広げる。
const ISOLATION_DUMBBELL_MAX = 30;

// 記録画面の重量スライダーの範囲(重量スライダーを出さない種目はnull)
function weightRangeForExercise(ex) {
  const base = WEIGHT_RANGE_BY_EQUIPMENT[ex.equipment && ex.equipment[0]];
  if (!base) return null;
  if (!(ex.equipment[0] === 'dumbbell' && ex.category === 'isolation')) return base;
  const maxUsed = Math.max(0, ...(ex.sets || []).map((s) => Number(s.weight) || 0));
  return { ...base, max: Math.max(ISOLATION_DUMBBELL_MAX, Math.ceil(maxUsed / 10) * 10) };
}

// 有酸素の「時間」(秒単位で持つ)を「X分Y秒」で表示する。
// ちょうど分の時は「Y秒」を省略する(例: 12分、12分30秒)。
function formatMinSec(totalSeconds) {
  const totalSec = Math.round(Number(totalSeconds));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return s > 0 ? `${m}分${s}秒` : `${m}分`;
}

function formatSliderValue(field, value, holdBased) {
  if (field === 'weight') return `${value} kg`;
  if (field === 'reps') return holdBased ? `${value} 秒` : `${value} 回`;
  if (field === 'rpe') return `RPE ${value}`;
  return value;
}

// 完了にすると縮む(スライダー類を隠す)セット行に、代わりに表示する1行サマリー。
// 何をやったか消えてしまわないよう、reps/RPEを短く残す。
// 2026-09-16修正: 重量は「値ラベル側で既に見えている前提」で含めていなかったが、
// 重量スライダーの`.slider-field`自体が完了時にまるごと隠れる(値ラベルも一緒に消える)
// ため、実際には重量を使う種目(自重換算ではなく実物の重量スライダーがある種目)は
// 完了直後に何kgでやったか分からなくなっていた不具合があった(Codexレビュー指摘)。
// hasWeightField(呼び出し元でその種目に重量スライダーがあるかどうか)がtrueの時だけ
// 先頭に重量を足す。自重種目(自重換算)は元々スライダー自体が無いので対象外のまま。
function setRowSummaryText(set, holdBased, hasWeightField) {
  const reps = holdBased ? `${set.reps}秒` : `${set.reps}回`;
  const weightPart = hasWeightField ? `${set.weight}kg・` : '';
  // サーキットはRPEを聞かない(空)ので、その時は出さない
  const rpePart = set.rpe !== '' && set.rpe != null ? `・RPE${set.rpe}` : '';
  const restNote = holdBased ? holdRestNote(set) : '';
  return `${weightPart}${reps}${restNote ? `（${restNote}）` : ''}${rpePart}`;
}

// sliderFieldHtml/numberWheelHtmlで共通の「ラベル＋現在値」行を組み立てる。
function sliderFieldLabelRowHtml(field, label, exIndex, setIndex, value, holdBased) {
  const labelHtml = field === 'rpe'
    ? `<span>${label} <button type="button" class="rpe-info-btn" data-rpe-info-toggle aria-label="RPEとは">ⓘ</button></span>`
    : `<span>${label}</span>`;
  const rpeReserveHtml = field === 'rpe'
    ? `<span class="rpe-reserve-hint" data-rpe-reserve="${exIndex}:${setIndex}">${rpeReserveText(value)}</span>`
    : '';
  // 保持時間系(プランク等)の秒数は、押すと数字で入力できる(2026-11-04〜、js/app.jsのopenDirectInput)
  const valueHtml = field === 'reps' && holdBased
    ? `<button type="button" class="slider-value slider-value-editable" data-direct-input="hold" data-direct-ex="${exIndex}" data-direct-set="${setIndex}" aria-label="秒数を数字で入力">${formatSliderValue(field, value, holdBased)}</button>`
    : `<span class="slider-value">${formatSliderValue(field, value, holdBased)}</span>`;
  return `<div class="slider-label">${labelHtml}${rpeReserveHtml}${valueHtml}</div>`;
}

// 回数・RPEの入力を、ドラッグして目的の数字に合わせるスライダーではなく、横に並んだ数字を
// 指で流して選ぶ「数字ホイール」にしたもの（2026-08-14、複数回の相談の末に決定）。
// スライダーだと「端まで動かすと範囲が伸びる」仕組みが分かりにくい、太いトラックが密な
// リストで邪魔、目盛りを付けてもごちゃつく、と何を試しても収まりが悪かったため、
// 発想を変えて「範囲固定・スクロールして選ぶ」方式に切り替えた。
// 実体は非表示の<input type="range">のままにし(hidden属性)、ホイールが確定した値を
// その<input>にセットしてinput/changeイベントを発火させることで、handleLogInput側の
// 既存ロジック(値の反映・disabled化・RPE残りレップ表示・自己ベスト判定など)をそのまま
// 使い回している。ホイール自体の描画・ドラッグ処理はjs/app.jsのwireNumberWheels。
// 数字ホイールの中身(トラック+目盛り代わりの数字一覧)だけを組み立てる共通部品。
// 呼び出し側(numberWheelHtml、休憩時間・体重用の各関数)がラベル行や<input>を
// それぞれの文脈に合わせて足す。
// 2026-10-06 操作性の見直し: 数字1マスを36px→44px(Appleが推奨するタップ領域の目安)に広げ、
// 選択中の数字を大きく太く・中央の枠を塗りつぶしの帯にして「今どれが選ばれているか」を一目で
// 分かるようにした。トラック自体をrole=slider・tabindex=0にして、キーボードの←→と読み上げ機能
// (VoiceOverの上下スワイプ=値の増減)でも操作できるようにしている(js/app.jsのwireNumberWheels)。
// label: 読み上げで「回数」等と伝える名前。unit: 読み上げの値に付ける単位(「20回」)。
function numberWheelTrackHtml(min, max, step, { label = '', unit = '' } = {}) {
  const stepsCount = Math.round((max - min) / step);
  const itemsHtml = Array.from({ length: stepsCount + 1 }, (_, i) => {
    const n = Math.round((min + i * step) * 10) / 10;
    return `<div class="number-wheel-item" data-n="${n}" aria-hidden="true">${n}</div>`;
  }).join('');
  return `
          <div class="number-wheel">
            <div class="number-wheel-highlight"></div>
            <div class="number-wheel-fade-left"></div>
            <div class="number-wheel-fade-right"></div>
            <div class="number-wheel-track" role="slider" tabindex="0" aria-label="${escapeHtml(label)}" aria-valuemin="${min}" aria-valuemax="${max}" data-step="${step}" data-unit="${escapeHtml(unit)}">
              <div class="number-wheel-spacer"></div>
              ${itemsHtml}
              <div class="number-wheel-spacer"></div>
            </div>
          </div>`;
}

function numberWheelHtml({ exIndex, setIndex, field, label, min, max, step, value, holdBased, disabled, extraHtml }) {
  const unit = field === 'reps' ? (holdBased ? '秒' : '回') : '';
  return `
        <div class="slider-field">
          ${sliderFieldLabelRowHtml(field, label, exIndex, setIndex, value, holdBased)}
          ${numberWheelTrackHtml(min, max, step, { label, unit })}
          <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-ex="${exIndex}" data-set="${setIndex}" data-field="${field}"${disabled ? ' disabled' : ''} hidden>
          ${extraHtml || ''}
        </div>`;
}

function sliderFieldHtml({ exIndex, setIndex, field, label, min, max, step, value, holdBased, extraHtml, disabled, tickStep }) {
  return `
        <div class="slider-field">
          ${sliderFieldLabelRowHtml(field, label, exIndex, setIndex, value, holdBased)}
          <div class="slider-track-row">
            <span class="slider-bound-label slider-bound-min">${min}</span>
            <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-ex="${exIndex}" data-set="${setIndex}" data-field="${field}"${disabled ? ' disabled' : ''}${tickStep ? ` data-tick-step="${tickStep}"` : ''}>
            <span class="slider-bound-label slider-bound-max">${max}</span>
          </div>
          ${extraHtml || ''}
        </div>`;
}

// ===== 「自分で作る」モード / メニュー画面での種目追加で使う共通部品 =====

function renderCustomWuCd(warmup, cooldown) {
  const container = document.getElementById('custom-wu-cd');
  if (!container) return;

  if (!warmup.general && warmup.dynamic.length === 0 && cooldown.static.length === 0) {
    container.innerHTML = '<p class="hint-text">種目を追加すると、内容に応じたウォームアップ・クールダウンが自動で表示されます。</p>';
    return;
  }

  const warmupItemsHtml = warmup.dynamic
    .map((d, i) => `
    <div class="warmup-item">
      <div class="ex-header">
        <div class="ex-meta">${d.label}${d.howTo ? `<span class="warmup-howto">${d.howTo}</span>` : ''}</div>
        <div class="ex-icons">
          <button type="button" class="icon-btn" data-info-toggle aria-label="この動きの説明">ⓘ</button>
          <button type="button" class="custom-remove-btn" data-custom-remove-warmup="${i}" aria-label="この項目を外す">✕</button>
        </div>
      </div>
      <div class="ex-info-panel" hidden>
        <p>${d.description}${d.forExercises.length ? `<br>→ このあとの「${d.forExercises.join('・')}」の準備。` : ''}</p>
      </div>
    </div>`)
    .join('');

  const cooldownItemsHtml = cooldown.static
    .map((s, i) => `
    <div class="warmup-item cd-item">
      <div class="ex-header">
        <div class="ex-meta">${s.label}</div>
        <div class="ex-icons">
          <button type="button" class="custom-remove-btn" data-custom-remove-cooldown="${i}" aria-label="この項目を外す">✕</button>
        </div>
      </div>
    </div>`)
    .join('');

  container.innerHTML = `
    <div class="menu-block">
      <h3>ウォームアップ（自動）</h3>
      ${warmup.general ? `<div class="warmup-item"><div class="ex-meta">${warmup.general}</div></div>` : ''}
      ${warmupItemsHtml}
    </div>
    <div class="menu-block">
      <h3>クールダウン（自動）</h3>
      ${cooldown.general ? `<div class="warmup-item cd-item"><div class="ex-meta">${cooldown.general}</div></div>` : ''}
      ${cooldownItemsHtml}
    </div>`;
}

// 「自分で作る」の種目1つ分の目標を短い文にする(一覧の行・メニュー確認画面で使う)。
// 例: 種目ごと「3セット × 20回・休憩90秒」、サーキット「20回」「45秒」。
function customTargetValueText(target) {
  return target.timed ? `${target.sec}秒` : `${target.reps}回`;
}

function customTargetSummaryText(target, format, restSec) {
  if (format === 'circuit') return customTargetValueText(target);
  return `${target.sets}セット × ${customTargetValueText(target)}・${setRestText(restSec)}`;
}

// 一覧の各行は「何回・何セットか」の要約だけを出し、行の下半分(要約ボタン)をタップすると
// 下から編集画面(renderCustomTargetSheet)が出る(2026-10-06)。以前は休憩時間のホイールだけが
// 各行に直接並んでいたが、回数・セット数まで行ごとに並べると数字だらけで縦スクロールの邪魔になるため。
// 種目名の部分は今まで通り長押しで並べ替えられる(ボタンの上から長押ししても並べ替えは始まらない)。
function renderCustomExerciseList(customExercises, customRestSec, customTargets = {}, format = 'sets') {
  const container = document.getElementById('custom-exercise-list');
  const countEl = document.getElementById('custom-exercise-count');
  if (countEl) countEl.textContent = customExercises.length;
  if (!container) return;

  if (customExercises.length === 0) {
    container.innerHTML = '<p class="empty-text">まだ種目がありません。「＋ 種目を追加」から選んでください。</p>';
    return;
  }

  const itemsHtml = customExercises
    .map((ex, i) => {
      // 有酸素種目は回数・セット・休憩という概念がないため、「有酸素種目」のバッジと目標時間だけを表示する
      const bodyHtml = ex.type === 'cardio'
        ? `<span class="picker-item-cardio-badge">有酸素種目</span>
      ${cardioTargetButtonHtml(customCardioTargetMin(ex, customTargets[ex.id]), `data-cardio-target-custom="${ex.id}"`, ex.name)}`
        : (() => {
          const restSec = customRestSec[ex.id] != null ? customRestSec[ex.id] : 90;
          const target = normalizeCustomTarget(ex, customTargets[ex.id]);
          return `
      <button type="button" class="custom-target-btn" data-custom-target-edit="${ex.id}" aria-label="${escapeHtml(ex.name)}の回数・セット数を変える">
        <span class="custom-target-summary">${customTargetSummaryText(target, format, restSec)}</span>
        <span class="custom-target-chevron" aria-hidden="true">変更 ›</span>
      </button>`;
        })();
      return `
    <div class="custom-exercise-item reorder-item" data-reorder-key="${ex.id}">
      <button type="button" class="reorder-delete-badge" aria-label="この種目を削除">×</button>
      <div class="ex-name">${favoriteStarHtml(ex.id)}${i + 1}. ${ex.name}${ex.unilateral ? '（左右それぞれ）' : ''}</div>
      ${bodyHtml}
    </div>`;
    })
    .join('');

  container.innerHTML = `
    <div class="reorder-toolbar">
      <span class="reorder-hint">カードを長押しすると並べ替え・削除ができます</span>
      <button type="button" class="reorder-done-btn" data-reorder-done>完了</button>
    </div>
    ${itemsHtml}`;
}

// ===== 回数・セット数の編集画面（「自分で作る」、2026-10-06〜） =====
// 数の選び方は、数の種類で使い分ける(Codexと相談して決定):
// - セット数(1〜5がほとんど): 横に並んだボタンを1回タップ。6以上は「6〜」を押すと6〜10のホイールが出る
// - 回数(1〜100)・秒数(5〜300、5秒刻み)・休憩(0〜300秒、15秒刻み): 数字ホイール＋よく使う値のボタン。
//   ボタンは「ホイールをその値まで動かす近道」で、別の選択状態は持たない(20回から50回へ流す手間を省く)
// 編集した値はその場で反映し(js/app.jsのwireCustomTargetSheet)、「完了」で閉じる。
const CUSTOM_REPS_PRESETS = [10, 15, 20, 30, 50];
const CUSTOM_SEC_PRESETS = [20, 30, 45, 60, 90];
// 0は「なし」と表示する(2026-11-04〜、休憩をつけない選択をボタン1つでできるように)
const CUSTOM_REST_PRESETS = [0, 30, 60, 90, 120];
const CUSTOM_SETS_CHIPS = [1, 2, 3, 4, 5];

function wheelPresetButtonsHtml(presets, value, unit, zeroLabel = null) {
  return `
      <div class="wheel-presets" role="group" aria-label="よく使う値">
        ${presets.map((n) => `<button type="button" class="wheel-preset-btn${Number(value) === n ? ' is-current' : ''}" data-wheel-preset="${n}">${n === 0 && zeroLabel ? zeroLabel : `${n}${unit}`}</button>`).join('')}
      </div>`;
}

// 編集画面の中の、ホイール1つ分(大きな現在値＋ホイール＋よく使う値)。
// field: 'value'(回数/秒数) | 'rest'(休憩) | 'sets'(6以上のセット数)。値は非表示の<input>に入る。
function sheetWheelFieldHtml({ field, label, unit, min, max, step, value, presets, zeroLabel = null, inputAttr = 'data-custom-target-field' }) {
  return `
      <div class="slider-field sheet-wheel-field" data-sheet-field="${field}">
        <div class="sheet-field-head">
          <span class="sheet-field-label">${label}</span>
          <span class="sheet-big-value"><span class="slider-value" data-sheet-value-num>${value}</span><span class="sheet-big-unit">${unit}</span></span>
        </div>
        ${numberWheelTrackHtml(min, max, step, { label, unit })}
        <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" ${inputAttr}="${field}" hidden>
        ${presets ? wheelPresetButtonsHtml(presets, value, unit, zeroLabel) : ''}
      </div>`;
}

function renderCustomTargetSheet(ex, target, restSec, format) {
  const body = document.getElementById('custom-target-sheet-body');
  const title = document.getElementById('custom-target-sheet-title');
  if (!body) return;
  if (title) title.textContent = ex.name;

  const modeHtml = `
      <div class="segmented" role="radiogroup" aria-label="数え方">
        <button type="button" class="segmented-btn" role="radio" aria-checked="${!target.timed}" data-custom-target-mode="reps">回数で数える</button>
        <button type="button" class="segmented-btn" role="radio" aria-checked="${target.timed}" data-custom-target-mode="time">時間で測る</button>
      </div>`;

  const valueHtml = target.timed
    ? sheetWheelFieldHtml({ field: 'value', label: '時間', unit: '秒', min: CUSTOM_SEC_MIN, max: CUSTOM_SEC_MAX, step: CUSTOM_SEC_STEP, value: target.sec, presets: CUSTOM_SEC_PRESETS })
    : sheetWheelFieldHtml({ field: 'value', label: '回数', unit: '回', min: CUSTOM_REPS_MIN, max: CUSTOM_REPS_MAX, step: 1, value: target.reps, presets: CUSTOM_REPS_PRESETS });

  // サーキットでは各種目1セットずつ×周回数なので、セット数と種目ごとの休憩は出さない
  // (周回数・1周ごとの休憩は開始前の画面で選ぶ)。
  const many = target.sets > CUSTOM_SETS_CHIPS[CUSTOM_SETS_CHIPS.length - 1];
  const setsHtml = format === 'circuit' ? `
      <p class="hint-text sheet-circuit-note">サーキットでは各種目を1セットずつ行います。周回数は始める前に選びます。</p>` : `
      <div class="sheet-field">
        <div class="sheet-field-head"><span class="sheet-field-label">セット数</span></div>
        <div class="choice-chips" role="radiogroup" aria-label="セット数">
          ${CUSTOM_SETS_CHIPS.map((n) => `<button type="button" class="choice-chip" role="radio" aria-checked="${!many && target.sets === n}" data-custom-target-sets="${n}">${n}</button>`).join('')}
          <button type="button" class="choice-chip" role="radio" aria-checked="${many}" data-custom-target-sets="more">${many ? target.sets : '6〜'}</button>
        </div>
        ${many ? sheetWheelFieldHtml({ field: 'sets', label: 'セット数', unit: 'セット', min: 6, max: CUSTOM_SETS_MAX, step: 1, value: target.sets }) : ''}
      </div>
      ${sheetWheelFieldHtml({ field: 'rest', label: 'セット間の休憩', unit: '秒', min: 0, max: 300, step: 15, value: restSec, presets: CUSTOM_REST_PRESETS, zeroLabel: 'なし' })}`;

  body.innerHTML = `
      ${modeHtml}
      ${valueHtml}
      ${setsHtml}
      <p class="hint-text sheet-wheel-hint">数字は左右に動かすか、見えている数字をタップして選べます。</p>`;
}

// ===== 有酸素種目の目標時間（2026-10-06〜） =====
// 「自分で作る」の一覧と記録画面の有酸素カードに出す「目標 20分　変更 ›」。押すと下から
// 目標時間の編集シート(renderCardioTargetSheet、js/app.jsのwireCardioTargetSheet)が出る。
const CARDIO_TARGET_PRESETS = [10, 15, 20, 30, 45, 60];
const CARDIO_TARGET_DEFAULT_MIN = 20; // 「目標あり」に切り替えた時の最初の値

function cardioTargetText(min) {
  return min ? `目標 ${min}分` : '目標なし';
}

function cardioTargetButtonHtml(min, attr, name) {
  return `
      <button type="button" class="custom-target-btn cardio-target-btn" ${attr} aria-label="${escapeHtml(name)}の目標時間を変える">
        <span class="custom-target-summary" data-cardio-target-text>${cardioTargetText(min)}</span>
        <span class="custom-target-chevron" aria-hidden="true">変更 ›</span>
      </button>`;
}

function renderCardioTargetSheet(name, min) {
  const body = document.getElementById('cardio-target-sheet-body');
  const title = document.getElementById('cardio-target-sheet-title');
  if (!body) return;
  if (title) title.textContent = name;
  body.innerHTML = `
      <div class="segmented" role="radiogroup" aria-label="目標時間">
        <button type="button" class="segmented-btn" role="radio" aria-checked="${!!min}" data-cardio-target-mode="on">目標を決める</button>
        <button type="button" class="segmented-btn" role="radio" aria-checked="${!min}" data-cardio-target-mode="off">決めない</button>
      </div>
      ${min ? `
      ${sheetWheelFieldHtml({ field: 'cardioMin', label: '目標時間', unit: '分', min: CARDIO_TARGET_MIN_MIN, max: CARDIO_TARGET_MIN_MAX, step: 1, value: min, presets: CARDIO_TARGET_PRESETS, inputAttr: 'data-cardio-target-field' })}
      <p class="hint-text sheet-wheel-hint">計測中にこの時間になると音で知らせます（計測は止まりません）。他のアプリを開いている間は鳴らず、Compstackに戻った時に知らせます（音が出ない時は計測画面をタップ）。iPhoneの消音モード中は鳴りません。</p>` : `
      <p class="hint-text sheet-wheel-hint">目標を決めると、計測中にその時間になった時に音で知らせます。</p>`}`;
}

// 「自分で作る」画面の上部、保存済みの種目組み合わせ一覧(折りたたみ内)。
function renderCustomTemplateList(templates) {
  const container = document.getElementById('custom-template-list');
  if (!container) return;

  if (templates.length === 0) {
    container.innerHTML = '<p class="hint-text">まだ保存した組み合わせはありません。種目を選んだあと、下の「この組み合わせを保存」から追加できます。</p>';
    return;
  }

  container.innerHTML = templates.map((t) => {
    const date = new Date(t.createdAt);
    const dateLabel = `${date.getMonth() + 1}/${date.getDate()}`;
    return `
    <div class="template-item">
      <button type="button" class="template-item-main" data-template-load="${escapeHtml(t.id)}">
        <div class="template-name">${escapeHtml(t.name)}</div>
        <div class="template-meta">${t.format === 'circuit' ? 'サーキット・' : ''}${t.exerciseIds.length}種目・${dateLabel}保存</div>
      </button>
      <button type="button" class="template-delete-btn" data-template-delete="${escapeHtml(t.id)}" aria-label="この組み合わせを削除">✕</button>
    </div>`;
  }).join('');
}

// equipmentFilter: 「要望から作る」で選んだ器具の配列(絞り込み対象外ならnull/undefined)。
// 有酸素種目は器具の概念が別枠(cardio_outdoor等)で噛み合わないため、絞り込みの対象外にして
// 常に表示する（有酸素はメニュー画面から手動追加できる仕様のため、消えてしまうと追加できなくなる）。
function renderExercisePicker(query, isSelectedFn, filterMode, equipmentFilter, { excludeCardio = false } = {}) {
  const listEl = document.getElementById('exercise-picker-list');
  const q = (query || '').trim().toLowerCase();
  let pool = EXERCISES;
  if (filterMode === 'favorites') {
    const favorites = new Set(loadFavorites());
    pool = EXERCISES.filter((ex) => favorites.has(ex.id));
  } else if (filterMode === 'recent') {
    const recentIds = recentExerciseIds();
    const byId = Object.fromEntries(EXERCISES.map((ex) => [ex.id, ex]));
    pool = recentIds.map((id) => byId[id]).filter(Boolean);
  }
  if (equipmentFilter) {
    pool = pool.filter((ex) => ex.type === 'cardio' || ex.equipment.some((e) => equipmentFilter.includes(e)));
  }
  if (excludeCardio) pool = pool.filter((ex) => ex.type !== 'cardio');
  const matches = pool.filter((ex) => !q || ex.name.toLowerCase().includes(q));

  if (matches.length === 0) {
    const emptyMessage = filterMode === 'favorites'
      ? 'お気に入りの種目がありません。★を押すと登録できます'
      : filterMode === 'recent'
        ? 'まだ実施した種目がありません'
        : '見つかりませんでした';
    listEl.innerHTML = `<div class="exercise-picker-empty">${emptyMessage}</div>`;
    return;
  }

  listEl.innerHTML = matches
    .map((ex) => {
      // 有酸素種目は「胸」「背中」のような部位ラベルの代わりに、検索中でもひと目で
      // 見分けられるよう見た目の違うバッジで「有酸素」と表示する
      const typeLabelHtml = ex.type === 'cardio'
        ? '<span class="picker-item-cardio-badge">有酸素</span>'
        : `<span class="picker-item-muscle">${(ex.primary || []).map((m) => MUSCLE_GROUPS[m] || m).join('・')}</span>`;
      const selected = isSelectedFn(ex.id);
      return `
    <div class="exercise-picker-item${selected ? ' selected' : ''}">
      ${favoriteStarHtml(ex.id)}
      <button type="button" class="exercise-picker-item-main" data-picker-exercise="${ex.id}">
        <span>${selected ? '✓ ' : ''}${ex.name}</span>
        ${typeLabelHtml}
      </button>
    </div>`;
    })
    .join('');
}

// ===== 進捗グラフ（チャートライブラリは使わず、インラインSVGを自前で組み立てる） =====

function formatShortDate(iso) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

// 記録画面：種目カードに出す小さな推移スパークライン。装飾的な一目確認用で、
// 軸やツールチップは持たず、直近値だけを右にテキストで直接ラベル表示する。
// 種目のタイプ(保持時間系／自重／重量設定あり)によって、進捗グラフで何を見せるかを決める。
function progressMetricInfo(exerciseMeta) {
  if (exerciseMeta.type === 'cardio') {
    return exerciseMeta.hasDistance
      ? { title: '距離の推移（直近12回）', caption: '距離', valueFormatter: (v) => `${v.toFixed(1)}km`, detailFormatter: (p) => formatMinSec(p.duration) }
      : { title: '時間の推移（直近12回）', caption: '時間', valueFormatter: (v) => formatMinSec(v) };
  }
  if (exerciseMeta.holdBased) {
    return {
      title: '保持時間の推移（直近12回）',
      caption: '保持時間',
      valueFormatter: (v) => formatDuration(v),
    };
  }
  if (isBodyweightLoadExercise(exerciseMeta)) {
    return {
      title: '回数の推移（直近12回）',
      caption: '回数',
      valueFormatter: (v) => `${Math.round(v)}回`,
    };
  }
  return {
    title: '重量の推移（直近12回）',
    caption: '重量',
    valueFormatter: (v) => `${Math.round(v)}kg`,
    detailFormatter: (p) => `${p.reps}回`,
  };
}

function buildProgressSparklineHtml(points, valueFormatter, caption) {
  if (points.length < 2) return '';
  const width = 120;
  const height = 36;
  const padX = 4;
  const padY = 5;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const coords = points.map((p, i) => [
    padX + (i / (points.length - 1)) * innerW,
    padY + innerH - ((p.value - min) / range) * innerH,
  ]);
  const path = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lastX, lastY] = coords[coords.length - 1];
  const lastValueText = valueFormatter(points[points.length - 1].value);
  return `
    <div class="progress-sparkline-wrap">
      <svg class="progress-sparkline" viewBox="0 0 ${width} ${height}" role="img" aria-label="直近の推移、最新値は${lastValueText}">
        <path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="${lastX.toFixed(1)}" cy="${lastY.toFixed(1)}" r="3" fill="var(--accent)" />
      </svg>
      <span class="progress-sparkline-label">${caption ? `${caption} ` : ''}${lastValueText}</span>
    </div>`;
}

// このセッション内で、より前にやった種目が同じ主動筋を使っていれば、その筋肉名の配列を返す。
// 疲労で回数・重量が普段より下がっていても、それが「今日たまたま調子が悪い」のではなく
// 「先に同じ筋肉を使う種目をやったから」だと分かるようにするため。
function priorSameMuscleOverlap(session, exIndex) {
  const current = session.exercises[exIndex];
  if (!current || !current.primary) return [];
  const priorMuscles = new Set();
  for (let i = 0; i < exIndex; i += 1) {
    (session.exercises[i].primary || []).forEach((m) => priorMuscles.add(m));
  }
  return current.primary.filter((m) => priorMuscles.has(m));
}

function buildPrefatigueNoteHtml(session, exIndex) {
  const overlap = priorSameMuscleOverlap(session, exIndex);
  if (overlap.length === 0) return '';
  const muscleLabel = overlap.map((m) => MUSCLE_GROUPS[m] || m).join('・');
  return `<div class="ex-prefatigue-note">⚠ この前に${muscleLabel}を使う種目をやっています。疲労で回数・重量がいつもより下がることがあります</div>`;
}

// 本セット(ウォームアップ除く)の回数(または保持秒数)を1セット目から順に並べ、
// 1セット目から最終セットでどれだけ変わったかを添える。セット間の疲労の見え方を確認するため。
function buildRepsProgressionText(sets, holdBased) {
  const values = sets.filter((s) => !s.isWarmup).map((s) => Number(s.reps) || 0);
  if (values.length < 2) return '';
  const unit = holdBased ? '秒' : '回';
  const label = holdBased ? '保持時間の推移' : '回数の推移';
  const first = values[0];
  const last = values[values.length - 1];
  const diffText = last < first
    ? `（1セット目から${first - last}${unit}減少）`
    : last > first
      ? `（1セット目から${last - first}${unit}増加）`
      : '（変化なし）';
  return `${label}: ${values.map((v) => `${v}${unit}`).join('→')}${diffText}`;
}

// 履歴画面：セッション全体の推移を見る大きめのグラフ。軸・グリッド・タップでのツールチップつき。
// fitToData: 縦軸を0始まりではなく実データの最小〜最大に合わせる(体重のように値の変動幅が
//   絶対値に比べてごく小さいものは、0始まりだと線がほぼ平らになり変化が読み取れないため)。
// timeScale: 横軸を記録の回数ではなく実際の日付の間隔で並べる(毎日とは限らない体重記録で、
//   間が空いた期間を詰めて見せないため)。
// overlay(2026-10-06〜、体重の7日平均用): pointsと同じ長さの配列 [{ value, weak, breakBefore }]。
// 指定すると、pointsは線で結ばず薄い点だけにし、overlayを太線で重ねる。weak(記録が少ない)の点を含む区間は点線、
// breakBefore(前の点から間が空きすぎ)の区間は線をつながない。タップの当たり判定はpoints側にだけ持たせ、
// overlayの値はdetailFormatterでツールチップに出す(同じ日に2つの当たり判定を重ねないため)。
function buildProgressTrendChartHtml(points, { title, valueFormatter, detailFormatter, fitToData = false, timeScale = false, overlay = null, overlayLabel = '', subtitleHtml = '' }) {
  if (points.length < 2) return '';
  const width = 320;
  const height = 160;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const values = points.map((p) => p.value).concat(overlay ? overlay.map((o) => o.value) : []);
  let axisMin = 0;
  let axisMax = Math.max(...values) || 1;
  if (fitToData) {
    const dataMin = Math.min(...values);
    const dataMax = Math.max(...values);
    const margin = Math.max((dataMax - dataMin) * 0.15, 0.5);
    axisMin = Math.max(0, Math.floor((dataMin - margin) * 2) / 2);
    axisMax = Math.ceil((dataMax + margin) * 2) / 2;
  }
  const axisRange = axisMax - axisMin || 1;
  const times = points.map((p) => new Date(p.date).getTime());
  const firstTime = times[0];
  const timeSpan = times[times.length - 1] - firstTime || 1;
  const coords = points.map((p, i) => ({
    x: padL + (timeScale ? ((times[i] - firstTime) / timeSpan) * innerW : (i / (points.length - 1)) * innerW),
    y: padT + innerH - ((p.value - axisMin) / axisRange) * innerH,
    p,
  }));
  const path = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const yOf = (v) => padT + innerH - ((v - axisMin) / axisRange) * innerH;
  let overlayHtml = '';
  if (overlay) {
    const segs = [];
    for (let i = 1; i < coords.length; i += 1) {
      if (overlay[i].breakBefore) continue;
      const dashed = overlay[i].weak || overlay[i - 1].weak;
      segs.push(`<line x1="${coords[i - 1].x.toFixed(1)}" y1="${yOf(overlay[i - 1].value).toFixed(1)}" x2="${coords[i].x.toFixed(1)}" y2="${yOf(overlay[i].value).toFixed(1)}"
          stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round"${dashed ? ' stroke-dasharray="4 4" stroke-opacity="0.7"' : ''} />`);
    }
    const last = coords[coords.length - 1];
    const lastY = yOf(overlay[overlay.length - 1].value);
    // 線の終わりに直接名前を付ける(凡例を見に行かなくても何の線か分かるように)
    const label = overlayLabel ? `<text x="${Math.min(last.x, width - padR).toFixed(1)}" y="${(lastY - 8).toFixed(1)}" text-anchor="end" class="chart-overlay-label">${overlayLabel}</text>` : '';
    const marks = coords.map((c, i) => `<circle cx="${c.x.toFixed(1)}" cy="${yOf(overlay[i].value).toFixed(1)}" r="2.5" fill="var(--accent)"${overlay[i].weak ? ' fill-opacity="0.6"' : ''} style="pointer-events:none;" />`);
    overlayHtml = segs.join('') + marks.join('') + label;
  }

  const gridLines = [0, 0.5, 1]
    .map((frac) => {
      const y = padT + innerH - frac * innerH;
      const rawVal = axisMin + frac * axisRange;
      const val = fitToData ? (Math.round(rawVal * 10) / 10).toString() : Math.round(rawVal);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" />
        <text x="${padL - 6}" y="${y.toFixed(1)}" text-anchor="end" dominant-baseline="middle" class="chart-axis-label">${val}</text>`;
    })
    .join('');

  const labelIdxs = new Set([0, coords.length - 1]);
  if (coords.length >= 5) labelIdxs.add(Math.floor((coords.length - 1) / 2));
  const xLabels = coords
    .map((c, i) => (labelIdxs.has(i)
      ? `<text x="${c.x.toFixed(1)}" y="${height - 6}" text-anchor="middle" class="chart-axis-label">${formatShortDate(c.p.date)}</text>`
      : ''))
    .join('');

  const dots = coords
    .map((c) => `
        <circle class="chart-point" data-chart-date="${formatShortDate(c.p.date)}" data-chart-value="${valueFormatter(c.p.value)}"
          data-chart-detail="${detailFormatter ? detailFormatter(c.p) : ''}"
          cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="10" fill="transparent" />
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3" fill="${overlay ? 'var(--text-dim)' : 'var(--accent)'}"${overlay ? ' fill-opacity="0.6"' : ''} style="pointer-events:none;" />`)
    .join('');

  return `
    <div class="progress-trend-chart-wrap">
      <h3 style="margin-bottom:4px;">${title}</h3>
      ${subtitleHtml}
      <div class="progress-trend-chart" style="position:relative;">
        <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="${title}のグラフ">
          ${gridLines}
          ${overlay ? overlayHtml : `<path d="${path}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`}
          ${dots}
          ${xLabels}
        </svg>
        <div class="chart-tooltip" hidden></div>
      </div>
    </div>`;
}

// 記録画面のセットの「回数(または秒)」の数字ホイール。通常の記録画面とサーキットで共通。
function buildRepsWheelHtml(ex, exIndex, setIndex, s) {
  // 回数の上限は「自分で作る」で選べる上限(100回)に揃える(2026-10-06、以前は50回)
  return numberWheelHtml({
    exIndex, setIndex, field: 'reps', label: ex.holdBased ? '秒' : '回数',
    min: 0, max: ex.holdBased ? 300 : 100, step: 1, value: s.reps, holdBased: ex.holdBased, disabled: s.done,
    extraHtml: ex.holdBased ? `<button type="button" class="hold-timer-btn" data-hold-timer="${exIndex}:${setIndex}">▶ 計測</button>
          <div class="hold-rest-note" data-hold-rest-note="${exIndex}:${setIndex}"${holdRestNote(s) ? '' : ' hidden'}>${escapeHtml(holdRestNote(s))}</div>` : '',
  });
}

function buildDoneToggleHtml(exIndex, setIndex, s) {
  return `
            <label class="done-toggle">
              <input type="checkbox" ${s.done ? 'checked' : ''} data-ex="${exIndex}" data-set="${setIndex}" data-field="done">
              <span class="done-toggle-pill">完了</span>
            </label>`;
}

// サーキットの記録画面(2026-10-06〜)。記録の形は通常と同じ「種目×セット」(n周目＝各種目のn番目のセット、
// js/workout-log.jsのcreateSessionFromMenu参照)だが、種目ごとのカードに並べると1周するたびに
// 画面を上下に行き来することになるため、「1周目」「2周目」…の周回ごとに、その周でやる種目を順に並べる。
// RPEも通常と同じくセットごとに記録する(2026-10-06にユーザー要望で追加)。data-ex/data-setは通常の記録画面と同じなので、入力の処理
// (js/app.jsのhandleLogInput)・計測タイマー・前回実績・保存はすべて共通。
function buildCircuitRoundsHtml(session) {
  const { rounds, roundRestSec } = session.circuit;
  const strength = session.exercises
    .map((ex, exIndex) => ({ ex, exIndex }))
    .filter(({ ex }) => ex.type !== 'cardio');
  // 有酸素種目だけのサーキットは周回が空(0/0)になるので、周回の表示自体を出さない
  if (strength.length === 0) return '';
  const roundsHtml = Array.from({ length: rounds }, (_, r) => {
    const doneCount = strength.filter(({ ex }) => ex.sets[r] && ex.sets[r].done).length;
    const rowsHtml = strength.map(({ ex, exIndex }, order) => {
      const s = ex.sets[r];
      if (!s) return '';
      const weightRange = weightRangeForExercise(ex);
      const weightField = ex.holdBased || !weightRange
        ? ''
        : sliderFieldHtml({ exIndex, setIndex: r, field: 'weight', label: '重量', min: 0, max: weightRange.max, step: weightRange.step, value: s.weight, disabled: s.done });
      const targetText = ex.holdBased ? `${ex.holdTargetSec}秒` : `${ex.repsMin}回`;
      return `
        <div class="set-row circuit-row${s.done ? ' is-done' : ''}">
          <div class="set-row-head">
            <span class="circuit-row-name">${order + 1}. ${escapeHtml(ex.name)}${ex.unilateral ? '（左右それぞれ）' : ''}<span class="circuit-row-target">目標 ${targetText}</span></span>
            <span class="set-row-summary" data-set-summary="${exIndex}:${r}">${s.done ? setRowSummaryText(s, ex.holdBased, !!weightField) : ''}</span>
            ${ex.description ? `<button type="button" class="icon-btn" data-info-toggle aria-label="フォームのポイント">ⓘ</button>` : ''}
            ${buildDoneToggleHtml(exIndex, r, s)}
          </div>
          ${ex.description ? `<div class="ex-info-panel" hidden><p>${ex.description}</p></div>` : ''}
          <div class="set-pr-badge" data-pr-badge="${exIndex}:${r}" hidden>🏆 自己ベスト更新！</div>
          ${weightField}
          ${buildRepsWheelHtml(ex, exIndex, r, s)}
          ${numberWheelHtml({ exIndex, setIndex: r, field: 'rpe', label: 'RPE', min: RPE_SCALE.min, max: RPE_SCALE.max, step: RPE_SCALE.step, value: s.rpe, disabled: s.done })}
        </div>`;
    }).join('');
    return `
      <div class="circuit-round" data-circuit-round="${r}">
        <div class="circuit-round-head">
          <h3>${r + 1}周目</h3>
          <span class="circuit-round-progress${doneCount === strength.length ? ' is-complete' : ''}" data-circuit-round-progress="${r}">${doneCount}/${strength.length}</span>
        </div>
        ${rowsHtml}
      </div>`;
  }).join('');
  return `
      <div class="menu-block circuit-log-intro">
        <div class="ex-meta">サーキット 全${rounds}周・1周ごとの休憩${roundRestSec > 0 ? `${roundRestSec}秒` : 'なし'}</div>
        <div class="ex-note">上から順に、できたら「完了」を押して次の種目へ進みます。</div>
      </div>
      ${roundsHtml}`;
}

// 記録画面の見出しの右に「10月23日 21:00開始」(2026-10-24〜、ユーザー要望「何日の何時何分に始めたのか見たい」)。
// 今日でも日付を出す(前日の記録を開き直した時に、今日の分と見分けられるように)。
function renderLogStartedAt(session) {
  const el = document.getElementById('log-started-at');
  if (!el) return;
  const d = new Date(session && session.date);
  if (Number.isNaN(d.getTime())) {
    el.textContent = '';
    return;
  }
  el.textContent = `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}開始`;
}

function renderLog(session) {
  renderLogStartedAt(session);
  const container = document.getElementById('log-content');
  const isCircuit = !!session.circuit;
  // ウォームアップは怪我予防に関わるため、記録画面を開いた時点で最初から展開しておく
  // （クールダウンはセット記録が終わった後に見るものなので緊急度が違い、従来通り折りたたみのまま）。
  const warmupHtml = `
    <details class="section-toggle" open>
      <summary><span class="section-toggle-title">ウォームアップ</span><span class="section-toggle-chevron">▾</span></summary>
      ${buildWarmupHtml(session.warmup, !isCircuit && session.exercises.some((ex) => ex.type !== 'cardio'))}
    </details>`;
  const cooldownHtml = `
    <details class="section-toggle">
      <summary><span class="section-toggle-title">クールダウン</span><span class="section-toggle-chevron">▾</span></summary>
      ${buildCooldownHtml(session.cooldown)}
    </details>`;
  if (isCircuit) {
    // 有酸素種目は周回に入れず、周回の後に通常のカードで出す
    const cardioHtml = session.exercises
      .map((ex, exIndex) => (ex.type === 'cardio' ? buildCardioExerciseCardHtml(ex, exIndex) : ''))
      .join('');
    container.innerHTML = warmupHtml + buildCircuitRoundsHtml(session) + cardioHtml + cooldownHtml;
    return;
  }
  const exercisesHtml = session.exercises
    .map((ex, exIndex) => (ex.type === 'cardio' ? buildCardioExerciseCardHtml(ex, exIndex) : `
    <div class="exercise-card">
      <div class="ex-header">
        <div class="ex-name">${favoriteStarHtml(ex.exerciseId)}${exIndex + 1}. ${ex.name}${ex.unilateral ? '（左右それぞれ）' : ''}</div>
        <div class="ex-icons">
          ${ex.description ? `<button type="button" class="icon-btn" data-info-toggle aria-label="フォームのポイント">ⓘ</button>` : ''}
          ${ex.demoMedia ? `<button type="button" class="icon-btn" data-demo="${ex.demoMedia}" aria-label="動きを見る">▶</button>` : ''}
        </div>
      </div>
      ${ex.holdBased ? buildHoldTargetMetaHtml(ex, exIndex) : `<div class="ex-meta">目標 ${ex.fixedTarget ? ex.repsMin : `${ex.repsMin}〜${ex.repsMax}`}回　${setRestText(ex.restSec)}</div>`}
      ${ex.description ? `<div class="ex-info-panel" hidden><p>${ex.description}</p></div>` : ''}
      <div class="ex-note">${ex.suggestion.text}</div>
      ${buildPrefatigueNoteHtml(session, exIndex)}
      ${(() => {
        const metricInfo = progressMetricInfo(ex);
        return buildProgressSparklineHtml(
          exerciseProgressSeries(ex.exerciseId, ex, 8),
          metricInfo.valueFormatter,
          metricInfo.caption,
        );
      })()}
      <div class="ex-reps-progression" data-ex-reps-progression="${exIndex}">${buildRepsProgressionText(ex.sets, ex.holdBased)}</div>
      ${(() => {
        let workingN = 0;
        return ex.sets
          .map((s, setIndex) => {
            const label = s.isWarmup ? 'ウォームアップ：軽い重さで慣らす' : `${(workingN += 1)}`;
            const weightRange = weightRangeForExercise(ex);
            const weightField = ex.holdBased || !weightRange
              ? ''
              : sliderFieldHtml({ exIndex, setIndex, field: 'weight', label: '重量', min: 0, max: weightRange.max, step: weightRange.step, value: s.weight, disabled: s.done });
            // 回数/RPEは、スライダー(ドラッグして値を合わせる)ではなく数字ホイール
            // (横に流して選ぶ)を使う。何度か試行錯誤した末の結論で、詳細は
            // numberWheelHtmlのコメント参照。範囲は固定(ホイールは端の伸び縮みが
            // 要らない=広めに取っても選びやすい)。
            const repsField = buildRepsWheelHtml(ex, exIndex, setIndex, s);
            const rpeField = numberWheelHtml({ exIndex, setIndex, field: 'rpe', label: 'RPE', min: RPE_SCALE.min, max: RPE_SCALE.max, step: RPE_SCALE.step, value: s.rpe, disabled: s.done });
            return `
        <div class="set-row${s.isWarmup ? ' set-row-warmup' : ''}${s.done ? ' is-done' : ''}">
          <div class="set-row-head">
            <span class="set-idx">${label}</span>
            <span class="set-row-summary" data-set-summary="${exIndex}:${setIndex}">${s.done && !s.isWarmup ? setRowSummaryText(s, ex.holdBased, !!weightField) : ''}</span>
            <label class="done-toggle">
              <input type="checkbox" ${s.done ? 'checked' : ''} data-ex="${exIndex}" data-set="${setIndex}" data-field="done">
              <span class="done-toggle-pill">完了</span>
            </label>
          </div>
          <div class="set-pr-badge" data-pr-badge="${exIndex}:${setIndex}" hidden>🏆 自己ベスト更新！</div>
          ${weightField}
          ${repsField}
          ${rpeField}
        </div>`;
          })
          .join('');
      })()}
    </div>`))
    .join('');
  container.innerHTML = warmupHtml + exercisesHtml + cooldownHtml;
}

// 保持時間系(プランク等)の目標秒数の表示と、その場で書き換える入力欄(「変更」で開く)。
// 目標は種目ごとに保存され次回以降も使われる(storage.jsのloadHoldTargetSec)。保存処理はjs/app.jsの
// wireHoldTargetEdit。holdTargetSecを持たない古いスナップショットは保存済みの目標で補う。
function buildHoldTargetMetaHtml(ex, exIndex) {
  const sec = ex.holdTargetSec != null ? ex.holdTargetSec : loadHoldTargetSec(ex.exerciseId);
  // 「自分で作る」で秒数を決めた種目(fixedTarget)は、目標をそちら(組み合わせ)で管理しているので、
  // ここで種目共通の目標を書き換える「変更」は出さない(同じ目標を決める場所が2つあると食い違うため)。
  if (ex.fixedTarget) {
    return `
      <div class="ex-meta">目標 ${sec}秒　${setRestText(ex.restSec)}</div>`;
  }
  return `
      <div class="ex-meta hold-target-meta" data-hold-target-meta="${exIndex}">
        <span>目標 ${sec}秒</span>
        <button type="button" class="ghost-pill-btn hold-target-edit-btn" data-hold-target-edit="${exIndex}">変更</button>
        <span>${setRestText(ex.restSec)}</span>
      </div>
      <div class="hold-target-form-wrap" data-hold-target-form="${exIndex}" hidden>
        <div class="hold-target-form">
          <span class="hold-target-label">目標</span>
          <input type="number" inputmode="numeric" step="1" min="${HOLD_TARGET_MIN_SEC}" max="${HOLD_TARGET_MAX_SEC}"
            class="bodyweight-manual-input hold-target-input" value="${sec}" aria-label="目標の秒数">
          <span class="hold-target-unit">秒</span>
          <button type="button" class="primary-btn" data-hold-target-save="${exIndex}">保存</button>
          <button type="button" class="ghost-pill-btn hold-target-cancel-btn" data-hold-target-cancel="${exIndex}">キャンセル</button>
        </div>
        <p class="hint-text hold-target-hint">次回からもこの秒数が目標になります。完了していないセットの秒数も変わります。</p>
        <p class="error-text hold-target-error" hidden></p>
      </div>`;
}

// 有酸素の「きつさ」(2026-10-28〜、ユーザー要望)。筋トレのRPE(あと何回できたか)は有酸素に合わないので以前撤廃しており、
// 有酸素向けのBorg CR10(0〜10)を種目ごとに1つ、終わった後に入れる(ユーザー判断)。未入力でもよい。カロリー計算には使わない
const CARDIO_RPE_WORDS = {
  0: '何もしていない', 1: 'とても楽', 2: '楽', 3: 'ふつう', 4: 'ややきつい', 5: 'きつい',
  6: 'きつい', 7: 'とてもきつい', 8: 'とてもきつい', 9: 'とてもきつい', 10: '限界',
};

function isValidCardioRpe(v) {
  return normalizeCardioRpe(v) != null;
}

function cardioRpeText(v) {
  const n = normalizeCardioRpe(v);
  return n != null ? `${n}（${CARDIO_RPE_WORDS[n]}）` : '未入力';
}

function buildCardioRpeFieldHtml(ex, exIndex) {
  const current = normalizeCardioRpe(ex.rpe);
  const chips = [null, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `
          <label class="choice-chip cardio-rpe-chip"><input type="radio" name="cardio-rpe-${exIndex}" value="${n == null ? '' : n}" ${current === n ? 'checked' : ''} data-cardio-ex="${exIndex}" data-cardio-field="rpe">${n == null ? 'なし' : n}</label>`).join('');
  return `
      <div class="cardio-rpe-field">
        <div class="slider-label"><span>きつさ（0〜10）</span><span class="slider-value" data-cardio-rpe-text="${exIndex}">${cardioRpeText(current)}</span></div>
        <div class="choice-chips cardio-rpe-chips" role="radiogroup" aria-label="${escapeHtml(ex.name)}のきつさ" aria-describedby="cardio-rpe-hint-${exIndex}">${chips}
        </div>
        <p class="hint-text cardio-rpe-hint" id="cardio-rpe-hint-${exIndex}">終わった後に、全体を通してどのくらいきつかったか。3=ふつう・5=きつい・7=とてもきつい・10=限界</p>
      </div>`;
}

// 有酸素種目(type:'cardio')専用の記録カード。セット/回数/重量ではなく時間・距離(該当種目のみ)を
// 記録し、体重×MET×時間から推定消費カロリーを表示する。ex.durationは秒単位(1秒刻み)で持つ
// (以前は分単位・15秒刻みだったが、計測タイマーとの丸め誤差が出るため秒単位に統一した)。
function buildCardioExerciseCardHtml(ex, exIndex) {
  const bodyWeightKg = getBodyWeightKg();
  const calories = estimateCardioCalories(ex.met, bodyWeightKg, Number(ex.duration) || 0);
  // 時間スライダーの上限は既定120分。計測で2時間を超えた記録を描き直す時は、値が切り詰められないよう
  // 10分単位で広げる(js/cardio-timer.jsのupdateCardioTimerと同じ基準)。
  const cardioDurationSliderMax = Math.max(7200, Math.ceil((Number(ex.duration) || 0) / 600) * 600);
  const metricInfo = progressMetricInfo(ex);
  const sparklineHtml = buildProgressSparklineHtml(
    exerciseProgressSeries(ex.exerciseId, ex, 8),
    metricInfo.valueFormatter,
    metricInfo.caption,
  );
  return `
    <div class="exercise-card">
      <div class="ex-header">
        <div class="ex-name">${favoriteStarHtml(ex.exerciseId)}${exIndex + 1}. ${ex.name}</div>
        <div class="ex-icons">
          ${ex.description ? `<button type="button" class="icon-btn" data-info-toggle aria-label="やり方のポイント">ⓘ</button>` : ''}
          ${ex.demoMedia ? `<button type="button" class="icon-btn" data-demo="${ex.demoMedia}" aria-label="動きを見る">▶</button>` : ''}
        </div>
      </div>
      <div class="ex-meta">有酸素種目</div>
      ${ex.description ? `<div class="ex-info-panel" hidden><p>${ex.description}</p></div>` : ''}
      ${cardioTargetButtonHtml(ex.targetSec ? Math.round(ex.targetSec / 60) : null, `data-cardio-target-log="${exIndex}"`, ex.name)}
      ${sparklineHtml}
      <div class="slider-field">
        <div class="slider-label"><span>時間</span><button type="button" class="slider-value slider-value-editable" data-direct-input="cardio" data-direct-ex="${exIndex}" aria-label="時間を数字で入力">${formatMinSec(ex.duration)}</button></div>
        <div class="slider-track-row">
          <span class="slider-bound-label slider-bound-min">0分</span>
          <input type="range" min="0" max="${cardioDurationSliderMax}" step="1" value="${ex.duration}" data-cardio-ex="${exIndex}" data-cardio-field="duration">
          <span class="slider-bound-label slider-bound-max">${cardioDurationSliderMax / 60}分</span>
        </div>
        <div class="cardio-timer-actions">
          <button type="button" class="cardio-timer-btn" data-cardio-timer="${exIndex}">${cardioTimerIdleLabel(ex.duration)}</button>
          <button type="button" class="cardio-timer-restart-btn" data-cardio-timer-restart="${exIndex}" ${Number(ex.duration) > 0 ? '' : 'hidden'}>0から測り直す</button>
        </div>
      </div>
      ${ex.hasDistance ? `
      <div class="slider-field">
        <div class="slider-label"><span>距離</span><span class="slider-value">${Number(ex.distance).toFixed(1)}km</span></div>
        <div class="slider-track-row">
          <span class="slider-bound-label slider-bound-min">0km</span>
          <input type="range" min="0" max="20" step="0.1" value="${ex.distance}" data-cardio-ex="${exIndex}" data-cardio-field="distance">
          <span class="slider-bound-label slider-bound-max">20km</span>
        </div>
      </div>` : ''}
      <div class="ex-note" data-cardio-calorie="${exIndex}">推定消費カロリー: 約${Math.round(calories)}kcal</div>
      <div class="ex-note" data-cardio-rest-summary="${exIndex}" ${(ex.restLog && ex.restLog.length) ? '' : 'hidden'}>${formatCardioRestSummary(ex.restLog)}</div>
      ${buildCardioRpeFieldHtml(ex, exIndex)}
      <label class="done-toggle">
        <input type="checkbox" ${ex.done ? 'checked' : ''} data-cardio-ex="${exIndex}" data-cardio-field="done">
        <span class="done-toggle-pill">完了</span>
      </label>
    </div>`;
}

function formatDate(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function renderTrainingStreak(history) {
  const container = document.getElementById('training-streak-summary');
  if (!container) return;
  const streak = calculateTrainingStreak(history); // 渡された記録(と動画の予定の「やった」)から計算
  const today = localDateKey(new Date());
  const yesterday = previousDateKey(today);
  const streakIsCurrent = streak && (streak.last === today || streak.last === yesterday);
  if (!streakIsCurrent) {
    container.hidden = true;
    container.textContent = '';
    return;
  }
  container.hidden = false;
  container.textContent = `🔥 ${streak.count}日連続`;
}

let recordViewYear = new Date().getFullYear();
let recordViewMonth = new Date().getMonth();
let recordSelectedDateStr = localDateKey(new Date());
let recordViewMode = 'calendar';
let activeRecordTab = 'record';
// 「セットの詳細を見る」を展開中のセッションid集合。日付ごとに複数セッションが
// 同時に並ぶことがある(リスト表示・複数セッション同日)ため、単一のグローバルboolean
// ではなくセッションid単位で管理する(1件だけ展開しても他のカードに影響しない)。
const expandedSessionDetailIds = new Set();

function toggleSessionDetail(sessionId) {
  if (expandedSessionDetailIds.has(sessionId)) expandedSessionDetailIds.delete(sessionId);
  else expandedSessionDetailIds.add(sessionId);
  if (recordViewMode === 'list') {
    renderListView();
  } else {
    renderRecordDayDetail();
  }
}

// 1セット分の重量/回数/RPE表記。cardio/holdBased/自重換算の既存ロジックはそのまま踏襲する。
function buildExerciseDetailHtml(ex) {
  if (ex.type === 'cardio') {
    const restSummary = formatCardioRestSummary(ex.restLog);
    // 完了を押し忘れても時間があれば実施した扱い(isCardioRecorded)。2026-10-03以前に
    // 完了を押さずに保存された記録も、時間が残っていればここで表示されるようになる。
    return isCardioRecorded(ex)
      ? `${formatMinSec(ex.duration || 0)}${ex.distance ? `・${Number(ex.distance).toFixed(1)}km` : ''}${restSummary ? `・${restSummary}` : ''}${isValidCardioRpe(ex.rpe) ? `・きつさ${cardioRpeText(ex.rpe)}` : ''}`
      : '未記録';
  }
  const exerciseMeta = findExerciseById(ex.exerciseId);
  // 測り方は記録自体が持つ(同じ種目でも回数/時間を切り替えられるため。古い記録は種目データで補う)
  const holdBased = recordedExerciseIsTimed(ex);
  const isBodyweightLoad = exerciseMeta && !holdBased && isBodyweightLoadExercise({ ...exerciseMeta, holdBased });
  return ex.sets
    .filter((s) => s.done && !s.isWarmup)
    .map((s) => {
      const rpeSuffix = s.rpe ? `<span class="detail-annotation">(RPE${s.rpe})</span>` : '';
      const restNote = holdBased ? holdRestNote(s) : '';
      return holdBased
        ? `${s.reps || 0}秒${restNote ? `<span class="detail-annotation">(${restNote})</span>` : ''}${rpeSuffix}`
        : `${s.weight || 0}kg${isBodyweightLoad ? '<span class="detail-annotation">(体重換算)</span>' : ''}×${s.reps || 0}${rpeSuffix}`;
    })
    .join(', ') || '未記録';
}

// 1セッション分の表示は履歴一覧・カレンダーの日詳細・リスト表示で共通に使う。
// デフォルトは種目名だけの軽い一覧（以前の「1行に重量・回数まで詰め込んだ文」は
// 読みにくいという指摘があったため）。種目名の行はそのままタップするとグラフタブの
// その種目の推移へ直接飛べる（`goToExerciseGraph`）。セットの重量・回数はカード上部の
// 「セットの詳細を見る」で切り替える。
function buildSessionCardHtml(session, { showDate = true } = {}) {
  const dateHeader = `
      <div class="h-header">
        ${showDate ? `<div class="h-date">${formatDate(session.date)}</div>` : '<span></span>'}
        <button type="button" class="h-delete-btn" data-history-delete="${escapeHtml(session.id)}" aria-label="この記録を削除">×</button>
      </div>`;
  const expanded = expandedSessionDetailIds.has(session.id);
  const exListHtml = session.exercises
    .map((ex) => `
        <li>
          <button type="button" class="ex-name-row-btn" data-graph-exercise="${escapeHtml(ex.exerciseId)}">
            <span>${escapeHtml(ex.name)}${expanded ? `<span class="ex-set-detail">${buildExerciseDetailHtml(ex)}</span>` : ''}</span>
            <span class="ex-row-link-label">推移を見る ›</span>
          </button>
        </li>`)
    .join('');
  return `
    <div class="history-item">
      ${dateHeader}
      <div class="h-meta">${session.goal ? goalLabel(session.goal) : '自分で選んだ種目'}　種目数 ${session.exercises.length}${session.durationSec ? `　時間 ${formatDuration(session.durationSec)}` : ''}</div>
      <button type="button" class="ghost-pill-btn detail-toggle-btn" data-toggle-detail="${escapeHtml(session.id)}">
        ${expanded ? '種目名だけの表示に戻す' : 'セットの詳細を見る（重量・回数）'}
      </button>
      <ul class="ex-name-list">${exListHtml}</ul>
    </div>`;
}

// 記録タブの種目名をタップした時、グラフタブのその種目の推移へ直接切り替える。
// setActiveRecordTab('graph')がグラフタブを開いてrenderProgressScreen()経由でセレクトの
// 選択肢を作り直すので、その後に目的の種目を選び直す(デフォルト選択を上書きする)。
// その種目がまだ1件も完了セットを持たない(exercisesWithHistoryOptionsに出てこない)場合は
// セレクトにoption自体が無いため、無理に選ばずグラフタブへの遷移だけ行う。
function goToExerciseGraph(exerciseId) {
  setActiveRecordTab('graph');
  const select = document.getElementById('progress-exercise-select');
  if (!select) return;
  const hasOption = Array.from(select.options).some((opt) => opt.value === exerciseId);
  if (hasOption) {
    select.value = exerciseId;
    renderExerciseProgressChart(exerciseId);
  }
}

function groupHistoryByDate(history) {
  const grouped = new Map();
  history.forEach((session) => {
    const dateStr = localDateKey(session.date);
    if (!dateStr) return;
    if (!grouped.has(dateStr)) grouped.set(dateStr, []);
    grouped.get(dateStr).push(session);
  });
  grouped.forEach((sessions) => {
    sessions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  });
  return grouped;
}

function recordDateFromKey(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function recordDateLabel(date) {
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function recordWeekdayLabel(date) {
  return ['月', '火', '水', '木', '金', '土', '日'][(date.getDay() + 6) % 7];
}

function buildRecordStampImg() {
  return '<img class="cal-day-stamp" src="assets/stamp-record.svg" alt="" aria-hidden="true">';
}

// スタンプを押す日(トレーニングの記録がある日＋動画の予定を「やった」日)
function stampedDateKeys(historyMap, videoDays = videoCheckDays()) {
  return new Set([...historyMap.keys(), ...videoDays.keys()]);
}

function findNearestRecordDate(dateStr, direction, historyMap) {
  const dates = Array.from(stampedDateKeys(historyMap)).sort();
  if (direction < 0) {
    const candidates = dates.filter((date) => date < dateStr);
    return candidates.length ? candidates[candidates.length - 1] : null;
  }
  const candidates = dates.filter((date) => date > dateStr);
  return candidates.length ? candidates[0] : null;
}

function buildRecordJumpLinks(dateStr, historyMap) {
  const previous = findNearestRecordDate(dateStr, -1, historyMap);
  const next = findNearestRecordDate(dateStr, 1, historyMap);
  return `<div class="jump-links">
    ${previous ? `<button type="button" class="ghost-pill-btn" data-record-jump="${previous}">◀ 前回の記録へ（${recordDateLabel(recordDateFromKey(previous))}）</button>` : '<span></span>'}
    ${next ? `<button type="button" class="ghost-pill-btn" data-record-jump="${next}">次の記録へ（${recordDateLabel(recordDateFromKey(next))}）▶</button>` : ''}
  </div>`;
}

// quickLog: ちょこっと記録(一覧表示で日ごとに読み直さないよう、呼び出し元で1回読んだものを渡せる)
// videoDays: 動画の予定の「やった」(videoCheckDays。quickLogと同じく呼び出し元で1回読んだものを渡せる)
function buildRecordDayDetailHtml(dateStr, historyMap, { showNav = true, quickLog = null, videoDays = null } = {}) {
  const date = recordDateFromKey(dateStr);
  const sessions = historyMap.get(dateStr) || [];
  const quickHtml = buildDayQuickLogHtml(dateStr, quickLog);
  const vDays = videoDays || videoCheckDays();
  const videoHtml = buildDayVideoChecksHtml(dateStr, vDays);
  let bodyHtml;
  if (sessions.length) {
    bodyHtml = sessions.map((session) => buildSessionCardHtml(session, { showDate: false })).join('');
  } else if (quickHtml || videoHtml) {
    // ちょこっと記録・動画の予定だけの日は「記録がありません」を出さない
    bodyHtml = '';
  } else if (stampedDateKeys(historyMap, vDays).size === 0) {
    bodyHtml = `<div class="record-empty-state">
      <p class="empty-text">まだ記録がありません。<br>5分でも運動を始めてみませんか？</p>
      <button type="button" class="primary-btn" id="empty-state-start-btn">＋ メニューを作る</button>
    </div>`;
  } else {
    bodyHtml = `<p class="empty-text">この日はトレーニングの記録がありません</p>${buildRecordJumpLinks(dateStr, historyMap)}`;
  }
  bodyHtml = buildDayWeightRowHtml(dateStr, { showEmpty: showNav }) + buildDayWaistRowHtml(dateStr, { showEmpty: showNav }) + videoHtml + quickHtml + bodyHtml;
  return `<div class="day-detail-header">
      ${showNav ? '<button type="button" class="day-nav-btn" data-record-day-prev aria-label="前の日">◀</button>' : '<span></span>'}
      <div><span class="day-detail-date">${recordDateLabel(date)}</span><span class="day-detail-weekday">${recordWeekdayLabel(date)}曜日</span></div>
      ${showNav ? '<button type="button" class="day-nav-btn" data-record-day-next aria-label="次の日">▶</button>' : '<span></span>'}
    </div>
    <div class="day-detail-body">${bodyHtml}</div>`;
}

function renderCalendar(historyMap = groupHistoryByDate(loadHistory())) {
  const label = document.getElementById('cal-month-label');
  const grid = document.getElementById('cal-grid');
  if (!label || !grid) return;
  label.textContent = `${recordViewYear}年${recordViewMonth + 1}月`;
  grid.innerHTML = '';
  const firstOfMonth = new Date(recordViewYear, recordViewMonth, 1);
  const leadingBlanks = (firstOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(recordViewYear, recordViewMonth + 1, 0).getDate();
  for (let i = 0; i < leadingBlanks; i += 1) {
    const blank = document.createElement('div');
    blank.className = 'cal-day other-month';
    grid.appendChild(blank);
  }
  const todayStr = localDateKey(new Date());
  // ちょこっと記録だけの日は、スタンプではなく小さな点で示す
  const quickDays = new Set(loadQuickLog().map((e) => localDateKey(e.at)));
  // 動画の予定を「やった」日もトレーニングと同じスタンプ(2026-10-19〜、ユーザー判断)
  const stampedDays = stampedDateKeys(historyMap);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(recordViewYear, recordViewMonth, day);
    const dateStr = localDateKey(date);
    const hasRecord = stampedDays.has(dateStr);
    const quickOnly = !hasRecord && quickDays.has(dateStr);
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = `cal-day ${hasRecord ? 'has-record' : 'no-record'}${dateStr === todayStr ? ' is-today' : ''}${dateStr === recordSelectedDateStr ? ' selected' : ''}`;
    cell.setAttribute('aria-label', `${recordDateLabel(date)}${hasRecord ? '・記録あり' : ''}`);
    // 記録が無い日も.cal-day-numで囲む(今日バッジのCSSがこのクラスに掛かっているため。
    // css/style.cssの.cal-day.is-today .cal-day-num参照)。位置指定(絶対配置での左上表示)は
    // .has-recordの時だけ効くので、記録が無い日は今まで通りマス中央に表示されたままになる。
    // 体重はマスには出さず、日の詳細の体重行だけで見せる(2026-10-02、マス内の数値表示は
    // 「日付のすぐ下に書くのはやめて」というユーザー指摘で撤回)。
    cell.innerHTML = hasRecord
      ? `${buildRecordStampImg()}<span class="cal-day-num">${day}</span>`
      : `<span class="cal-day-num">${day}</span>${quickOnly ? '<span class="cal-day-quick-dot" aria-hidden="true"></span>' : ''}`;
    cell.addEventListener('click', () => selectRecordDate(dateStr));
    grid.appendChild(cell);
  }
}

// アプリのヘッダー(.app-header、sticky top:0で常に画面上部に固定される)の実際の高さを測って、
// 日詳細ヘッダーのsticky top位置(--sticky-header-offset)に反映する。ヘッダーの高さは環境
// (safe-area-inset-top等)で変わるためJS側で動的に算出する。
function updateStickyHeaderOffset() {
  const appHeader = document.querySelector('.app-header');
  const height = appHeader ? appHeader.getBoundingClientRect().height : 0;
  document.documentElement.style.setProperty('--sticky-header-offset', `${height}px`);
}

function renderRecordDayDetail(historyMap = groupHistoryByDate(loadHistory())) {
  const container = document.getElementById('day-detail-inline-container');
  if (!container || !recordSelectedDateStr) return;
  container.innerHTML = `<div class="day-detail-inline">${buildRecordDayDetailHtml(recordSelectedDateStr, historyMap)}</div>`;
  updateStickyHeaderOffset();
  updateResetDayButton(historyMap);
}

// 「その他の設定」の「◯月◯日のデータを削除する」を、カレンダーで選択中の日に合わせて書き換える。
// 選択中の日にトレーニング記録が無い時と、選択日の概念が無いリスト表示の時は出さない。
function updateResetDayButton(historyMap = groupHistoryByDate(loadHistory())) {
  const button = document.getElementById('reset-day-btn');
  if (!button) return;
  const show = recordViewMode === 'calendar' && !!recordSelectedDateStr && historyMap.has(recordSelectedDateStr);
  button.hidden = !show;
  if (show) button.textContent = `${recordDateLabel(recordDateFromKey(recordSelectedDateStr))}のデータを削除する`;
}

function selectRecordDate(dateStr) {
  recordSelectedDateStr = dateStr;
  showFullDetail = false;
  editingBodyWeightDateStr = null;
  const date = recordDateFromKey(dateStr);
  recordViewYear = date.getFullYear();
  recordViewMonth = date.getMonth();
  const historyMap = groupHistoryByDate(loadHistory());
  renderCalendar(historyMap);
  renderRecordDayDetail(historyMap);
}

function moveSelectedRecordDay(deltaDays) {
  const date = recordDateFromKey(recordSelectedDateStr || localDateKey(new Date()));
  date.setDate(date.getDate() + deltaDays);
  selectRecordDate(localDateKey(date));
}

function renderListView(historyMap = groupHistoryByDate(loadHistory())) {
  const container = document.getElementById('list-view-container');
  if (!container) return;
  // ちょこっと記録だけの日も一覧に出す
  const quickLog = loadQuickLog();
  const videoDays = videoCheckDays();
  const dates = Array.from(new Set([...stampedDateKeys(historyMap, videoDays), ...quickLog.map((e) => localDateKey(e.at))])).sort().reverse();
  if (dates.length === 0) {
    container.innerHTML = `<div class="record-empty-state">
      <p class="empty-text">まだ記録がありません。<br>5分でも運動を始めてみませんか？</p>
      <button type="button" class="primary-btn" id="empty-state-start-btn">＋ メニューを作る</button>
    </div>`;
    return;
  }
  container.innerHTML = dates.map((dateStr) => `<div class="day-detail-inline">${buildRecordDayDetailHtml(dateStr, historyMap, { showNav: false, quickLog, videoDays })}</div>`).join('');
}

function setRecordViewMode(mode) {
  recordViewMode = mode;
  const calendarButton = document.getElementById('view-mode-calendar-btn');
  const listButton = document.getElementById('view-mode-list-btn');
  calendarButton.classList.toggle('active', mode === 'calendar');
  listButton.classList.toggle('active', mode === 'list');
  calendarButton.setAttribute('aria-pressed', String(mode === 'calendar'));
  listButton.setAttribute('aria-pressed', String(mode === 'list'));
  document.getElementById('calendar-view-container').hidden = mode !== 'calendar';
  document.getElementById('list-view-container').hidden = mode !== 'list';
  const historyMap = groupHistoryByDate(loadHistory());
  if (mode === 'calendar') {
    renderCalendar(historyMap);
    renderRecordDayDetail(historyMap);
  } else {
    const dayDetailContainer = document.getElementById('day-detail-inline-container');
    if (dayDetailContainer) dayDetailContainer.innerHTML = '';
    renderListView(historyMap);
    updateResetDayButton(historyMap);
  }
}

function setActiveRecordTab(tab) {
  activeRecordTab = tab;
  const recordButton = document.getElementById('tab-record-btn');
  const graphButton = document.getElementById('tab-graph-btn');
  recordButton.classList.toggle('active', tab === 'record');
  graphButton.classList.toggle('active', tab === 'graph');
  recordButton.setAttribute('aria-selected', String(tab === 'record'));
  graphButton.setAttribute('aria-selected', String(tab === 'graph'));
  document.getElementById('record-tab-content').hidden = tab !== 'record';
  document.getElementById('graph-tab-content').hidden = tab !== 'graph';
  if (tab === 'graph') renderProgressScreen();
}

function renderRecordScreen({ selectToday = false } = {}) {
  editingBodyWeightDateStr = null;
  const history = loadHistory();
  renderTrainingStreak(history);
  const historyMap = groupHistoryByDate(history);
  if (selectToday) {
    recordSelectedDateStr = localDateKey(new Date());
    activeRecordTab = 'record';
    recordViewMode = 'calendar';
  }
  if (!recordSelectedDateStr) recordSelectedDateStr = localDateKey(new Date());
  const selectedDate = recordDateFromKey(recordSelectedDateStr);
  recordViewYear = selectedDate.getFullYear();
  recordViewMonth = selectedDate.getMonth();
  // 体重だけ記録している場合は、カレンダー(体重の数値・日の詳細の体重行)で確認できるようリストに切り替えない。
  if (history.length === 0 && bodyWeightEntriesSorted().length === 0) recordViewMode = 'list';
  setActiveRecordTab(activeRecordTab);
  setRecordViewMode(recordViewMode);
  if (recordViewMode === 'calendar') {
    renderCalendar(historyMap);
    renderRecordDayDetail(historyMap);
  } else {
    renderListView(historyMap);
  }
  if (typeof renderSyncStatus === 'function') renderSyncStatus();
}

// ===== グラフ画面（記録一覧とは別画面。全体の総挙上量推移＋種目ごとの推移） =====

function exercisesWithHistoryOptions() {
  const history = loadHistory();
  const seen = new Map(); // exerciseId -> name
  history.forEach((session) => {
    session.exercises.forEach((ex) => {
      if (seen.has(ex.exerciseId)) return;
      const hasRecord = ex.type === 'cardio'
        ? isCardioRecorded(ex) && Number(ex.duration) > 0
        : ex.sets.some((s) => s.done && !s.isWarmup);
      if (hasRecord) seen.set(ex.exerciseId, ex.name);
    });
  });
  return Array.from(seen, ([id, name]) => ({ id, name }));
}

// 種目をまたいだ重量×回数の単純合算(総挙上量)には生理学的な意味がほぼ無く、「その日やったか」
// 自体はカレンダー(記録タブ)側で既に分かるため、種目ごとの推移のみを表示する
// (2026-08-14、記録一覧×カレンダー統合の設計検討時に決定・後日反映)。
function renderProgressScreen() {
  renderWeeklySummary();
  renderBodyWeightProgressChart();
  renderWaistProgressChart();
  const select = document.getElementById('progress-exercise-select');
  const options = exercisesWithHistoryOptions();
  if (options.length === 0) {
    select.innerHTML = '<option value="">まだ記録済みの種目がありません</option>';
    select.disabled = true;
    document.getElementById('exercise-progress-content').innerHTML = '';
    return;
  }
  select.disabled = false;
  const prevValue = select.value;
  select.innerHTML = options.map((ex) => `<option value="${ex.id}">${ex.name}</option>`).join('');
  select.value = options.some((ex) => ex.id === prevValue) ? prevValue : options[0].id;
  renderExerciseProgressChart(select.value);
}

function renderExerciseProgressChart(exerciseId) {
  const container = document.getElementById('exercise-progress-content');
  if (!exerciseId) {
    container.innerHTML = '';
    return;
  }
  const exercise = EXERCISES.find((ex) => ex.id === exerciseId);
  if (!exercise) {
    container.innerHTML = '';
    return;
  }
  const metricInfo = progressMetricInfo(exercise);
  const series = exerciseProgressSeries(exerciseId, exercise, 12);
  const chartHtml = buildProgressTrendChartHtml(series, {
    title: metricInfo.title,
    valueFormatter: metricInfo.valueFormatter,
    detailFormatter: metricInfo.detailFormatter,
  });
  container.innerHTML = chartHtml
    || '<p class="empty-text">この種目の記録が2回分たまるとグラフが表示されます。</p>';
}

// ===== 体重記録（2026-10-02〜） =====
// 1日1件の体重記録(js/storage.jsのloadBodyWeightLog)を、ホーム画面で入力し、記録タブの
// カレンダー(マスの小さな数値＋日の詳細)とグラフタブ(体重の推移)で確認できるようにする。
// 入力は他フィールドの「操作して選ぶ」方針の例外として数字の直接入力にしている(体重計の値を
// 0.1kg単位でそのまま写すだけの操作で、数字ホイールで探すより速く正確なため)。

let homeBodyWeightEditing = false; // ホームで「変更」を押して入力し直している最中か
let editingBodyWeightDateStr = null; // 記録タブの日の詳細で体重を入力中の日付
let bodyWeightGraphRangeDays = 30; // グラフタブの体重の表示期間(日数、0はすべて)

function formatKg(kg) {
  return `${Number(kg).toFixed(1)}kg`;
}

function previousBodyWeightEntry(dateKey) {
  const earlier = bodyWeightEntriesSorted().filter((e) => e.dateKey < dateKey);
  return earlier.length ? earlier[earlier.length - 1] : null;
}

function signedKgText(diff) {
  const rounded = Math.sign(diff) * Math.round(Math.abs(diff) * 10) / 10; // 負の0.05も0.1に丸める(−0.75が−0.7にならないように)
  if (rounded === 0) return '±0.0kg';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(1)}kg`;
}

// 直前の記録との差。前日の記録があれば「前日比」、間が空いていれば何日の記録との比較かを明示する。
function bodyWeightDiffText(dateKey, kg) {
  const prev = previousBodyWeightEntry(dateKey);
  if (!prev) return '';
  const label = prev.dateKey === previousDateKey(dateKey)
    ? '前日比'
    : `${recordDateLabel(recordDateFromKey(prev.dateKey))}比`;
  return `${label} ${signedKgText(kg - prev.kg)}`;
}

function bodyWeightFormHtml(dateKey, currentKg, { showCancel = false } = {}) {
  const entries = bodyWeightEntriesSorted();
  const placeholder = entries.length ? `前回 ${entries[entries.length - 1].kg.toFixed(1)}` : '例: 60.0';
  return `
    <div class="bodyweight-log-form-wrap" data-bodyweight-log-date="${dateKey}">
      <div class="bodyweight-log-form">
        <input type="number" inputmode="decimal" step="0.1" min="${BODYWEIGHT_MIN}" max="${BODYWEIGHT_MAX}"
          class="bodyweight-manual-input bodyweight-log-input" value="${currentKg != null ? Number(currentKg).toFixed(1) : ''}"
          placeholder="${placeholder}" aria-label="体重（kg）">
        <span class="bodyweight-log-unit">kg</span>
        <button type="button" class="primary-btn bodyweight-log-save" data-bodyweight-log-save>記録する</button>
      </div>
      <p class="error-text bodyweight-log-error" hidden></p>
      ${showCancel || currentKg != null ? `
      <div class="bodyweight-log-actions">
        ${showCancel ? '<button type="button" class="ghost-pill-btn bodyweight-log-small-btn" data-bodyweight-log-cancel>キャンセル</button>' : '<span></span>'}
        ${currentKg != null ? '<button type="button" class="danger-link-btn bodyweight-log-delete" data-bodyweight-log-delete>この日の体重を削除</button>' : ''}
      </div>` : ''}
    </div>`;
}

function renderHomeBodyWeight() {
  const container = document.getElementById('home-bodyweight-section');
  if (!container) return;
  const today = localDateKey(new Date());
  const kg = loadBodyWeightLog()[today];
  if (kg != null && !homeBodyWeightEditing) {
    const diffText = bodyWeightDiffText(today, Number(kg));
    container.innerHTML = `
      <div class="home-weight-panel">
        <div class="home-weight-main row-tap-area" data-bodyweight-home-edit>
          <div class="home-weight-label">今日の体重</div>
          <div class="home-weight-value">${Number(kg).toFixed(1)}<span class="home-weight-unit">kg</span></div>
          ${diffText ? `<div class="home-weight-diff">${diffText}</div>` : ''}
        </div>
        <button type="button" class="ghost-pill-btn home-weight-edit-btn" data-bodyweight-home-edit>変更</button>
      </div>`;
    return;
  }
  container.innerHTML = `
    <div class="home-weight-panel home-weight-panel-input">
      <div class="home-weight-label">今日の体重を記録</div>
      ${bodyWeightFormHtml(today, kg, { showCancel: homeBodyWeightEditing })}
      ${kg == null ? '<p class="hint-text home-weight-hint">記録した体重は「記録」タブのカレンダーとグラフで振り返れます。</p>' : ''}
    </div>`;
}

// 記録タブの日の詳細に出す体重の行。未来の日は記録できないので出さない。
// リスト表示(showEmpty=false)では、記録のある日だけ表示して「未記録」の行を並べない。
function buildDayWeightRowHtml(dateStr, { showEmpty = true } = {}) {
  if (dateStr > localDateKey(new Date())) return '';
  const kg = loadBodyWeightLog()[dateStr];
  if (editingBodyWeightDateStr === dateStr) {
    return `<div class="day-weight-row day-weight-row-editing">
      <div class="day-weight-label">体重</div>
      ${bodyWeightFormHtml(dateStr, kg, { showCancel: true })}
    </div>`;
  }
  if (kg == null && !showEmpty) return '';
  const diffText = kg != null ? bodyWeightDiffText(dateStr, Number(kg)) : '';
  return `<div class="day-weight-row">
    <span class="day-row-tap row-tap-area" data-bodyweight-detail-edit="${dateStr}">
      <span class="day-weight-label">体重</span>
      <span class="day-weight-value${kg == null ? ' is-empty' : ''}">${kg != null ? formatKg(kg) : '未記録'}</span>
      ${diffText ? `<span class="day-weight-diff">${diffText}</span>` : ''}
    </span>
    <button type="button" class="ghost-pill-btn bodyweight-log-small-btn day-weight-edit-btn" data-bodyweight-detail-edit="${dateStr}">${kg != null ? '変更' : '記録する'}</button>
  </div>`;
}

// 体重の追加・変更・削除の後、表示中の記録タブ(カレンダー/リスト/グラフ)を描き直す。
// 日の詳細で体重と腹囲の入力欄を両方開いている時、片方の操作で描き直すと、もう片方の入力途中の値が
// 保存済みの値で作り直されて消えてしまう(2026-10-06 Codexレビュー指摘)。描き直す前に開いている入力欄の値を
// 覚えておき、描き直した後も同じ入力欄が開いていれば戻す。
function captureMeasureDrafts() {
  const drafts = [];
  document.querySelectorAll('.day-weight-row-editing input').forEach((input) => {
    const wrap = input.closest('[data-bodyweight-log-date], [data-waist-log-date]');
    if (wrap) drafts.push({ cls: input.classList.contains('waist-log-input') ? 'waist-log-input' : 'bodyweight-log-input', wrapKey: wrap.dataset.bodyweightLogDate || wrap.dataset.waistLogDate, value: input.value });
  });
  return drafts;
}

function restoreMeasureDrafts(drafts) {
  drafts.forEach(({ cls, wrapKey, value }) => {
    const sel = cls === 'waist-log-input' ? `[data-waist-log-date="${wrapKey}"] .${cls}` : `[data-bodyweight-log-date="${wrapKey}"] .${cls}`;
    const input = document.querySelector(`.day-weight-row-editing ${sel}`);
    if (input) input.value = value;
  });
}

function refreshRecordViewsAfterBodyWeightChange() {
  const historyMap = groupHistoryByDate(loadHistory());
  const drafts = captureMeasureDrafts();
  if (recordViewMode === 'list') {
    renderListView(historyMap);
  } else {
    renderCalendar(historyMap);
    renderRecordDayDetail(historyMap);
  }
  restoreMeasureDrafts(drafts);
  if (activeRecordTab === 'graph') {
    renderBodyWeightProgressChart();
    renderWaistProgressChart();
  }
}

// ===== 週のまとめ（2026-10-07〜、数え方はCodexと相談して決定） =====
// 既存の記録から計算するだけ(入力は増やさない)。週は月曜始まり(週間プランと揃える)。
// - 筋トレ: 筋トレ系の種目(有酸素以外)を記録した「日数」。同じ日に2回記録しても1日
// - 本セット: 完了した本セット。ウォームアップと未完了は数えない。サーキットも各セットを数える(3周×3種目=9セット)
// - 部位ごと: 種目データのprimary(主に使う)とsecondary(補助で使う)を分けて数え、補助を0.5セット等に換算しない。
//   1つの種目が複数の部位を主に使う場合はそれぞれに数えるので、部位の合計は本セット数と一致しない
// - 有酸素: 記録した時間の合計(ウォーキングを先頭に、種目ごと)
// 今週は「途中」と表示し、先週と比べて足りない等の判定はしない。数字は種目の分類による目安で、筋肉への刺激の精密な量ではない。
let weeklySummaryOffset = 0; // 0=今週、-1=先週…

function mondayKeyOf(dateKey) {
  const offset = (recordDateFromKey(dateKey).getDay() + 6) % 7; // 月曜=0
  return shiftDateKey(dateKey, -offset);
}

function computeWeeklySummary(history, mondayKey, videoDays = new Map()) {
  const sundayKey = shiftDateKey(mondayKey, 6);
  const trainingDays = new Set();
  const muscles = {}; // { muscle: { primary, secondary } }
  const cardio = new Map(); // exerciseId → { name, sec }
  let workSets = 0;
  history.forEach((session) => {
    const dateKey = localDateKey(session.date);
    if (!dateKey || dateKey < mondayKey || dateKey > sundayKey) return;
    (session.exercises || []).forEach((ex) => {
      if (ex.type === 'cardio') {
        if (!isCardioRecorded(ex)) return;
        const cur = cardio.get(ex.exerciseId) || { name: ex.name, sec: 0 };
        cur.sec += Number(ex.duration) || 0;
        cardio.set(ex.exerciseId, cur);
        return;
      }
      // 2026-10-03より前の記録には未完了のセットも残っているので、完了したものだけ数える
      const sets = (ex.sets || []).filter((s) => s.done && !s.isWarmup).length;
      if (sets === 0) return;
      trainingDays.add(dateKey);
      workSets += sets;
      const data = EXERCISES.find((e) => e.id === ex.exerciseId);
      if (!data) return;
      (data.primary || []).forEach((m) => {
        muscles[m] = muscles[m] || { primary: 0, secondary: 0 };
        muscles[m].primary += sets;
      });
      (data.secondary || []).forEach((m) => {
        muscles[m] = muscles[m] || { primary: 0, secondary: 0 };
        muscles[m].secondary += sets;
      });
    });
  });
  const cardioList = [...cardio.entries()]
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => (a.id === 'walking' ? -1 : b.id === 'walking' ? 1 : b.sec - a.sec));
  // 動画の予定(2026-10-19〜): 予定ごとに「やった」日数
  const videos = new Map(); // routineId → { title, days }
  videoDays.forEach((list, dateKey) => {
    if (dateKey < mondayKey || dateKey > sundayKey) return;
    list.forEach((v) => {
      const cur = videos.get(v.routineId) || { title: v.title, days: 0 };
      cur.days += 1;
      videos.set(v.routineId, cur);
    });
  });
  return { mondayKey, sundayKey, trainingDays: trainingDays.size, workSets, muscles, cardioList, videoList: [...videos.values()] };
}

// 週の期間の表示。今年以外・年をまたぐ週は年も出す(前の週へいくらでも戻れるため。Codexレビュー指摘)
function weekRangeText(mondayKey, sundayKey) {
  const thisYear = new Date().getFullYear();
  const [y1] = mondayKey.split('-').map(Number);
  const [y2] = sundayKey.split('-').map(Number);
  const showYear = y1 !== thisYear || y2 !== thisYear;
  const fmt = (key, y) => `${showYear ? `${y}/` : ''}${shortDateFromKey(key)}`;
  return `${fmt(mondayKey, y1)}(月)〜${fmt(sundayKey, y2)}(日)`;
}

function formatHourMin(totalSec) {
  const min = Math.round(Number(totalSec) / 60);
  if (min < 60) return `${min}分`;
  return `${Math.floor(min / 60)}時間${min % 60 ? `${min % 60}分` : ''}`;
}

function renderWeeklySummary() {
  const container = document.getElementById('weekly-summary-content');
  if (!container) return;
  const thisMonday = mondayKeyOf(localDateKey(new Date()));
  const mondayKey = shiftDateKey(thisMonday, weeklySummaryOffset * 7);
  const s = computeWeeklySummary(loadHistory(), mondayKey, videoCheckDays());
  const label = weeklySummaryOffset === 0 ? '今週（途中）' : weeklySummaryOffset === -1 ? '先週' : '';
  const walking = s.cardioList.find((c) => c.id === 'walking');
  const otherCardio = s.cardioList.filter((c) => c.id !== 'walking');
  const muscleRows = Object.keys(MUSCLE_GROUPS)
    .filter((m) => s.muscles[m])
    .sort((a, b) => s.muscles[b].primary - s.muscles[a].primary || s.muscles[b].secondary - s.muscles[a].secondary)
    .map((m) => `<tr><th scope="row">${MUSCLE_GROUPS[m]}</th><td>${s.muscles[m].primary || '−'}</td><td>${s.muscles[m].secondary || '−'}</td></tr>`)
    .join('');
  container.innerHTML = `
    <div class="weekly-summary-nav">
      <button type="button" class="day-nav-btn" data-weekly-summary-nav="-1" aria-label="前の週">◀</button>
      <div class="weekly-summary-range">${weekRangeText(s.mondayKey, s.sundayKey)}${label ? `<span class="weekly-summary-label">${label}</span>` : ''}</div>
      <button type="button" class="day-nav-btn" data-weekly-summary-nav="1" aria-label="次の週"${weeklySummaryOffset >= 0 ? ' disabled' : ''}>▶</button>
    </div>
    <div class="bodyweight-summary">
      <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">筋トレ</span><span class="bodyweight-summary-value">${s.trainingDays}日</span></div>
      <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">本セット</span><span class="bodyweight-summary-value">${s.workSets}セット</span></div>
      <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">ウォーキング</span><span class="bodyweight-summary-value">${walking ? formatHourMin(walking.sec) : '−'}</span></div>
    </div>
    ${s.videoList.length ? `<p class="hint-text weekly-summary-other">動画の予定: ${s.videoList.map((v) => `${escapeHtml(v.title)} ${v.days}日`).join('、')}</p>` : ''}
    ${otherCardio.length ? `<p class="hint-text weekly-summary-other">その他の有酸素: ${otherCardio.map((c) => `${escapeHtml(c.name || '')} ${formatHourMin(c.sec)}`).join('、')}</p>` : ''}
    ${muscleRows ? `
    <table class="weekly-muscle-table">
      <thead><tr><th scope="col">部位</th><th scope="col">主に使った</th><th scope="col">補助で使った</th></tr></thead>
      <tbody>${muscleRows}</tbody>
    </table>
    <p class="hint-text weekly-summary-note">本セットの数（ウォームアップは数えない）。「主に使った」はその部位を主に鍛える種目、「補助で使った」は補助として使う種目のセット数です。1つの種目が複数の部位を使うので、部位ごとの数を足しても本セット数とは一致しません。種目の分類による目安です。</p>`
    : s.workSets > 0
      // 種目データに無い種目だけを記録した週など(部位が分からない)。上の「本セット」と食い違う「記録なし」は出さない
      ? '<p class="hint-text weekly-summary-note">この週の種目は部位の情報が無いため、部位ごとの数は出せません。</p>'
      : '<p class="empty-text">この週の筋トレの記録はありません。</p>'}`;
}

// ===== 腹囲の記録（2026-10-06〜） =====
// 週1回程度の記録を想定。入力は体重と同じく数字の直接入力(0.1cm)。ホームに入口を常設し、
// 未記録または前回から7日以上たった時だけ控えめに強調する(通知や警告色は使わない)。
// 過去の日の入力・変更・削除は記録タブの日の詳細から。グラフタブに推移(1点から表示、2点目から線)。
// 小さな変化に良し悪しの判定は付けない(入力の桁と測定の精度は別物のため)。
const WAIST_DUE_DAYS = 7;
const WAIST_MEASURE_NOTE = '測る位置（おへその高さ）・時間（朝、トイレの後など）・姿勢（立って、息を吐いたとき）を毎回そろえると、変化を比べやすくなります。';
let homeWaistEditing = false;
let editingWaistDateStr = null;

function formatCm(cm) {
  return `${Number(cm).toFixed(1)}cm`;
}

function signedCmText(diff) {
  const rounded = Math.sign(diff) * Math.round(Math.abs(diff) * 10) / 10; // 負の0.05も0.1に丸める(−0.75が−0.7にならないように)
  if (rounded === 0) return '±0.0cm';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(1)}cm`;
}

function daysBetweenKeys(fromKey, toKey) {
  return Math.round((recordDateFromKey(toKey) - recordDateFromKey(fromKey)) / 86400000);
}

// 前回の記録との差。週1回の記録なので、いつの記録と比べたかを必ず添える。
function waistDiffText(dateKey, cm) {
  const earlier = waistEntriesSorted().filter((e) => e.dateKey < dateKey);
  if (!earlier.length) return '';
  const prev = earlier[earlier.length - 1];
  return `${shortDateFromKey(prev.dateKey)}比 ${signedCmText(cm - prev.cm)}`;
}

function waistFormHtml(dateKey, currentCm, { showCancel = false } = {}) {
  const entries = waistEntriesSorted();
  const placeholder = entries.length ? `前回 ${entries[entries.length - 1].cm.toFixed(1)}` : '例: 80.0';
  return `
    <div class="waist-log-form-wrap" data-waist-log-date="${dateKey}">
      <div class="bodyweight-log-form">
        <input type="number" inputmode="decimal" step="0.1" min="${WAIST_MIN}" max="${WAIST_MAX}"
          class="bodyweight-manual-input waist-log-input" value="${currentCm != null ? Number(currentCm).toFixed(1) : ''}"
          placeholder="${placeholder}" aria-label="腹囲（cm）">
        <span class="bodyweight-log-unit">cm</span>
        <button type="button" class="primary-btn" data-waist-log-save>記録する</button>
      </div>
      <p class="error-text bodyweight-log-error waist-log-error" hidden></p>
      <p class="hint-text waist-measure-note">${WAIST_MEASURE_NOTE}</p>
      ${showCancel || currentCm != null ? `
      <div class="bodyweight-log-actions">
        ${showCancel ? '<button type="button" class="ghost-pill-btn bodyweight-log-small-btn" data-waist-log-cancel>キャンセル</button>' : '<span></span>'}
        ${currentCm != null ? '<button type="button" class="danger-link-btn bodyweight-log-delete" data-waist-log-delete>この日の腹囲を削除</button>' : ''}
      </div>` : ''}
    </div>`;
}

// ===== 更新内容（パッチノート、2026-10-19〜、データはjs/patch-notes.jsのPATCH_NOTES） =====
// 「パッチノートは見づらいことが多いからなるべく見やすく」(ユーザー要望): 1項目1行の短い文、頭に種類のラベル、
// 新しい版を上に。まだ見ていない版と一番新しい版は開いて見せ、それより前の版は版の行だけ(押すと開く)。
const PATCH_KIND_LABELS = { new: '新しく', change: '変更', fix: '修正' };

function patchNotesHasUnseen() {
  return PATCH_NOTES.length > 0 && PATCH_NOTES[0].version > loadPatchNotesSeen();
}

function renderPatchNotesDot() {
  const dot = document.getElementById('patch-notes-dot');
  if (dot) dot.hidden = !patchNotesHasUnseen();
}

function renderPatchNotes(seenVersion, currentVersion) {
  const body = document.getElementById('patch-notes-body');
  if (!body) return;
  const entries = PATCH_NOTES.map((n, i) => {
    const isNew = n.version > seenVersion;
    const [, m, d] = n.date.split('-').map(Number);
    const head = `<span class="patch-version">v${n.version}</span><span class="patch-date">${m}月${d}日</span>${isNew ? '<span class="patch-new">NEW</span>' : ''}`;
    const items = `<ul class="patch-items">${n.items.map((it) => `<li class="patch-item"><span class="patch-kind patch-kind-${it.kind}">${PATCH_KIND_LABELS[it.kind] || ''}</span><span class="patch-text">${escapeHtml(it.text)}</span></li>`).join('')}</ul>`;
    if (i === 0 || isNew) return `<section class="patch-entry"><div class="patch-head">${head}</div>${items}</section>`;
    return `<details class="patch-entry patch-entry-old"><summary class="patch-head">${head}<span class="patch-chevron" aria-hidden="true">▾</span></summary>${items}</details>`;
  }).join('');
  body.innerHTML = `<p class="hint-text patch-current">いま使っている版: v${currentVersion}</p>${entries || '<p class="empty-text">まだ更新内容はありません</p>'}`;
}

// ===== 使い方（ヘルプ、2026-12-03〜。文章はjs/help-data.js） =====
function helpGlossaryHtml(terms) {
  const list = terms ? HELP_GLOSSARY.filter((g) => terms.includes(g.term)) : HELP_GLOSSARY;
  if (list.length === 0) return '';
  return `<dl class="help-glossary">${list.map((g) => `<div class="help-term"><dt>${escapeHtml(g.term)}</dt><dd>${escapeHtml(g.text)}</dd></div>`).join('')}</dl>`;
}

// 画像の上の印の位置（HELP_SHOTSのtargetsは画像に対する% [左, 上, 幅, 高さ]）
function helpMarkStyle(rect) {
  const [x, y, w, h] = rect;
  return `left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
}

function helpShotImgHtml(shotId) {
  const shot = HELP_SHOTS[shotId];
  return `<img src="help-img/${escapeHtml(shotId)}.webp" width="${shot.w}" height="${shot.h}" alt="" loading="lazy" decoding="async">`;
}

// 画面ごとの説明の画像。marks = [{ key, num }]（同じ番号の枠を、その項目の場所に出す）
function helpScreenShotHtml(shotId, marks) {
  const shot = typeof HELP_SHOTS !== 'undefined' && HELP_SHOTS[shotId];
  if (!shot) return '';
  const marksHtml = marks.filter((m) => shot.targets[m.key]).map((m) => `
    <span class="help-mark" style="${helpMarkStyle(shot.targets[m.key])}"><span class="help-mark-num">${m.num}</span></span>`).join('');
  return `<figure class="help-shot"><div class="help-shot-inner">${helpShotImgHtml(shotId)}${marksHtml}</div></figure>`;
}

// 流れの段階の画像。印の場所が真ん中に来るよう横長の窓で切り出し、周りを暗くして「ここ」を示す
const HELP_FLOW_WINDOW = 0.75; // 窓の高さ（幅に対する比）
function helpFlowShotHtml(shotRef, tip) {
  if (!shotRef || typeof HELP_SHOTS === 'undefined') return '';
  const [shotId, key] = shotRef;
  const shot = HELP_SHOTS[shotId];
  const rect = shot && shot.targets[key];
  if (!rect) return '';
  const imgH = shot.h / shot.w; // 画像の高さ（幅に対する比）
  const centerY = ((rect[1] + rect[3] / 2) / 100) * imgH;
  const top = Math.min(Math.max(0, centerY - HELP_FLOW_WINDOW / 2), Math.max(0, imgH - HELP_FLOW_WINDOW));
  // 吹き出しは印の下に出し、下に入りきらなければ上、どちらも無理（印が大きい）なら印の中の下端に出す
  // （窓の外に出ると切れて読めない。Codexレビュー指摘: カレンダーのように大きい印で切れていた）
  const TIP_SPACE = 0.13; // 吹き出し＋すき間の高さ（幅に対する比、表示幅300pxで約40px）
  const rectTop = (rect[1] / 100) * imgH - top;
  const rectBottom = ((rect[1] + rect[3]) / 100) * imgH - top;
  let tipPlace = '';
  if (HELP_FLOW_WINDOW - rectBottom < TIP_SPACE) tipPlace = rectTop >= TIP_SPACE ? ' is-above' : ' is-inside';
  // 印が左右の端に寄っている時は、吹き出しが画像の外に切れないよう印の端に揃える
  const centerX = rect[0] + rect[2] / 2;
  const tipSide = centerX > 65 ? ' is-right' : (centerX < 35 ? ' is-left' : '');
  // margin-topの%は幅に対する比なので、画像を窓の中で上にずらすのに使える
  return `<figure class="help-shot help-shot-flow" style="aspect-ratio:1/${HELP_FLOW_WINDOW}">
    <div class="help-shot-inner" style="margin-top:-${(top * 100).toFixed(2)}%">${helpShotImgHtml(shotId)}
      <span class="help-mark help-mark-spot" style="${helpMarkStyle(rect)}"><span class="help-mark-tip${tipPlace}${tipSide}">${escapeHtml(tip || 'ここ')}</span></span>
    </div></figure>`;
}

// 項目に番号を振り、画像はその画像の印を使う最初の項目の前に出す（印の無い項目は番号なし）
function helpScreenItemsHtml(screen) {
  let num = 0;
  const marksByShot = new Map();
  const numbered = screen.items.map((it) => {
    const n = it.marks && it.marks.length ? ++num : null;
    (it.marks || []).forEach(([shotId, key]) => {
      if (!marksByShot.has(shotId)) marksByShot.set(shotId, []);
      marksByShot.get(shotId).push({ key, num: n });
    });
    return { ...it, num: n };
  });
  const shown = new Set();
  let html = '';
  let list = '';
  const flushList = () => {
    if (list) html += `<dl class="help-items">${list}</dl>`;
    list = '';
  };
  numbered.forEach((it) => {
    (it.marks || []).forEach(([shotId]) => {
      if (shown.has(shotId)) return;
      shown.add(shotId);
      flushList();
      html += helpScreenShotHtml(shotId, marksByShot.get(shotId));
    });
    const numHtml = it.num ? `<span class="help-item-num">${it.num}</span>` : '';
    list += `<div class="help-item"><dt>${numHtml}${escapeHtml(it.label)}</dt><dd>${escapeHtml(it.text)}</dd></div>`;
  });
  flushList();
  return `<p class="help-summary">${escapeHtml(screen.summary)}</p>${html}`;
}

// screenKeyがあればその画面の説明だけ（＋その画面で出てくる言葉）、無ければ使い方全体
function renderHelp(screenKey) {
  const body = document.getElementById('help-body');
  const title = document.getElementById('help-title');
  if (!body) return;
  const screen = screenKey ? HELP_SCREENS[screenKey] : null;
  if (screen) {
    if (title) title.textContent = `「${screen.name}」の使い方`;
    const glossary = helpGlossaryHtml(screen.terms);
    body.innerHTML = `${helpScreenItemsHtml(screen)}
      ${glossary ? `<h4 class="help-heading">この画面で出てくる言葉</h4>${glossary}` : ''}
      <button type="button" class="ghost-pill-btn help-all-btn" data-help-all>アプリ全体の使い方を見る</button>`;
    return;
  }
  if (title) title.textContent = 'Compstackの使い方';
  const flow = `<ol class="help-flow">${HELP_FLOW.map((s) => `<li><span class="help-flow-title">${escapeHtml(s.title)}</span><span class="help-flow-text">${escapeHtml(s.text)}</span>${helpFlowShotHtml(s.shot, s.tip)}</li>`).join('')}</ol>`;
  const screens = HELP_SCREEN_ORDER.filter((k) => HELP_SCREENS[k]).map((k) => {
    const s = HELP_SCREENS[k];
    return `<details class="help-screen"><summary><span>${escapeHtml(s.name)}</span><span class="help-chevron" aria-hidden="true">▾</span></summary>${helpScreenItemsHtml(s)}</details>`;
  }).join('');
  const tips = `<ul class="help-tips">${HELP_TIPS.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;
  body.innerHTML = `<p class="help-summary">筋トレ・運動のメニューを作って、やったことを記録するアプリです。</p>
    <h4 class="help-heading">使い方の流れ</h4>${flow}
    <h4 class="help-heading">画面ごとの説明</h4><p class="hint-text help-hint">押すと開きます。各画面の見出しの横の「？」からも見られます。</p>${screens}
    <h4 class="help-heading">ことばの意味</h4>${helpGlossaryHtml(null)}
    <h4 class="help-heading">知っておくと安心なこと</h4>${tips}`;
}

// ===== ちょこっと記録(2026-10-07〜、データはjs/storage.jsのloadQuickPresets/loadQuickLog) =====
function quickAmountText(amount, timed) {
  return timed ? `${amount}秒` : `${amount}回`;
}

function quickPresetLabel(p) {
  const ex = findExerciseById(p.exerciseId);
  return `${ex ? ex.name.replace(/（自重）$/, '') : '（見つからない種目）'} ${quickAmountText(p.amount, p.timed)}`;
}

function quickTimeText(iso) {
  const d = new Date(iso);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ホームの「ちょこっと記録」。ボタンを押すとその場で1回分を記録し、今日の回数を横に出す。
// 直前の記録はその場で「取り消す」ことができる(押し間違い用、undoEntry)。
function renderHomeQuickLog(undoEntry = null) {
  const container = document.getElementById('home-quick-section');
  if (!container) return;
  const presets = loadQuickPresets();
  const todayLog = quickLogForDate(localDateKey(new Date()));
  const buttonsHtml = presets.map((p) => {
    const count = todayLog.filter((e) => e.exerciseId === p.exerciseId && e.amount === p.amount && e.timed === p.timed).length;
    return `
      <button type="button" class="quick-log-btn" data-quick-log="${escapeHtml(p.id)}">
        <span class="quick-log-name">${escapeHtml(quickPresetLabel(p))}</span>
        <span class="quick-log-count${count > 0 ? ' is-done' : ''}">${count > 0 ? `今日 ${count}回` : '記録する'}</span>
      </button>`;
  }).join('');
  const undoHtml = undoEntry ? `
      <div class="quick-log-undo" role="status">
        <span>${quickTimeText(undoEntry.at)}に記録しました</span>
        <button type="button" class="ghost-pill-btn bodyweight-log-small-btn" data-quick-undo="${escapeHtml(undoEntry.id)}">取り消す</button>
      </div>` : '';
  container.innerHTML = `
    <div class="home-quick-panel">
      <div class="home-quick-head">
        <span class="home-weight-label">ちょこっと記録</span>
        <button type="button" class="ghost-pill-btn bodyweight-log-small-btn" data-quick-manage>${presets.length ? 'ボタンを編集' : 'ボタンを作る'}</button>
      </div>
      ${presets.length ? `<div class="quick-log-buttons">${buttonsHtml}</div>` : '<p class="hint-text quick-log-empty">食後のスクワット15回など、よくやるものはボタンにしておくと1回押すだけで記録できます。</p>'}
      <button type="button" class="ghost-pill-btn quick-once-btn" data-quick-once>＋ その場で記録（懸垂○回など）</button>
      ${undoHtml}
    </div>`;
}

// 記録タブの日の詳細に出す、その日に「やった」動画の予定(2026-10-19〜)。✕は予定のchecksからその日を外す
function buildDayVideoChecksHtml(dateStr, videoDays) {
  const list = videoDays.get(dateStr) || [];
  if (list.length === 0) return '';
  const rows = list.map((v) => `<li><span class="quick-day-name">▶ ${escapeHtml(v.title)}</span><span class="quick-day-times"><span class="quick-day-time">やった<button type="button" class="quick-day-delete" data-video-uncheck="${escapeHtml(v.routineId)}" data-video-uncheck-date="${dateStr}" aria-label="${escapeHtml(v.title)}の「やった」を取り消す">✕</button></span></span></li>`).join('');
  return `<div class="day-quick-log"><div class="day-weight-label">動画の予定</div><ul>${rows}</ul></div>`;
}

// 記録タブの日の詳細に出す、その日のちょこっと記録(同じ種目・量はまとめて「×2（8:12・13:05）」)
function buildDayQuickLogHtml(dateStr, log) {
  const entries = quickLogForDate(dateStr, log || loadQuickLog());
  if (entries.length === 0) return '';
  const groups = new Map();
  entries.forEach((e) => {
    const key = `${e.exerciseId}|${e.amount}|${e.timed}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  });
  const rows = [...groups.values()].map((list) => {
    const first = list[0];
    const timesHtml = list.map((e) => `<span class="quick-day-time">${quickTimeText(e.at)}<button type="button" class="quick-day-delete" data-quick-delete="${escapeHtml(e.id)}" aria-label="${quickTimeText(e.at)}の記録を削除">✕</button></span>`).join('');
    return `<li><span class="quick-day-name">${escapeHtml(first.name)} ${quickAmountText(first.amount, first.timed)}${list.length > 1 ? ` ×${list.length}` : ''}</span><span class="quick-day-times">${timesHtml}</span></li>`;
  }).join('');
  return `<div class="day-quick-log"><div class="day-weight-label">ちょこっと記録</div><ul>${rows}</ul></div>`;
}

// 「ちょこっと記録」のシートでボタンにして並べる種目(最大8つ、有酸素は除く)。ちょこっと記録で最近使った種目 →
// トレーニングの記録で最近やった種目 → どちらも無ければ懸垂・ディップス等の定番、の順で埋める
const QUICK_SHEET_CHIP_MAX = 8;
const QUICK_SHEET_DEFAULT_CHIPS = ['pullup', 'parallel_bar_dip', 'pushup', 'bodyweight_squat', 'plank'];
function quickSheetChipExerciseIds() {
  const ids = [];
  const add = (id) => {
    const e = findExerciseById(id);
    if (e && e.type !== 'cardio' && !ids.includes(id) && ids.length < QUICK_SHEET_CHIP_MAX) ids.push(id);
  };
  loadQuickLog().forEach((e) => add(e.exerciseId));
  recentExerciseIds().forEach(add);
  if (ids.length < 3) QUICK_SHEET_DEFAULT_CHIPS.forEach(add);
  return ids;
}

// 「ちょこっと記録」のシート。adding=trueなら種目・回数の入力欄を出す。draft.mode==='once'なら
// ボタンを作らずにその場で1回分を記録する(「ディップス何回」など単発の記録、2026-10-09〜)
function renderQuickSheet(adding, draft) {
  const body = document.getElementById('quick-sheet-body');
  if (!body) return;
  const once = !!(draft && draft.mode === 'once');
  const title = document.getElementById('quick-sheet-title');
  if (title) title.textContent = once ? 'その場で記録' : 'ちょこっと記録のボタン';
  const doneBtn = document.querySelector('#quick-sheet .sheet-done-btn');
  if (doneBtn) doneBtn.hidden = once;
  const presets = loadQuickPresets();
  const listHtml = presets.length ? `
      <ul class="quick-preset-list">
        ${presets.map((p) => `<li><span>${escapeHtml(quickPresetLabel(p))}</span><button type="button" class="danger-link-btn" data-quick-preset-delete="${escapeHtml(p.id)}">削除</button></li>`).join('')}
      </ul>` : '<p class="hint-text">まだボタンがありません。</p>';
  if (!adding) {
    body.innerHTML = `${listHtml}
      <button type="button" class="ghost-pill-btn routine-new-template-btn" data-quick-add-open>＋ ボタンを追加</button>
      <p class="hint-text">ちょこっと記録は記録タブの日ごとの記録に残ります（グラフ・連続日数・週のまとめには数えません）。</p>`;
    return;
  }
  // 種目は「よく使う種目」のボタン＋「ほかの種目を探す」(検索できる種目ピッカー)。2026-10-27〜、以前は全種目(70近く)の
  // <select>で、長すぎて分かりにくいとユーザー指摘。よく使う種目はちょこっと記録で最近使った順、足りなければトレーニングの記録から
  const quickChipIds = quickSheetChipExerciseIds();
  const ex = findExerciseById(draft.exerciseId);
  const timed = !!(ex && ex.holdBased);
  const chipsHtml = quickChipIds.map((id) => {
    const e = findExerciseById(id);
    return `<button type="button" class="choice-chip" role="radio" aria-checked="${id === draft.exerciseId}" data-quick-exercise="${escapeHtml(id)}">${escapeHtml(e.name.replace(/（[^）]*）$/, ''))}</button>`;
  }).join('');
  body.innerHTML = `
      ${once ? '<p class="hint-text">ボタンを作らずに、今やった分だけを記録します。</p>' : ''}
      <div class="sheet-field-head"><span class="sheet-field-label">種目</span></div>
      ${chipsHtml ? `<div class="choice-chips quick-exercise-chips" role="radiogroup" aria-label="よく使う種目">${chipsHtml}</div>` : ''}
      ${ex && !quickChipIds.includes(ex.id) ? `
      <button type="button" class="custom-target-btn quick-exercise-pick-btn is-selected" data-quick-pick>
        <span class="custom-target-summary">✓ ${escapeHtml(ex.name)}</span>
        <span class="custom-target-chevron" aria-hidden="true">変える ›</span>
      </button>` : `
      <button type="button" class="ghost-pill-btn quick-exercise-pick-btn" data-quick-pick>🔍 ほかの種目を探す</button>`}
      ${sheetWheelFieldHtml({ field: 'amount', label: timed ? '秒数' : '回数', unit: timed ? '秒' : '回', min: 1, max: timed ? 300 : 100, step: 1, value: draft.amount, presets: timed ? [15, 30, 45, 60] : [5, 10, 15, 20, 30], inputAttr: 'data-quick-amount' })}
      <div class="modal-actions">
        <button type="button" class="secondary-btn" ${once ? 'data-quick-close' : 'data-quick-add-cancel'}>やめる</button>
        <button type="button" class="primary-btn" ${once ? 'data-quick-once-save' : 'data-quick-add-save'}>${once ? '記録する' : '追加する'}</button>
      </div>`;
}

function renderHomeWaist() {
  const container = document.getElementById('home-waist-section');
  if (!container) return;
  const today = localDateKey(new Date());
  const todayCm = loadWaistLog()[today];
  if (homeWaistEditing) {
    container.innerHTML = `
      <div class="home-waist-panel home-waist-panel-input">
        <div class="home-weight-label">今日の腹囲を記録</div>
        ${waistFormHtml(today, todayCm, { showCancel: true })}
      </div>`;
    return;
  }
  const entries = waistEntriesSorted();
  const last = entries.length ? entries[entries.length - 1] : null;
  let mainHtml;
  let due = false;
  if (!last) {
    due = true;
    mainHtml = '<span class="home-waist-sub">まだ記録がありません（週1回が目安）</span>';
  } else if (todayCm != null) {
    const diff = waistDiffText(today, Number(todayCm));
    mainHtml = `<span class="home-waist-value">${formatCm(todayCm)}</span><span class="home-waist-sub">今日${diff ? `・${diff}` : ''}</span>`;
  } else {
    const days = daysBetweenKeys(last.dateKey, today);
    due = days >= WAIST_DUE_DAYS;
    mainHtml = `<span class="home-waist-value">${formatCm(last.cm)}</span><span class="home-waist-sub">${shortDateFromKey(last.dateKey)}・${days}日前${due ? '・そろそろ測る日です' : ''}</span>`;
  }
  container.innerHTML = `
    <div class="home-waist-panel${due ? ' is-due' : ''}">
      <div class="home-waist-main row-tap-area" data-waist-home-edit><span class="home-waist-label">腹囲</span>${mainHtml}</div>
      <button type="button" class="ghost-pill-btn bodyweight-log-small-btn" data-waist-home-edit>${todayCm != null ? '変更' : '記録する'}</button>
    </div>`;
}

// 記録タブの日の詳細に出す腹囲の行。週1回の記録なので、記録の無い日は「未記録」の行を並べず、
// カレンダー表示(showEmpty)の時だけ小さな「＋ 腹囲を記録」ボタンを出す。
function buildDayWaistRowHtml(dateStr, { showEmpty = true } = {}) {
  if (dateStr > localDateKey(new Date())) return '';
  const cm = loadWaistLog()[dateStr];
  if (editingWaistDateStr === dateStr) {
    return `<div class="day-weight-row day-weight-row-editing">
      <div class="day-weight-label">腹囲</div>
      ${waistFormHtml(dateStr, cm, { showCancel: true })}
    </div>`;
  }
  if (cm == null) {
    if (!showEmpty) return '';
    return `<div class="day-waist-add-row"><button type="button" class="ghost-pill-btn bodyweight-log-small-btn" data-waist-detail-edit="${dateStr}">＋ 腹囲を記録</button></div>`;
  }
  const diffText = waistDiffText(dateStr, Number(cm));
  return `<div class="day-weight-row">
    <span class="day-row-tap row-tap-area" data-waist-detail-edit="${dateStr}">
      <span class="day-weight-label">腹囲</span>
      <span class="day-weight-value">${formatCm(cm)}</span>
      ${diffText ? `<span class="day-weight-diff">${diffText}</span>` : ''}
    </span>
    <button type="button" class="ghost-pill-btn bodyweight-log-small-btn day-weight-edit-btn" data-waist-detail-edit="${dateStr}">変更</button>
  </div>`;
}

function renderWaistProgressChart() {
  const container = document.getElementById('waist-progress-content');
  if (!container) return;
  const entries = waistEntriesSorted();
  if (entries.length === 0) {
    container.innerHTML = '<p class="empty-text">まだ腹囲の記録がありません。ホーム画面の「腹囲」から記録できます（週1回が目安）。</p>';
    return;
  }
  const last = entries[entries.length - 1];
  if (entries.length === 1) {
    container.innerHTML = `
      <div class="bodyweight-summary">
        <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">記録（${shortDateFromKey(last.dateKey)}）</span><span class="bodyweight-summary-value">${formatCm(last.cm)}</span></div>
      </div>
      <p class="hint-text">2回目を記録すると、推移が線でつながります。</p>`;
    return;
  }
  const prev = entries[entries.length - 2];
  const first = entries[0];
  const points = entries.map((e) => ({ date: `${e.dateKey}T00:00:00`, value: e.cm }));
  const chartHtml = buildProgressTrendChartHtml(points, {
    title: `腹囲（${entries.length}回分）`,
    valueFormatter: (v) => formatCm(v),
    fitToData: true,
    timeScale: true,
  });
  container.innerHTML = `
    <div class="bodyweight-summary">
      <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">最新（${shortDateFromKey(last.dateKey)}）</span><span class="bodyweight-summary-value">${formatCm(last.cm)}</span></div>
      <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">前回（${shortDateFromKey(prev.dateKey)}）比</span><span class="bodyweight-summary-value">${signedCmText(last.cm - prev.cm)}</span></div>
      <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">初回（${shortDateFromKey(first.dateKey)}）比</span><span class="bodyweight-summary-value">${signedCmText(last.cm - first.cm)}</span></div>
    </div>
    ${chartHtml}`;
}

// ===== 体重の7日平均（2026-10-06〜、Codexと相談して決めた仕様） =====
// 毎日の値は水分や食事で上下するので、傾向は7日平均で見る。
// - ある日の7日平均 = その日を含む直前7暦日のうち「記録がある日だけ」の平均。未記録の日は0として数えない。
// - 7日のうち記録が5日未満の平均は「参考値」(グラフは点線)。5日は統計的な保証ではなく「週の大半を記録した」という目安。
// - 比べる基準日は、今日の記録があれば今日、無ければ昨日(朝に測る前でも昨日までの7日で比べられるように)。
//   最終記録日まで自動で戻すと、長く記録していないのに古い結果を「直近」と見せてしまうので戻さない。
const BODYWEIGHT_AVG_DAYS = 7;
const BODYWEIGHT_AVG_MIN_DAYS = 5;

// entries(古い→新しい順)のうち、endKeyを含む直前days暦日の記録の平均と日数。記録が無ければavgはnull。
function bodyWeightWindowAverage(entries, endKey, days = BODYWEIGHT_AVG_DAYS) {
  const startKey = shiftDateKey(endKey, -(days - 1));
  const inWindow = entries.filter((e) => e.dateKey >= startKey && e.dateKey <= endKey);
  const avg = inWindow.length ? inWindow.reduce((sum, e) => sum + e.kg, 0) / inWindow.length : null;
  return { avg, count: inWindow.length, startKey, endKey };
}

// 古い→新しい順の全記録について、各記録日の7日平均を一度に求める({dateKey → {avg, count}})。
// 期間に入った記録を足し、期間から外れた記録を引くだけの方式(毎回全記録を絞り込み直さない)。
function bodyWeightRollingAverages(entries) {
  const result = new Map();
  let startIdx = 0;
  let sum = 0;
  entries.forEach((e, i) => {
    sum += e.kg;
    const windowStart = shiftDateKey(e.dateKey, -(BODYWEIGHT_AVG_DAYS - 1));
    while (entries[startIdx].dateKey < windowStart) {
      sum -= entries[startIdx].kg;
      startIdx += 1;
    }
    const count = i - startIdx + 1;
    result.set(e.dateKey, { avg: sum / count, count });
  });
  return result;
}

function shortDateFromKey(dateKey) {
  const d = recordDateFromKey(dateKey);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

// 直近7日と、その前の7日の平均の比較を出す。差は丸める前の平均で計算し、表示の時だけ丸める。
function buildBodyWeightAverageCompareHtml(allEntries) {
  const today = localDateKey(new Date());
  const hasToday = allEntries.some((e) => e.dateKey === today);
  const baseKey = hasToday ? today : previousDateKey(today);
  const recent = bodyWeightWindowAverage(allEntries, baseKey);
  const prev = bodyWeightWindowAverage(allEntries, shiftDateKey(baseKey, -BODYWEIGHT_AVG_DAYS));
  if (recent.count === 0 && prev.count === 0) return '';
  const row = (label, w) => {
    const weak = w.count > 0 && w.count < BODYWEIGHT_AVG_MIN_DAYS;
    return `<div class="bw-avg-row">
      <div class="bw-avg-row-label">${label}<span class="bw-avg-range">${shortDateFromKey(w.startKey)}〜${shortDateFromKey(w.endKey)}</span></div>
      <div class="bw-avg-row-value">
        ${w.avg != null ? `<span class="bw-avg-kg">${formatKg(w.avg)}</span>` : '<span class="bw-avg-none">記録なし</span>'}
        <span class="bw-avg-count${weak ? ' is-weak' : ''}">${w.count}/${BODYWEIGHT_AVG_DAYS}日分${weak ? '・参考値' : ''}</span>
      </div>
    </div>`;
  };
  let diffHtml;
  if (recent.count >= BODYWEIGHT_AVG_MIN_DAYS && prev.count >= BODYWEIGHT_AVG_MIN_DAYS) {
    diffHtml = `<div class="bw-avg-diff">前の7日と比べて <strong>${signedKgText(recent.avg - prev.avg)}</strong></div>`;
  } else {
    // 「あと◯日記録すれば」とは書かない(日が進むと古い記録が期間から外れ、前の期間の不足は今後の記録では埋まらないため)
    const short = [];
    if (recent.count < BODYWEIGHT_AVG_MIN_DAYS) short.push('直近の7日');
    if (prev.count < BODYWEIGHT_AVG_MIN_DAYS) short.push('その前の7日');
    diffHtml = `<p class="hint-text bw-avg-diff-note">${short.join('と')}の記録が${BODYWEIGHT_AVG_MIN_DAYS}日分に足りないため、差は出していません。</p>`;
  }
  return `<div class="bw-avg-compare">
      <div class="bw-avg-title">7日平均の比較</div>
      ${row('直近の7日', recent)}
      ${row('その前の7日', prev)}
      ${diffHtml}
      ${hasToday ? '' : '<p class="hint-text bw-avg-diff-note">今日はまだ記録がないので、昨日までの7日で比べています。</p>'}
    </div>`;
}

function renderBodyWeightProgressChart() {
  const container = document.getElementById('bodyweight-progress-content');
  if (!container) return;
  document.querySelectorAll('[data-bodyweight-range]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.bodyweightRange) === bodyWeightGraphRangeDays);
  });
  const allEntries = bodyWeightEntriesSorted();
  let cutoff = '';
  if (bodyWeightGraphRangeDays > 0) {
    const from = new Date();
    from.setDate(from.getDate() - (bodyWeightGraphRangeDays - 1));
    cutoff = localDateKey(from);
  }
  const entries = allEntries.filter((e) => e.dateKey >= cutoff);
  if (allEntries.length === 0) {
    container.innerHTML = '<p class="empty-text">まだ体重の記録がありません。ホーム画面の「今日の体重を記録」から記録できます。</p>';
    return;
  }
  const compareHtml = buildBodyWeightAverageCompareHtml(allEntries);
  if (entries.length < 2) {
    container.innerHTML = `${compareHtml}<p class="empty-text">この期間の体重の記録が2日分たまるとグラフが表示されます。期間を広げるか、ホーム画面から毎日記録してみてください。</p>`;
    return;
  }
  const last = entries[entries.length - 1];
  const values = entries.map((e) => e.kg);
  const rangeLabel = { 30: '1か月', 90: '3か月', 365: '1年', 0: 'すべての期間' }[bodyWeightGraphRangeDays] || '';
  // 平均は記録のある日にだけ点を打つ(記録の無い日に点を足すと、測っていない間に体重が動いたように見えるため)。
  // 表示期間の最初の日の平均にも、期間より前の6日分の記録を使う。
  const averageByDate = bodyWeightRollingAverages(allEntries);
  const averages = entries.map((e) => averageByDate.get(e.dateKey));
  const overlay = entries.map((e, i) => ({
    value: averages[i].avg,
    weak: averages[i].count < BODYWEIGHT_AVG_MIN_DAYS,
    breakBefore: i > 0 && entries[i - 1].dateKey <= shiftDateKey(e.dateKey, -BODYWEIGHT_AVG_DAYS),
  }));
  const points = entries.map((e, i) => ({ date: `${e.dateKey}T00:00:00`, value: e.kg, avg: averages[i] }));
  const chartHtml = buildProgressTrendChartHtml(points, {
    title: `体重（${rangeLabel}・${entries.length}日分）`,
    valueFormatter: (v) => formatKg(v),
    detailFormatter: (p) => `7日平均 ${formatKg(p.avg.avg)}・${p.avg.count}日分${p.avg.count < BODYWEIGHT_AVG_MIN_DAYS ? '・参考値' : ''}`,
    fitToData: true,
    timeScale: true,
    overlay,
    overlayLabel: '7日平均',
    subtitleHtml: '<p class="hint-text chart-legend-note">点＝毎日の体重、線＝7日平均（点線は記録が5日分未満の参考値）。点をタップすると両方の値が出ます。</p>',
  });
  container.innerHTML = `
    ${compareHtml}
    <div class="bodyweight-summary">
      <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">最新（${shortDateFromKey(last.dateKey)}）</span><span class="bodyweight-summary-value">${formatKg(last.kg)}</span></div>
      <div class="bodyweight-summary-item"><span class="bodyweight-summary-label">最小〜最大(kg)</span><span class="bodyweight-summary-value">${Math.min(...values).toFixed(1)}〜${Math.max(...values).toFixed(1)}</span></div>
    </div>
    ${chartHtml}`;
}

// ===== 豆知識画面 =====
// LLMは使わず、あらかじめ用意したQ&A(KNOWLEDGE_ENTRIES)をキーワード一致で絞り込むだけの
// 疑似的な質問応答。教科書由来の知識を「質問したら答えが返ってくる」体裁で見せる。

function renderKnowledgeTodayTip() {
  const container = document.getElementById('knowledge-today-tip');
  if (!container) return;
  const entry = todaysKnowledgeEntry();
  container.innerHTML = `
    <div class="knowledge-today-tip-label">💡 今日のヒント</div>
    <div class="knowledge-q">${escapeHtml(entry.question)}</div>
    <div class="knowledge-a">${escapeHtml(entry.answer)}</div>
    <div class="knowledge-source">${escapeHtml(entry.source)}</div>`;
}

// カテゴリの絞り込みチップを初回だけ組み立てる(「すべて」はindex.htmlに静的に置いてあるので、
// ここではKNOWLEDGE_CATEGORIESの分だけ追加する)。
function renderKnowledgeCategoryFilters() {
  const container = document.getElementById('knowledge-category-filters');
  if (!container || container.dataset.built) return;
  container.dataset.built = 'true';
  const chipsHtml = KNOWLEDGE_CATEGORIES
    .map((cat) => `<button type="button" class="picker-filter-btn" data-knowledge-category="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`)
    .join('');
  container.insertAdjacentHTML('beforeend', chipsHtml);
}

function renderKnowledgeList(query, category) {
  const container = document.getElementById('knowledge-list');
  if (!container) return;
  const q = (query || '').trim().toLowerCase();
  let entries = KNOWLEDGE_ENTRIES;
  if (category && category !== 'all') {
    entries = entries.filter((e) => e.category === category);
  }
  if (q) {
    entries = entries.filter((e) => e.question.toLowerCase().includes(q)
      || e.answer.toLowerCase().includes(q)
      || e.keywords.some((k) => k.toLowerCase().includes(q)));
  }

  if (entries.length === 0) {
    container.innerHTML = '<p class="empty-text">見つかりませんでした。ほかのキーワードで試してみてください。</p>';
    return;
  }

  container.innerHTML = entries.map((entry) => `
    <div class="knowledge-item">
      <div class="knowledge-q">${escapeHtml(entry.question)}</div>
      <div class="knowledge-a">${escapeHtml(entry.answer)}</div>
      <div class="knowledge-source">${escapeHtml(entry.source)}</div>
    </div>`).join('');
}
