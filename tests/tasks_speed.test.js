'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeEnv, makeSheet, load, KEY_USER } = require('./harness');
const PREFIX = 'WKM_TASK_ASSIST_';
const NOW = '2026-12-07T10:00:00+09:00';
const LOG_HEAD = ['キー', '日時', '種別', '担当者', 'ルームID', '状態', '送信先ID', '本文・要点', '技術情報', '保存データ'];

function fixture(options = {}) {
  let now = Date.parse(options.now || NOW), held = false, acquired = 0, released = 0, opens = 0;
  const config = makeSheet('週次_設定', [['設定名', '設定値', '説明'], ['VERSION', '1.4.2'], ['STATUS', '稼働（v1.4.2）'], ['HOLIDAYS', options.holiday || '']]);
  const people = makeSheet('週次_担当者', [['担当者', '役割', 'Chatwork_ID', 'ルームID', '有効'], ['架空担当A', '担当者', '101', '111', true]]);
  const logs = makeSheet('週次_送信履歴', [LOG_HEAD, ...(options.logs || [])]);
  const env = makeEnv({ sheets: [config, people, logs, ...(options.sheets || [])], user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { // scan-secrets: sample（harnessの作り物の鍵）
    [PREFIX + 'ENABLED']: '1', WKM_ACTIVE: '1', WKM_ACTIVE_VERSION: '1.4.2', ...(options.script || {}),
  } });
  env.globals.Date = new Proxy(Date, { construct(target, args) { return new target(...(args.length ? args : [now])); }, get(target, key) { return key === 'now' ? () => now : Reflect.get(target, key); } });
  env.globals.LockService.getScriptLock = () => ({ tryLock() { assert.equal(held, false); held = true; acquired++; return true; }, releaseLock() { assert.equal(held, true); held = false; released++; } });
  const open = env.globals.SpreadsheetApp.openById;
  env.globals.SpreadsheetApp.openById = (...args) => { assert.equal(held, true); opens++; return open(...args); };
  env.globals.SpreadsheetApp.getActiveSpreadsheet = () => { throw Error('表に触れてはいけない'); };
  const ctx = load(env, ['code.gs', 'taskassist.gs']);
  const routes = JSON.stringify({ common: '', manager: '', executive: '', people: [['架空担当A', '担当者', '101', '111', true]] });
  env.script.setProperties({ [PREFIX + 'ROUTES']: routes, WKM_ROUTES: routes });
  return { env, config, logs, ctx, advance(ms) { now += ms; }, tick() {
    const before = acquired;
    try { return ctx.WKM_tasksTick(); }
    finally { assert.equal(acquired, before + 1); assert.equal(released, acquired); assert.equal(held, false); }
  }, get opens() { return opens; } };
}
function untouched(f) {
  assert.equal(f.opens, 0);
  assert.equal(f.env.operations.length, 0);
  assert.equal(f.env.calls.length, 0);
}

