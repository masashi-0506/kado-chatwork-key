'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { makeEnv, makeSheet, load } = require('./harness');
const PREV = path.join(__dirname, '..', 'prev');
const NAMES = ['架空担当ア', '架空管理イ', '架空役員ウ'];
const MONTHS = [['2026.11月週次', 0, '2026-11-02'], ['2026.12月週次', 6, '2026-12-07'], ['2027.1月週次', 0, '2027-01-04']];
const HEAD = ['通知予定日時', '通知種類', '対象期間', '宛先', '状態', '入力元', '備考', '更新日時', '計算バージョン'];
const plain = (v) => JSON.parse(JSON.stringify(v));

function fixture(now, rebuild, missingTitles = false) {
  const t = load(makeEnv(), ['code.gs']).WKM_APP._test;
  const config = Array.from(t.BASECFG, (r) => Array.from(r));
  const overrides = { STATUS: t.RUNNING, MANAGER_ROOM_ID: '902', EXEC_ROOM_ID: '903', TASKS: 'OFF' };
  config.forEach((r) => { if (Object.hasOwn(overrides, r[0])) r[1] = overrides[r[0]]; });
  const people = NAMES.map((name, i) => [name, ['担当者', '部長', '社長'][i], String(801 + i), String(901 + i), true]);
  const sheets = [
    makeSheet('週次_設定', [Array.from(t.H.config), ...config]),
    makeSheet('週次_担当者', [Array.from(t.H.people), ...people]),
    makeSheet('週次_途中確認', [Array.from(t.H.checks), ['2026-12-07', NAMES[0], '未確認', '', '', '', '', '']]),
    makeSheet('週次_送信履歴', [Array.from(t.H.logs),
      ['MEETING5_DONE|2026-11-02|1', '', 'SYSTEM', '', '', 'NOTICE'],
      ['MEETING5|2027-01-04|1|STAFF|' + NAMES[0], '', 'MEETING', NAMES[0], '901', 'FAILED']]),
    makeSheet('週次_通知予定', [HEAD, ['古い架空予定']]),
  ];
  MONTHS.forEach(([name, offset, start], mi) => {
    const rows = Array.from({ length: 80 }, () => Array(18).fill(''));
    const put = (r, c, v) => { rows[r + offset - 1][c - 1] = v; };
    if (offset) rows[0][0] = t.TOP_TITLE;
    put(38, 1, t.CONTROL_TITLE);
    put(48, 1, missingTitles ? '架空の別会議欄' : t.MEETING_TITLE);
    put(61, 1, missingTitles ? '架空の別確認欄' : t.MID_TITLE);
    put(4, 1, '新規受注');
    [NAMES[0], NAMES[1]].forEach((name, i) => { put(5 + i, 1, name); put(5 + i, 2, 40); });
    put(10, 1, '今週の振り返り');
    put(11, 1, NAMES[0]); put(12, 1, NAMES[1]);
    for (let i = 0; i < 4; i++) {
      const col = 4 + i * 3;
      const day = (n) => new Date(Date.parse(start + 'T00:00:00Z') + (7 * i + n) * 86400000).toISOString().slice(0, 10);
      put(2, col, (i + 1) + '週目標'); put(2, col + 1, (i + 1) + '週結果');
      [5, 6].forEach((r) => { put(r, col, 10); put(r, col + 1, 8); put(r, col + 2, '架空の行動'); });
      put(11, col + 2, '架空の振り返り');
      put(39, col, day(0)); put(41, col, true); put(42, col, true); put(47, col, day(4));
      put(49, col, day(0) + ' 09:00'); put(50, col, true);
      put(53, col, i === 1 ? '架空の誤った日時' : '');
      put(62, col, day(2) + ' 13:00'); put(64, col, i === 2 ? '架空の誤った日時' : '');
      [52, 56, 60, 63, 65, 67].forEach((r) => put(r, col, '架空の古い状態'));
    }
    sheets.push(makeSheet(name, rows));
  });
  const routes = JSON.stringify({ common: '', manager: '902', executive: '903', people });
  const env = makeEnv({ now, sheets, script: { WKM_ACTIVE: '1', WKM_ACTIVE_VERSION: '1.4.2', WKM_ROUTES: routes,
    WKM_START_PERIOD: '2026-11-02', WKM_SCHEDULE_REFRESH_AT: String(Date.parse(now) - (rebuild ? 60 : 1) * 60000) } });
  // Fake token and responses stay inside the local VM; no real service is contacted.
  const fetch = env.globals.UrlFetchApp.fetch;
  env.globals.UrlFetchApp.fetch = (url, opt) => {
    if (url.endsWith('/messages?force=1')) {
      env.calls.push({ url, opt });
      return { getResponseCode: () => 200, getContentText: () => '[]' };
    }
    return fetch(url, opt);
  };
  return env;
}

