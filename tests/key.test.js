'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./harness');
const { makeEnv, makeSheet, load, tokenOf, OWNER, AI_ID, MAEDA_ID, KEY_OLD, KEY_NEW, KEY_USER } = h;

const CODE = ['code.gs'];
const BOTH = ['code.gs', 'taskassist.gs'];

function weeklySheets() {
  return [
    makeSheet('週次_設定', [['設定名', '設定値', '説明'], ['DEFAULT_ROOM_ID', '111', ''], ['MANAGER_ROOM_ID', '111', ''], ['EXEC_ROOM_ID', '333', '']]),
    makeSheet('週次_担当者', [['担当者', '役割', 'Chatwork_ID', 'ルームID', '有効'], ['見本 太郎', '担当者', '201', '', true], ['見本 部長', '部長', '202', '', true], ['見本 社長', '社長', '203', '', true]]),
    makeSheet('週次_通知プレビュー', [['作成日時', '種別', '担当者', '送信先', '本文', '注意']]),
  ];
}

// ---------- 鍵の読み方（共通） ----------

test('鍵は、動かした人のユーザー プロパティを先に使う', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { WKM_CHATWORK_TOKEN: KEY_OLD, CHATWORK_TOKEN: KEY_OLD } });
  const ctx = load(env, CODE);
  assert.equal(ctx.WKM_chatworkToken_(), KEY_USER);
});

test('ユーザー プロパティに無ければ、今のスクリプト プロパティを使う（切り替えの間も止まらない）', () => {
  const env = makeEnv({ script: { CHATWORK_TOKEN: KEY_OLD } });
  const ctx = load(env, CODE);
  assert.equal(ctx.WKM_chatworkToken_(), KEY_OLD);
});

test('どこにも鍵が無ければ空', () => {
  const ctx = load(makeEnv({}), CODE);
  assert.equal(ctx.WKM_chatworkToken_(), '');
});

// ---------- 鍵を使う4か所 ----------

test('決定・退職の通知（sendChatwork_）は、ユーザー プロパティの鍵で送る', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { CHATWORK_TOKEN: KEY_OLD } });
  load(env, CODE).sendChatwork_('見本の本文');
  assert.equal(env.calls.length, 1);
  assert.equal(tokenOf(env.calls[0]), KEY_USER);
});

test('決定・退職の通知は、共有の鍵を消したあとも、ユーザー プロパティの鍵だけで送れる', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_USER } });
  load(env, CODE).sendChatwork_('見本の本文');
  assert.equal(tokenOf(env.calls[0]), KEY_USER);
});

test('決定・退職の通知は、鍵がどこにも無ければ送らずに止まる', () => {
  const env = makeEnv({});
  assert.throws(() => load(env, CODE).sendChatwork_('見本の本文'));
  assert.equal(env.calls.length, 0);
});

test('週次の通知（WKM_APP の api）は、ユーザー プロパティの鍵を使う', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { WKM_CHATWORK_TOKEN: KEY_OLD }, sheets: weeklySheets() });
  load(env, CODE).WKM_APP.listMembers();
  assert.ok(env.calls.length > 0);
  env.calls.forEach((c) => assert.equal(tokenOf(c), KEY_USER));
});

test('週次の点検（routeIssues）は、ユーザー プロパティに鍵があれば「鍵が無い」と言わない', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_USER }, sheets: weeklySheets() });
  const issues = load(env, CODE).WKM_APP._test.routeIssues();
  assert.equal(issues.filter((s) => /鍵|TOKEN/.test(s)).length, 0, issues.join(' / '));
});

test('週次の点検は、鍵がどこにも無ければ知らせる', () => {
  const env = makeEnv({ sheets: weeklySheets() });
  const issues = load(env, CODE).WKM_APP._test.routeIssues();
  assert.equal(issues.filter((s) => /鍵/.test(s)).length, 1, issues.join(' / '));
});

