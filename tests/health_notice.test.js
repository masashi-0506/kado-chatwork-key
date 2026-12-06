'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeEnv, makeSheet, load, KEY_USER, tokenOf } = require('./harness');
const TASK = 'WKM_TASK_ASSIST_';
const NOW = '2026-12-07T10:00:00+09:00';
const TITLE = '【週次の目標・行動の通知】';
const SCRIPT = 'fictional-script';
const NAME = '架空担当テスト甲';
const RAW = '架空の月別表: ' + NAME + ' の作り物エラー';
const MODES = [
  { name: '本体', label: '本体（15分ごと）', prefix: 'WKM_HEALTH_TICK_', tick: 'WKM_tick' },
  { name: 'タスク補助', label: 'タスク補助（5分ごと）', prefix: 'WKM_HEALTH_TASKS_', tick: 'WKM_tasksTick' },
];
function fixture(mode, options = {}) {
  let fault = null, busy = false, held = false, released = 0, sendFails = false;
  const env = makeEnv({ now: options.now || NOW, user: { WKM_CHATWORK_TOKEN: KEY_USER }, // scan-secrets: sample（作り物の鍵）
    script: { [TASK + 'ENABLED']: '1', WKM_ACTIVE: '1', WKM_ACTIVE_VERSION: '1.4.2', ...options.script },
    sheets: [
      makeSheet('週次_設定', [['設定名', '設定値', '説明'], ['VERSION', '1.4.2'], ['STATUS', '停止']]),
      makeSheet('週次_担当者', [['担当者', '役割', 'Chatwork_ID', 'ルームID', '有効'], [NAME, '担当者', '101', '111', true]]),
      makeSheet('週次_送信履歴', [['キー', '日時', '種別', '担当者', 'ルームID', '状態', '送信先ID', '本文・要点', '技術情報', '保存データ']]),
    ] });
  env.globals.ScriptApp.getScriptId = () => SCRIPT;
  env.globals.LockService.getScriptLock = () => ({ tryLock() { if (busy) return false; held = true; return true; }, releaseLock() { held = false; released++; } });
  const open = env.globals.SpreadsheetApp.openById;
  env.globals.SpreadsheetApp.openById = (...args) => {
    assert.equal(held, true);
    assert.equal(env.script.getProperty(mode.prefix + 'RUNNING_AT'), String(Date.parse(options.now || NOW)));
    if (fault) throw fault;
    return open(...args);
  };
  const fetch = env.globals.UrlFetchApp.fetch;
  env.globals.UrlFetchApp.fetch = (url, opt) => {
    assert.equal(held, true);
    if (sendFails) { env.calls.push({ url, opt }); throw Error('作り物の送信失敗'); }
    return fetch(url, opt);
  };
  const ctx = load(env, ['code.gs', 'taskassist.gs']);
  return { env, ctx, tick: () => ctx[mode.tick](), fault(e) { fault = e; }, busy(v) { busy = v; }, sendFails(v) { sendFails = v; },
    count: () => Number(env.script.getProperty(mode.prefix + 'FAILURES')), released: () => released };
}
function body(call) { return new URLSearchParams(call.opt.payload).get('body'); }
function stopped(mode, n, kind) { return TITLE + mode.label + 'が' + n + '回続けて止まりました（種類：' + kind + '）。実行数の画面で確かめてください：https://script.google.com/home/projects/' + SCRIPT + '/executions'; }
function recovered(mode, n) { return TITLE + mode.label + 'が直りました（続けて止まっていた回数：' + n + '）'; }
function fail(f, error) {
  f.fault(error);
  assert.throws(() => f.tick(), (e) => e === error && e.message === error.message);
}
function reset(f, mode) {
  assert.equal(f.count(), 0);
  for (const suffix of ['RUNNING_AT', 'KIND', 'NOTIFIED']) assert.equal(f.env.script.getProperty(mode.prefix + suffix), null);
}
for (const mode of MODES) {
  for (const room of ['450349792', '987654321']) test(mode.name + ': 3回で通知し4・5回目は送らず、指定ルームと既存の鍵を使う ' + room, () => {
    const f = fixture(mode, { script: room === '450349792' ? {} : { CHATWORK_ERROR_ROOM_ID: room } });
    const error = Error(RAW);
    for (let n = 1; n <= 5; n++) {
      fail(f, error);
      assert.equal(f.count(), n);
      assert.equal(f.env.calls.length, n < 3 ? 0 : 1);
      assert.equal(f.env.script.getProperty(mode.prefix + 'RUNNING_AT'), null);
    }
    const call = f.env.calls[0];
    assert.equal(call.url, 'https://api.chatwork.com/v2/rooms/' + room + '/messages');
    assert.equal(call.opt.method, 'post'); assert.equal(tokenOf(call), KEY_USER);
    assert.equal(body(call), stopped(mode, 3, 'そのほか'));
    for (const forbidden of [NAME, RAW, '架空の月別表', '週次_設定']) assert.ok(!body(call).includes(forbidden));
    assert.ok(!f.env.operations.some((op) => op.type === 'write'));
    assert.equal(f.released(), 5);
  });
  for (const [message, kind] of [
    ['A server error occurred: ' + RAW, 'Google側'],
    ['Service Spreadsheets timed out: ' + RAW, 'Google側'],
    ['Service Spreadsheets failed: ' + RAW, 'Google側'],
    ['Service temporarily unavailable: ' + RAW, 'Google側'],
    ['Routing changed: ' + RAW, '設定の変更'],
    ['Routes changed: ' + RAW, '設定の変更'],
    ['Monthly header changed: ' + RAW, '設定の変更'],
    [RAW, 'そのほか'],
  ]) test(mode.name + ': 原文を送らず例外の種類を判定 ' + message.split(':')[0], () => {
    const f = fixture(mode);
    for (let n = 0; n < 3; n++) fail(f, Error(message));
    assert.equal(body(f.env.calls[0]), stopped(mode, 3, kind));
    assert.equal(f.env.script.getProperty(mode.prefix + 'KIND'), kind);
  });
  test(mode.name + ': 前回の印を時間切れとして数えてから今回の印を書き、正常終了で復旧する', () => {
    const f = fixture(mode, { script: { [mode.prefix + 'RUNNING_AT']: '古い架空の時刻', [mode.prefix + 'FAILURES']: '2' } });
    const open = f.env.globals.SpreadsheetApp.openById;
    // VM の関数は env と共有されるため、読み込み時点の状態も確かめられる。
    f.env.globals.SpreadsheetApp.openById = (...args) => {
      assert.equal(f.count(), 3);
      assert.equal(f.env.script.getProperty(mode.prefix + 'KIND'), '時間切れ');
      return open(...args);
    };
    f.tick();
    assert.deepEqual(f.env.calls.map(body), [stopped(mode, 3, '時間切れ'), recovered(mode, 3)]);
    reset(f, mode);
    f.env.globals.SpreadsheetApp.openById = open;
    f.tick(); assert.equal(f.env.calls.length, 2);
  });
  test(mode.name + ': 時間切れの次に例外なら別々の停止回として数える', () => {
    const f = fixture(mode, { script: { [mode.prefix + 'RUNNING_AT']: '古い架空の時刻' } });
    fail(f, Error(RAW)); assert.equal(f.count(), 2); assert.equal(f.env.calls.length, 0);
    assert.equal(f.env.script.getProperty(mode.prefix + 'RUNNING_AT'), null);
  });
  test(mode.name + ': 通知後に成功すれば復旧は1通、次の連続失敗は新しく数える', () => {
    const f = fixture(mode);
    for (let n = 0; n < 5; n++) fail(f, Error(RAW));
    f.fault(null); f.tick(); reset(f, mode);
    assert.deepEqual(f.env.calls.map(body), [stopped(mode, 3, 'そのほか'), recovered(mode, 5)]);
    f.tick(); assert.equal(f.env.calls.length, 2);
    for (let n = 0; n < 3; n++) fail(f, Error(RAW));
    assert.equal(body(f.env.calls[2]), stopped(mode, 3, 'そのほか'));
  });
  for (const n of [1, 2]) test(mode.name + ': 未通知の' + n + '回後に成功しても復旧通知なし', () => {
    const f = fixture(mode);
    for (let i = 0; i < n; i++) fail(f, Error(RAW));
    f.fault(null); f.tick(); reset(f, mode); assert.equal(f.env.calls.length, 0);
  });
  test(mode.name + ': ロックを取れない回は前回の印・回数・通知済みを変えない', () => {
    const f = fixture(mode, { script: { [mode.prefix + 'RUNNING_AT']: '古い架空の時刻', [mode.prefix + 'FAILURES']: '3', [mode.prefix + 'NOTIFIED']: '1' } });
    const before = f.env.script.getProperties(); f.busy(true); f.tick();
    assert.deepEqual(f.env.script.getProperties(), before);
    assert.equal(f.env.calls.length, 0); assert.equal(f.env.operations.length, 0); assert.equal(f.released(), 0);
  });
  test(mode.name + ': 送信失敗でも元の例外を維持し、次の失敗で実際の回数を再通知する', () => {
    const f = fixture(mode), error = Error(RAW); f.sendFails(true);
    for (let i = 0; i < 3; i++) fail(f, error);
    assert.equal(f.env.script.getProperty(mode.prefix + 'NOTIFIED'), null);
    f.sendFails(false); fail(f, error);
    assert.equal(body(f.env.calls[1]), stopped(mode, 4, 'そのほか'));
    assert.equal(f.env.script.getProperty(mode.prefix + 'NOTIFIED'), '1');
    fail(f, error); assert.equal(f.env.calls.length, 2);
    f.fault(null); f.sendFails(true); assert.doesNotThrow(() => f.tick()); reset(f, mode);
    assert.ok(!f.env.operations.some((op) => op.type === 'write'));
  });
}
for (const [status, options] of [
  ['DISABLED', { script: { [TASK + 'ENABLED']: '0' } }],
  ['OUTSIDE_HOURS', { now: '2026-12-06T10:00:00+09:00' }],
  ['SKIP', { script: { [TASK + 'LAST_WORK_AT']: String(Date.parse(NOW) - 300000) } }],
  ['BASE_STOPPED', {}],
  ['OK', { active: true }],
]) test('タスク補助: ' + status + 'も成功として回数を0にする', () => {
  const mode = MODES[1], f = fixture(mode, options);
  if (options.active) {
    f.env.sheets['週次_設定'].getRange(3, 2).setValue('稼働（v1.4.2）');
    const routes = JSON.stringify({ common: '', manager: '', executive: '', people: [[NAME, '担当者', '101', '111', true]] });
    f.env.script.setProperties({ WKM_ROUTES: routes, [TASK + 'ROUTES']: routes });
  }
  f.env.script.setProperties({ [mode.prefix + 'FAILURES']: '4', [mode.prefix + 'NOTIFIED']: '1' });
  assert.equal(f.tick(), status); reset(f, mode);
  assert.deepEqual(f.env.calls.map(body), [recovered(mode, 4)]);
  f.tick(); assert.equal(f.env.calls.length, 1);
});
test('2つの係の停止回数・通知済み・前回の印が混ざらない', () => {
  const main = MODES[0], tasks = MODES[1], f = fixture(main);
  f.env.script.setProperties({ [tasks.prefix + 'RUNNING_AT']: '架空の時刻', [tasks.prefix + 'FAILURES']: '8', [tasks.prefix + 'NOTIFIED']: '1' });
  for (let i = 0; i < 3; i++) fail(f, Error(RAW));
  f.fault(null); f.tick();
  assert.equal(f.env.script.getProperty(tasks.prefix + 'RUNNING_AT'), '架空の時刻');
  assert.equal(f.env.script.getProperty(tasks.prefix + 'FAILURES'), '8');
  assert.equal(f.env.script.getProperty(tasks.prefix + 'NOTIFIED'), '1');
  reset(f, main);
});
