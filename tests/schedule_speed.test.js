'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { makeEnv, makeSheet, load } = require('./harness');
const PREV = path.join(__dirname, '..', 'prev');
const NOW = '2026-12-07T01:00:00Z';
const HEAD = ['通知予定日時', '通知種類', '対象期間', '宛先', '状態', '入力元', '備考', '更新日時', '計算バージョン'];
const isMonth = (op) => /^202[67]\.\d+月週次$/.test(op.sheet);

function fixture(options = {}) {
  const env = makeEnv({ now: NOW });
  const ctx = load(env, ['code.gs']);
  const t = ctx.WKM_APP._test;
  const sheets = [
    makeSheet('週次_設定', [Array.from(t.H.config), ...Array.from(t.BASECFG, (r) => Array.from(r))]),
    makeSheet('週次_担当者', [Array.from(t.H.people), ['試験太郎', '担当者', '101', '111', true], ['担当A', '部長', '102', '222', true]]),
    makeSheet('週次_送信履歴', [Array.from(t.H.logs),
      ['MEETING5_DONE|2026-12-07|1', '', 'SYSTEM', '', '', 'SENT'],
      ['WED4|2026-12-07|2026-12-09|試験太郎', '', 'WED', '試験太郎', '', 'SENT'],
      ['MID6_LOCK|2027-01-04|1', '', 'SYSTEM', '', '', 'NOTICE', '', '', '2027-01-05 12:00'],
      ['MEETING5|2027-02-01|1|試験太郎', '', 'MEETING', '試験太郎', '', 'FAILED']]),
    makeSheet('週次_通知予定', [options.badHeader ? ['違う見出し'] : HEAD, ['古い予定'], ['消す予定']]),
  ];
  const months = [['2026.11月週次', 0, '2026-11-02'], ['2026.12月週次', 6, '2026-12-07'], ['2027.1月週次', 0, '2027-01-04'], ['2027.2月週次', 6, '2027-02-01']];
  months.forEach(([name, offset, start], mi) => {
    const rows = Array.from({ length: 80 }, () => Array(18).fill(''));
    const put = (row, col, v) => { rows[row + offset - 1][col - 1] = v; };
    if (offset) rows[0][0] = t.TOP_TITLE;
    put(38, 1, t.CONTROL_TITLE);
    put(48, 1, options.missingTitles && mi === 1 ? '別の会議欄' : t.MEETING_TITLE);
    put(61, 1, options.missingTitles && mi === 2 ? '別の振り返り欄' : t.MID_TITLE);
    for (let i = 0; i < 5; i++) {
      const col = 4 + i * 3;
      const day = (n) => new Date(Date.parse(start + 'T00:00:00Z') + (i * 7 + n) * 86400000).toISOString().slice(0, 10);
      // Keep adjacent months disjoint; February exercises the fifth column.
      if (mi < 3 && i === 4) continue;
      put(39, col, day(0)); put(41, col, i !== 2); put(42, col, true); put(47, col, day(4));
      put(49, col, day(0) + ' 09:00'); put(50, col, true);
      put(53, col, i === 1 ? '日時の誤り' : day(2) + ' 17:30');
      // Third meeting stays blank: its stale status must remain unchanged.
      put(62, col, day(2) + ' 13:00');
      put(64, col, i === 1 ? '日時の誤り' : '');
      put(66, col, i === 2 ? day(3) + ' 06:00' : '');
      const values = ['古い状態', '会議終了・入力完了待ち', '=作り物', new Date('2020-01-01T00:00:00Z'), 123, '+作り物', '@作り物', ''];
      [52, 56, 60, 63, 65, 67].forEach((r, j) => put(r, col, values[(i + j + mi) % values.length]));
    }
    if (mi === 2) put(56, 4, '会議終了・入力完了待ち');
    sheets.push(makeSheet(name, rows));
  });
  return makeEnv({ now: NOW, sheets });
}

function run(dir, options) {
  const env = fixture(options);
  const ctx = load(env, ['code.gs'], dir);
  const count = ctx.WKM_schedule();
  return { env, ctx, count };
}
function contents(env) {
  return Object.fromEntries(Object.entries(env.sheets).map(([name, sh]) => [name,
    Array.from({ length: Math.max(80, sh._rows.length) }, (_, r) => Array.from({ length: 18 }, (_, c) => {
      const v = (sh._rows[r] || [])[c]; return v == null ? '' : v instanceof Date ? { date: v.toISOString() } : v;
    }))]));
}
function monthWrites(env) { return env.operations.filter((op) => isMonth(op) && op.type === 'write'); }