test('タスク補助（WKM_TaskAssist）は、ユーザー プロパティの鍵で送る', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { WKM_CHATWORK_TOKEN: KEY_OLD } });
  const ctx = load(env, BOTH);
  const ls = makeSheet('週次_送信履歴', [['キー']]);
  const c = { logs: [], ls };
  const T = ctx.WKM_TASK_ASSIST._test;
  T.withLock(() => T.sendOnce(c, 'TEST|1', 'TEST', { name: '見本 太郎', id: '201', room: '111' }, '見本', null, null));
  assert.equal(env.calls.length, 1);
  assert.equal(tokenOf(env.calls[0]), KEY_USER);
});

test('タスク補助は、ユーザー プロパティが空なら今の共有の鍵を使う', () => {
  const env = makeEnv({ script: { WKM_CHATWORK_TOKEN: KEY_OLD } });
  const ctx = load(env, BOTH);
  const c = { logs: [], ls: makeSheet('週次_送信履歴', [['キー']]) };
  const T = ctx.WKM_TASK_ASSIST._test;
  T.withLock(() => T.sendOnce(c, 'TEST|2', 'TEST', { name: '見本 太郎', id: '201', room: '111' }, '見本', null, null));
  assert.equal(tokenOf(env.calls[0]), KEY_OLD);
});

// ---------- 鍵をしまう（WKM_keyStore） ----------

test('鍵をしまう：予約の持ち主でないアカウントでは何もしない', () => {
  const env = makeEnv({ email: 'm44468008@gmail.com', script: { WKM_CHATWORK_TOKEN: KEY_OLD } });
  assert.throws(() => load(env, CODE).WKM_keyStore(), /ma44468008/);
  assert.equal(env.user.getProperty('WKM_CHATWORK_TOKEN'), null);
  assert.equal(env.calls.length, 0);
});

test('鍵をしまう：今の共有の鍵が AI業務通知のものと確かめてから、持ち主のユーザー プロパティにしまう', () => {
  const env = makeEnv({ script: { WKM_CHATWORK_TOKEN: KEY_OLD, CHATWORK_TOKEN: KEY_OLD } });
  load(env, CODE).WKM_keyStore();
  assert.equal(env.user.getProperty('WKM_CHATWORK_TOKEN'), KEY_OLD);
  assert.ok(env.calls.some((c) => /\/me$/.test(c.url) && tokenOf(c) === KEY_OLD));
  assert.equal(env.script.getProperty('CHATWORK_TOKEN'), KEY_OLD, '共有の鍵は、別の手順で消すまで残す');
});

test('鍵をしまう：作り直した新しい鍵（WKM_NEW_CHATWORK_TOKEN）があれば、それをしまい、共有の場所から消す', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_OLD }, script: { WKM_NEW_CHATWORK_TOKEN: ' ' + KEY_NEW + '\n' } });
  load(env, CODE).WKM_keyStore();
  assert.equal(env.user.getProperty('WKM_CHATWORK_TOKEN'), KEY_NEW);
  assert.equal(env.script.getProperty('WKM_NEW_CHATWORK_TOKEN'), null);
});

test('鍵をしまう：AI業務通知でない鍵（前田さんの鍵など）はしまわず、共有の場所に置いた新しい鍵も消す', () => {
  const env = makeEnv({ me: MAEDA_ID, script: { WKM_NEW_CHATWORK_TOKEN: KEY_NEW } });
  assert.throws(() => load(env, CODE).WKM_keyStore(), /AI業務通知/);
  assert.equal(env.user.getProperty('WKM_CHATWORK_TOKEN'), null);
  assert.equal(env.script.getProperty('WKM_NEW_CHATWORK_TOKEN'), null);
});

test('鍵をしまう：Chatwork が鍵を受け付けなければ、しまわない', () => {
  const env = makeEnv({ meCode: 401, script: { WKM_CHATWORK_TOKEN: KEY_OLD } });
  assert.throws(() => load(env, CODE).WKM_keyStore());
  assert.equal(env.user.getProperty('WKM_CHATWORK_TOKEN'), null);
});