function contents(env) {
  return Object.fromEntries(Object.entries(env.sheets).map(([name, sh]) => [name,
    Array.from({ length: Math.max(80, sh._rows.length) }, (_, r) => Array.from({ length: 18 }, (_, c) => {
      const v = (sh._rows[r] || [])[c]; return v == null ? '' : plain(v);
    }))]));
}
function run(now, rebuild, previous, missingTitles) {
  const env = fixture(now, rebuild, missingTitles);
  const ctx = load(env, [previous ? 'code_tick_before.gs' : 'code.gs'], previous ? PREV : undefined);
  ctx.WKM_chatworkToken_ = () => 'fixture-token';
  ctx.WKM_tick();
  return { env, ctx };
}
function headingReads(ops, name, row) {
  return ops.filter((op) => op.sheet === name && op.type === 'read' && op.row === row && op.col === 1 && op.nr === 1 && op.nc === 1).length;
}
function assertReadLimit(env, rebuild) {
  // writeSchedule owns a fresh cache, as before: check the body and rebuild separately.
  const split = rebuild ? env.operations.findIndex((op) => op.sheet === '週次_通知予定' && op.type === 'read') : -1;
  if (rebuild) assert.ok(split >= 0);
  const phases = split < 0 ? [env.operations] : [env.operations.slice(0, split), env.operations.slice(split)];
  phases.forEach((ops) => MONTHS.forEach(([name, offset]) => [48, 61].forEach((r) => {
    assert.ok(headingReads(ops, name, r + offset) <= 1, name + ': A' + r);
  })));
  // No tick path writes any of the four headings (including shifted semantic rows).
  MONTHS.forEach(([name, offset]) => env.operations.filter((op) => op.sheet === name && op.type === 'write').forEach((op) => {
    [1, 38 + offset, 48 + offset, 61 + offset].forEach((r) => assert.ok(!(op.col <= 1 && op.col + op.nc > 1 && op.row <= r && op.row + op.nr > r)));
  }));
}

for (const [label, now, posts] of [
  ['会議後と期間開始', '2026-12-07T00:15:00Z', 8],
  ['途中確認', '2026-12-09T04:15:00Z', 2],
  ['時間外', '2026-12-09T13:00:00Z', 0],
  ['通知なし', '2026-12-08T01:00:00Z', 0],
]) {
  for (const rebuild of [false, true]) test(`tick 前後一致・${label}・作り直し${rebuild ? 'あり' : 'なし'}`, () => {
    const old = run(now, rebuild, true), current = run(now, rebuild, false);
    assert.deepEqual(contents(current.env), contents(old.env));
    assert.deepEqual(current.env.script.getProperties(), old.env.script.getProperties());
    assert.deepEqual(plain(current.env.calls), plain(old.env.calls));
    const sent = current.env.calls.filter((c) => c.opt.method === 'post');
    assert.equal(sent.length, posts);
    assert.ok(current.env.logs.some((s) => s.startsWith('通知予定の作り直し:')) === rebuild);
    assertReadLimit(current.env, rebuild);
    assert.ok(headingReads(old.env.operations, MONTHS[0][0], 48) > headingReads(current.env.operations, MONTHS[0][0], 48));
  });
}

test('比較元は指定された本番スナップショット', () => {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(PREV, 'code_tick_before.gs'))).digest('hex').slice(0, 16), '00204be1e8c87a1b');
});

test('見出し不一致でも全セル・プロパティ・送信順が一致し、見出しは各フェーズ1回以下', () => {
  for (const rebuild of [false, true]) {
    const old = run('2026-12-08T01:00:00Z', rebuild, true, true), current = run('2026-12-08T01:00:00Z', rebuild, false, true);
    assert.deepEqual(contents(current.env), contents(old.env));
    assert.deepEqual(current.env.script.getProperties(), old.env.script.getProperties());
    assert.deepEqual(plain(current.env.calls), plain(old.env.calls));
    assertReadLimit(current.env, rebuild);
  }
});

for (const mode of ['通常終了', '停止中', '宛先変更例外', '作り直し例外']) test('tick のキャッシュを残さない: ' + mode, () => {
  const env = fixture('2026-12-08T01:00:00Z', mode === '作り直し例外', true);
  const ctx = load(env, ['code.gs']), t = ctx.WKM_APP._test;
  if (mode === '停止中') env.script.setProperty('WKM_ACTIVE', '0');
  if (mode === '宛先変更例外') env.script.setProperty('WKM_ROUTES', 'changed');
  if (mode === '作り直し例外') env.sheets['週次_通知予定'].getRange(1, 1).setValue('架空の不正見出し');
  if (mode.endsWith('例外')) assert.throws(() => ctx.WKM_tick()); else ctx.WKM_tick();
  const p = t.calendarEntries()[0], sh = env.sheets[p.sheet];
  assert.equal(t.midReviews(p).length, 0);
  sh.getRange('A61').setValue(t.MID_TITLE);
  assert.ok(t.midReviews(p).length > 0);
});

test('次の tick は変更された見出しを読み直す', () => {
  const { env, ctx } = run('2026-12-08T01:00:00Z', false, false, true);
  MONTHS.forEach(([name, offset]) => env.sheets[name].getRange(48 + offset, 1).setValue(ctx.WKM_APP._test.MEETING_TITLE));
  env.operations.length = 0;
  ctx.WKM_tick();
  assert.ok(ctx.WKM_APP._test.meetingEntries().length > 0);
  assertReadLimit(env, false);
});
