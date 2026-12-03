// 使い方（ヘルプ）のスクショ用の見本データ。capture.mjs がアプリを開いたページの中で実行する。
// 空の端末（撮影専用のブラウザのプロファイル）に入れる前提で、本物のデータには使わない。
// アプリの保存関数（js/storage.js）をそのまま使うので、データの形が変わってもここは壊れにくい。
(() => {
  const today = new Date();
  const dayAt = (offset, h, m) => {
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    d.setHours(h, m, 0, 0);
    return d;
  };
  const key = (offset) => localDateKey(dayAt(offset, 12, 0));

  localStorage.setItem('training-menu:sync-choice-made', '1'); // 初回のクラウド同期の小窓を出さない
  savePatchNotesSeen(APP_VERSION); // 更新内容の丸印を出さない

  // 体重（20日分、ゆるやかに下がる）・腹囲（2回）
  for (let i = 19; i >= 0; i--) {
    if (i === 6 || i === 13) continue; // 測り忘れの日もある
    const wobble = [0.2, -0.1, 0.3, 0, -0.2, 0.1, 0.25][i % 7];
    saveBodyWeightEntry(key(-i), Math.round((62.6 + i * 0.05 + wobble) * 10) / 10);
  }
  saveWaistEntry(key(-10), 82.0);
  saveWaistEntry(key(-3), 81.4);

  // ちょこっと記録のボタン（今日1回押した）
  saveQuickPresets([{ id: 'demo-quick-squat', exerciseId: 'bodyweight_squat', amount: 15, timed: false }]);
  addQuickLogEntry({ id: 'demo-quick-1', exerciseId: 'bodyweight_squat', name: findExerciseById('bodyweight_squat').name, amount: 15, timed: false, at: dayAt(0, 8, 10).toISOString() });

  // 保存した組み合わせ
  const templateId = 'demo-template';
  saveCustomTemplate({
    id: templateId,
    name: 'いつものメニュー',
    createdAt: dayAt(-20, 9, 0).toISOString(),
    exerciseIds: ['db_bench_press', 'bodyweight_squat', 'plank', 'walking'],
    restSec: {},
    format: 'sets',
    targets: {
      db_bench_press: { timed: false, reps: 10, sec: 30, sets: 3 },
      bodyweight_squat: { timed: false, reps: 20, sec: 30, sets: 3 },
      plank: { timed: true, reps: 10, sec: 45, sets: 2 },
      walking: { cardioMin: 20 },
    },
  });

  // 予定: ウォーキング毎日（今日済み）・いつものメニュー一日おき（今日やる日）・ストレッチ動画毎日
  saveRoutineState({
    version: 1,
    allPaused: false,
    migratedPlanId: null,
    items: [
      { id: 'demo-r-menu', kind: 'template', templateId, freq: 'alternate', paused: false, createdAt: dayAt(-20, 9, 0).toISOString() },
      { id: 'demo-r-walk', kind: 'exercise', exerciseId: 'walking', targetMin: 30, freq: 'daily', paused: false, createdAt: dayAt(-20, 9, 0).toISOString() },
      { id: 'demo-r-video', kind: 'video', title: 'お風呂上がりのストレッチ', videoUrl: 'https://www.youtube.com/', checks: [key(-2), key(-1)], freq: 'daily', paused: false, createdAt: dayAt(-20, 9, 0).toISOString() },
    ],
  });

  // トレーニングの記録（2日おきにいつものメニュー、ほぼ毎日ウォーキング）
  const walking = findExerciseById('walking');
  const saveWalk = (offset, min) => {
    const start = dayAt(offset, 7, 0);
    saveSession({
      id: `demo-walk-${-offset}`, date: start.toISOString(), goal: null, durationSec: min * 60,
      templateId: null, routineId: 'demo-r-walk', finishedAt: new Date(start.getTime() + min * 60000).toISOString(), circuitRounds: null,
      exercises: [{ exerciseId: 'walking', name: walking.name, type: 'cardio', duration: min * 60, distance: Math.round(min * 0.08 * 10) / 10, restLog: [], met: walking.met, rpe: 3, done: true }],
    });
  };
  const set = (weight, reps, rpe) => ({ weight: String(weight), reps: String(reps), rpe: String(rpe), done: true });
  const saveMenu = (offset, step) => {
    const start = dayAt(offset, 20, 0);
    saveSession({
      id: `demo-menu-${-offset}`, date: start.toISOString(), goal: null, durationSec: 1800,
      templateId, routineId: 'demo-r-menu', finishedAt: new Date(start.getTime() + 1800000).toISOString(), circuitRounds: null,
      exercises: [
        { exerciseId: 'db_bench_press', name: findExerciseById('db_bench_press').name, holdBased: false, sets: [set(8 + step, 10, 7), set(8 + step, 10, 8), set(8 + step, 9, 8.5)] },
        { exerciseId: 'bodyweight_squat', name: findExerciseById('bodyweight_squat').name, holdBased: false, sets: [set(0, 20, 6), set(0, 20, 7), set(0, 20, 7)] },
        { exerciseId: 'plank', name: findExerciseById('plank').name, holdBased: true, sets: [set(0, 40 + step * 5, 7), set(0, 40 + step * 5, 8)] },
      ],
    });
  };
  [-18, -15, -12, -10, -8, -6, -4, -2].forEach((o, i) => saveMenu(o, Math.floor(i / 3)));
  for (let o = -19; o <= 0; o++) {
    if (o === -13 || o === -6) continue;
    saveWalk(o, 25 + ((o * 7) % 10 + 10) % 10);
  }
  refreshTrainingStreak();
})();