test('鍵をしまう：形がおかしい鍵は、Chatwork に送らずに止める', () => {
  const env = makeEnv({ script: { WKM_NEW_CHATWORK_TOKEN: 'abc' } });
  assert.throws(() => load(env, CODE).WKM_keyStore());
  assert.equal(env.calls.length, 0);
  assert.equal(env.script.getProperty('WKM_NEW_CHATWORK_TOKEN'), null);
});

test('鍵をしまう：鍵の値を実行ログに出さない', () => {
  const env = makeEnv({ script: { WKM_NEW_CHATWORK_TOKEN: KEY_NEW } });
  load(env, CODE).WKM_keyStore();
  assert.ok(env.logs.length > 0);
  env.logs.forEach((l) => assert.ok(!l.includes(KEY_NEW), l));
});

// ---------- 共有の鍵を消す（WKM_keyRemoveShared） ----------

test('共有の鍵を消す：持ち主のユーザー プロパティの鍵が AI業務通知で使えるときだけ、2つの共有の鍵を消す', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { WKM_CHATWORK_TOKEN: KEY_OLD, CHATWORK_TOKEN: KEY_OLD, CHATWORK_ROOM_ID: '447913251', WKM_ACTIVE: '1' } });
  load(env, CODE).WKM_keyRemoveShared();
  assert.equal(env.script.getProperty('WKM_CHATWORK_TOKEN'), null);
  assert.equal(env.script.getProperty('CHATWORK_TOKEN'), null);
  assert.equal(env.script.getProperty('CHATWORK_ROOM_ID'), '447913251');
  assert.equal(env.script.getProperty('WKM_ACTIVE'), '1');
  assert.equal(env.script.getProperty('WKM_OWNER'), h.OWNER);
});

test('共有の鍵を消す：ユーザー プロパティに鍵が無ければ消さない', () => {
  const env = makeEnv({ script: { CHATWORK_TOKEN: KEY_OLD } });
  assert.throws(() => load(env, CODE).WKM_keyRemoveShared());
  assert.equal(env.script.getProperty('CHATWORK_TOKEN'), KEY_OLD);
});

test('共有の鍵を消す：予約の持ち主でないアカウントでは消さない', () => {
  const env = makeEnv({ email: 'm44468008@gmail.com', user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { CHATWORK_TOKEN: KEY_OLD } });
  assert.throws(() => load(env, CODE).WKM_keyRemoveShared());
  assert.equal(env.script.getProperty('CHATWORK_TOKEN'), KEY_OLD);
});

test('共有の鍵を消す：ユーザー プロパティの鍵が AI業務通知のものでなければ消さない', () => {
  const env = makeEnv({ me: MAEDA_ID, user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { CHATWORK_TOKEN: KEY_OLD } });
  assert.throws(() => load(env, CODE).WKM_keyRemoveShared());
  assert.equal(env.script.getProperty('CHATWORK_TOKEN'), KEY_OLD);
});

// ---------- 鍵の確認（WKM_keyStatus） ----------

test('鍵の確認：どこにあって誰の鍵かを出し、鍵の値は出さない', () => {
  const env = makeEnv({ user: { WKM_CHATWORK_TOKEN: KEY_USER }, script: { CHATWORK_TOKEN: KEY_OLD } });
  const s = load(env, CODE).WKM_keyStatus();
  assert.equal(s.place, 'user');
  assert.equal(s.accountId, String(AI_ID));
  assert.equal(s.shared, true);
  const all = env.logs.join('\n') + JSON.stringify(s);
  assert.ok(!all.includes(KEY_USER) && !all.includes(KEY_OLD));
});

test('鍵の確認：鍵がどこにも無ければ、Chatwork に聞かずに「無い」と出す', () => {
  const env = makeEnv({});
  const s = load(env, CODE).WKM_keyStatus();
  assert.equal(s.place, 'none');
  assert.equal(env.calls.length, 0);
});
