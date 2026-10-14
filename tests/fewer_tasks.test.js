'use strict';
// 2026-10-14 まさしさん（案A）：「派遣チーム 目標進捗」の通知を減らす。
// 行動のタスクは1人1件にまとめる（月曜 22件 → 10件）・水曜の「週中振り返りへの返信」のタスクはやめる（10件 → 5件）。
// 送る時刻・通知の文面・シートの表は変えない。版の番号（1.4.2・1.0.0）も変えない。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeEnv, makeSheet, load } = require('./harness');

const SRC = path.join(__dirname, '..', 'src');
const ORIG = path.join(__dirname, '..', 'orig');
const LOG_HEAD = ['キー', '日時', '種別', '担当者', 'ルームID', '状態', '送信先ID', '本文・要点', '技術情報', '保存データ'];

function app(logRowsData) {
  const env = makeEnv({ sheets: [makeSheet('週次_送信履歴', [LOG_HEAD].concat(logRowsData || []))] });
  return load(env, ['code.gs']).WKM_APP._test;
}

const S = { week: '2026-10-12' };
const P = {
  name: '見本 太郎',
  actions: [
    { metric: '新規受注', body: '他社媒体掘り起こし40件', due: '2026-10-16', defaultDue: false, source: '2026.10月週次!H12', slot: '2026.10月週次!H12' },
    { metric: '追加受注', body: '[大事] 3社へ同行', due: '', defaultDue: false, source: '2026.10月週次!H20', slot: '2026.10月週次!H20' },
    { metric: '退職者', body: '1週間フォロー', due: '2026-10-15', defaultDue: true, source: '2026.10月週次!H40', slot: '2026.10月週次!H40' },
  ],
};

test('行動のタスクは1人1件にまとめる（期限はいちばん遅い日）', () => {
  const t = app().actionTask(S, P);
  assert.equal(t.key, 'TASK4|2026-10-12|見本 太郎|ALL');
  assert.equal(t.due, '2026-10-16');
  const lines = t.body.split('\n');
  assert.equal(lines[0], 'P20261012 この管理期間の行動（3件）');
  assert.equal(lines[1], '1. 新規受注: 他社媒体掘り起こし40件（期限: 2026-10-16）');
  assert.equal(lines[2], '2. 追加受注: ［大事］ 3社へ同行（期限: 要確認）');          // [ ] は Chatwork の記法にならないよう全角に
  assert.equal(lines[3], '3. 退職者: 1週間フォロー（期限: 2026-10-15・標準期限）');
  assert.match(t.body, /全部終わったら、このタスクを完了にしてください。/);
});

test('期限が1つも無ければ、期限なしのタスクにする', () => {
  const t = app().actionTask(S, { name: '見本 太郎', actions: [Object.assign({}, P.actions[1])] });
  assert.equal(t.due, '');
});

test('行動が無い人には、タスクを作らない', () => {
  assert.equal(app().actionTask(S, { name: '見本 太郎', actions: [] }), null);
});

test('前の作り方で行動ごとのタスクを作った管理期間には、まとめのタスクを重ねて作らない', () => {
  const old = ['TASK4|2026-10-12|見本 太郎|2026.10月週次!H12', '2026-10-12 08:26', 'TASK', '見本 太郎', '111', 'SENT', '999', 'x', 'open', ''];
  assert.equal(app([old]).actionTask(S, P), null);
  // ほかの人・ほかの期間の古いタスクは関係ない
  const other = ['TASK4|2026-10-05|見本 太郎|2026.10月週次!E12', '2026-10-05 08:26', 'TASK', '見本 太郎', '111', 'SENT', '998', 'x', 'done', ''];
  assert.notEqual(app([other]).actionTask(S, P), null);
});

test('行動の完了状況は、まとめのタスク1つの完了／未完了で出す', () => {
  const done = ['TASK4|2026-10-12|見本 太郎|ALL', '2026-10-12 08:26', 'TASK', '見本 太郎', '111', 'SENT', '999', 'x', 'done', ''];
  assert.equal(app([done]).taskState('2026-10-12', '見本 太郎'), '1: 完了 (行動まとめ)');
  assert.equal(app([]).taskState('2026-10-12', '見本 太郎'), 'タスク未連携');
});

test('月曜の通知では、まとめのタスクを1件だけ送る作りになっている', () => {
  const code = fs.readFileSync(path.join(SRC, 'code.gs'), 'utf8');
  const line = code.split('\n').find((l) => l.includes("(kind==='OPEN'||kind==='MON')&&sent&&c.TASKS==='ON'"));
  assert.ok(line, '月曜のタスクの行が見つからない');
  assert.doesNotMatch(line, /p\.actions\.forEach/);
  assert.match(line, /actionTask\(s,p\)/);
});

test('水曜の「週中振り返りへの返信」のタスクは作らない（返信の受け取りと自動の完了はそのまま）', () => {
  const ta = fs.readFileSync(path.join(SRC, 'taskassist.gs'), 'utf8');
  const tick = ta.split('\n').find((l) => l.includes('auditEvents(c);completeReplies(c);'));
  assert.ok(tick, 'tick の行が見つからない');
  assert.doesNotMatch(tick, /makeReplyTasks\(c\)/);
});

test('版の番号は変えない（変えると通知もタスク補助も止まる）', () => {
  const ver = (dir, f) => /var VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(dir, f), 'utf8'))[1];
  assert.equal(ver(SRC, 'code.gs'), ver(ORIG, 'code.gs'));
  assert.equal(ver(SRC, 'taskassist.gs'), ver(ORIG, 'taskassist.gs'));
  assert.equal(ver(SRC, 'code.gs'), '1.4.2');
});