test('prev と src は全セルが一致（ずれ0/6、5期間、空・誤り、古い値・正しい値・記号・日付・数）', () => {
  const old = run(PREV), current = run(undefined);
  assert.equal(current.count, old.count);
  assert.ok(current.count > 0);
  assert.deepEqual(contents(current.env), contents(old.env));
  assert.equal(current.env.script.getProperty('WKM_SCHEDULE_REFRESH_AT'), String(Date.parse(NOW)));
  assert.equal(current.env.calls.length, 0);
});

test('src は月のシートに書いたあと、どの月のシートも読まない', () => {
  const { env } = run(undefined);
  const first = env.operations.findIndex((op) => isMonth(op) && op.type === 'write');
  assert.ok(first >= 0);
  assert.equal(env.operations.slice(first).filter((op) => isMonth(op) && op.type === 'read').length, 0);
  const firstTable = env.operations.findIndex((op) => op.sheet === '週次_通知予定' && op.type === 'write');
  assert.equal(env.operations.slice(firstTable).filter((op) => isMonth(op) && op.type === 'read').length, 0);
});

test('2回目は月のシートへの書き込み0、prev と最終値は同じ', () => {
  const old = run(PREV), current = run(undefined);
  old.env.operations.length = 0; current.env.operations.length = 0;
  old.ctx.WKM_schedule(); current.ctx.WKM_schedule();
  assert.equal(monthWrites(current.env).length, 0);
  assert.ok(monthWrites(old.env).length > 0);
  assert.deepEqual(contents(current.env), contents(old.env));
});

test('src の setValue は prev より少ない', () => {
  const old = run(PREV), current = run(undefined);
  assert.ok(monthWrites(current.env).length < monthWrites(old.env).length);
  assert.ok(monthWrites(current.env).every((op) => op.method === 'setValue'));
  assert.ok(monthWrites(old.env).some((op) => op.sheet === '2027.1月週次' && op.row === 56 && op.col === 4));
  assert.ok(!monthWrites(current.env).some((op) => op.sheet === '2027.1月週次' && op.row === 56 && op.col === 4));
});

test('表の見出し不一致なら同じエラーで一切書かない', () => {
  const messages = [PREV, undefined].map((dir) => {
    const env = fixture({ badHeader: true }), before = contents(env);
    const ctx = load(env, ['code.gs'], dir);
    let message;
    assert.throws(() => ctx.WKM_schedule(), (e) => { message = e.message; return true; });
    assert.equal(env.operations.filter((op) => op.type === 'write').length, 0);
    assert.equal(env.script.getProperty('WKM_SCHEDULE_REFRESH_AT'), null);
    assert.deepEqual(contents(env), before);
    return message;
  });
  assert.equal(messages[0], messages[1]);
  assert.equal(messages[0], '週次_通知予定: 同名シートの列を確認');
});

test('作り直しごとに名前を含まない時間・書き込み数の1行を記録', () => {
  const { env, ctx } = run(undefined);
  ctx.WKM_schedule();
  const lines = env.logs.filter((s) => s.startsWith('通知予定の作り直し:'));
  assert.equal(lines.length, 2);
  lines.forEach((s) => {
    assert.match(s, /^通知予定の作り直し: 読む \d+\.\d秒・表 \d+\.\d秒・月のシート \d+\.\d秒（書いたマス \d+）$/);
    assert.doesNotMatch(s, /試験太郎|担当A|\n/);
  });
  assert.match(lines[1], /書いたマス 0/);
});

test('A48・A61 は各シート1回、現在の状態は各シート1回の getValues で読む', () => {
  const { env } = run(undefined);
  Object.values(env.sheets).filter((s) => isMonth({ sheet: s.getName() })).forEach((sh) => {
    const offset = sh._rows[0][0] === '週次スケジュール入力' ? 6 : 0;
    [48, 61].forEach((r) => assert.equal(sh._ops.filter((op) => op.type === 'read' && op.row === r + offset && op.col === 1 && op.nr === 1).length, 1));
    assert.equal(sh._ops.filter((op) => op.method === 'getValues' && op.col === 4 && op.nc === 13).length, 1);
  });
});

test('月の見出しが違う欄は prev と同じ条件で書き込まない', () => {
  const old = run(PREV, { missingTitles: true }), current = run(undefined, { missingTitles: true });
  assert.deepEqual(contents(current.env), contents(old.env));
});

test('writeSchedule の外では見出しを毎回読む（見出し変更をすぐ反映）', () => {
  const { env, ctx } = run(undefined, { missingTitles: true });
  const t = ctx.WKM_APP._test;
  const p = t.calendarEntries().find((p) => p.sheet === '2027.1月週次');
  const sh = env.sheets[p.sheet];
  assert.equal(t.midReviews(p).length, 0);
  sh.getRange('A61').setValue(t.MID_TITLE);
  assert.ok(t.midReviews(p).length > 0);
});