for (const now of ['2026-12-05T10:00:00+09:00', '2026-12-06T10:00:00+09:00', '2026-12-07T06:59:59+09:00', '2026-12-07T21:00:00+09:00', '2026-12-07T23:59:59+09:00']) {
  test(now + ' はロック内で時間外、表もChatworkも読まない', () => {
    const f = fixture({ now, script: { [PREFIX + 'LAST_WORK_AT']: String(Date.parse(now) - 60000) } });
    assert.equal(f.tick(), 'OUTSIDE_HOURS'); untouched(f);
    assert.equal(f.env.script.getProperty(PREFIX + 'LAST_TICK'), null);
    assert.equal(f.env.script.getProperty(PREFIX + 'LAST_WORK_AT'), String(Date.parse(now) - 60000));
  });
}
for (const now of ['2026-12-07T07:00:00+09:00', '2026-12-07T20:59:59+09:00']) {
  test(now + ' は時間内、成功時刻が無ければ仕事をする', () => {
    const f = fixture({ now });
    assert.equal(f.tick(), 'OK'); assert.equal(f.opens, 1);
    assert.equal(f.env.script.getProperty(PREFIX + 'LAST_WORK_AT'), String(Date.parse(now)));
    assert.ok(f.env.script.getProperty(PREFIX + 'LAST_TICK'));
  });
}
test('設定の休みは load 後に時間外、成功時刻とLAST_TICKを変えない', () => {
  const f = fixture({ holiday: '2026-12-07', script: { [PREFIX + 'LAST_TICK']: '前回' } });
  assert.equal(f.tick(), 'OUTSIDE_HOURS'); assert.equal(f.opens, 1);
  assert.ok(f.env.operations.some((op) => op.sheet === '週次_設定' && op.type === 'read'));
  assert.equal(f.env.calls.length, 0);
  assert.equal(f.env.script.getProperty(PREFIX + 'LAST_WORK_AT'), null);
  assert.equal(f.env.script.getProperty(PREFIX + 'LAST_TICK'), '前回');
});
for (const elapsed of [0, 300000, 569999, 570000, 600000]) {
  test('前回成功から ' + elapsed + 'ms の間隔判定', () => {
    const last = String(Date.parse(NOW) - elapsed);
    const f = fixture({ script: { [PREFIX + 'LAST_WORK_AT']: last, [PREFIX + 'LAST_TICK']: '前回' } });
    assert.equal(f.tick(), elapsed < 570000 ? 'SKIP' : 'OK');
    if (elapsed < 570000) {
      untouched(f); assert.equal(f.env.script.getProperty(PREFIX + 'LAST_WORK_AT'), last);
      assert.equal(f.env.script.getProperty(PREFIX + 'LAST_TICK'), '前回');
    } else {
      assert.equal(f.opens, 1);
      assert.equal(f.env.script.getProperty(PREFIX + 'LAST_WORK_AT'), String(Date.parse(NOW)));
    }
  });
}
test('5分後はSKIP、10分後は再び仕事をする', () => {
  const f = fixture(); assert.equal(f.tick(), 'OK');
  f.advance(300000); assert.equal(f.tick(), 'SKIP'); assert.equal(f.opens, 1);
  f.advance(300000); assert.equal(f.tick(), 'OK'); assert.equal(f.opens, 2);
});
function replyRow() {
  return ['作り物の返信キー', '', 'REPLY_TASK', '架空担当A', '111', 'SENT', '123', '', 'open', JSON.stringify({ name: '架空担当A', accountId: '101', room: '111', promptAt: Date.parse(NOW), prompt: '456' })];
}
test('返信処理が終わった時刻を保存する（開始時刻ではない）', () => {
  const f = fixture({ logs: [replyRow()] });
  f.env.globals.UrlFetchApp.fetch = (url) => { f.env.calls.push({ url }); f.advance(45000); return { getResponseCode: () => 200, getContentText: () => '[]' }; };
  assert.equal(f.tick(), 'OK'); assert.equal(f.env.calls.length, 1);
  assert.equal(f.env.script.getProperty(PREFIX + 'LAST_WORK_AT'), String(Date.parse(NOW) + 45000));
});
test('completeReplies の途中で例外なら成功時刻は更新せず5分後に再試行', () => {
  const last = String(Date.parse(NOW) - 600000);
  const f = fixture({ logs: [replyRow()], script: { [PREFIX + 'LAST_WORK_AT']: last } });
  const range = f.logs.getRange;
  f.logs.getRange = (row, ...args) => { if (row > 2) throw Error('作り物の記録失敗'); return range(row, ...args); };
  assert.throws(() => f.tick(), /作り物の記録失敗/);
  assert.equal(f.env.script.getProperty(PREFIX + 'LAST_WORK_AT'), last);
  assert.equal(f.env.script.getProperty(PREFIX + 'LAST_TICK'), null);
  f.logs.getRange = range; f.advance(300000);
  assert.equal(f.tick(), 'OK'); assert.equal(f.opens, 2);
});
test('auditEvents の途中で例外なら成功時刻を書かない', () => {
  const rows = Array.from({ length: 74 }, () => Array(18).fill(''));
  rows[0][0] = '週次スケジュール入力'; rows[7][3] = '1週目標'; rows[7][4] = '1週結果';
  rows[43][0] = '週次通知（月別入力）'; rows[44][3] = '2026-12-07';
  const month = makeSheet('2026.12月週次', rows); month.getSheetId = () => 1;
  const f = fixture({ sheets: [month] });
  assert.throws(() => f.tick(), /HH:mm required/);
  assert.equal(f.env.script.getProperty(PREFIX + 'LAST_WORK_AT'), null);
  assert.equal(f.env.script.getProperty(PREFIX + 'LAST_TICK'), null);
});
for (const now of [NOW, '2026-12-06T10:00:00+09:00']) {
  test('無効なら時間帯にかかわらずDISABLED: ' + now, () => {
    const f = fixture({ now, script: { [PREFIX + 'ENABLED']: '0' } });
    assert.equal(f.tick(), 'DISABLED'); untouched(f);
  });
}
