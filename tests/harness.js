'use strict';
// Apps Script の .gs を Node の中で動かすための、まねの部品（試験のためだけ）。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');
const OWNER = 'ma44468008@gmail.com';
const AI_ID = 11687305;      // AI業務通知
const MAEDA_ID = 4255902;    // 前田さん（しまってはいけない鍵の例）

// 試験用の作り物の鍵（本物ではない。32文字の16進）
const KEY_OLD = 'a'.repeat(32);
const KEY_NEW = 'b'.repeat(32);
const KEY_USER = 'c'.repeat(32);

function makeProps(init) {
  const data = Object.assign({}, init || {});
  return {
    _data: data,
    getProperty: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setProperty(k, v) { data[k] = String(v); return this; },
    setProperties(o) { Object.keys(o).forEach((k) => { data[k] = String(o[k]); }); return this; },
    deleteProperty(k) { delete data[k]; return this; },
    getProperties: () => Object.assign({}, data),
    getKeys: () => Object.keys(data),
  };
}

function makeSheet(name, rows) {
  const r = (rows || []).map((x) => x.slice());
  const cell = (i, j) => { const v = (r[i] || [])[j]; return v === undefined || v === null ? '' : v; };
  const put = (i, j, v) => { (r[i] = r[i] || [])[j] = v; };
  return {
    _rows: r,
    getName: () => name,
    getLastRow: () => r.length,
    getMaxRows: () => Math.max(r.length, 1000),
    insertRowsAfter() {},
    getRange(row, col, nr, nc) {
      nr = nr || 1; nc = nc || 1;
      return {
        getValues() { const out = []; for (let i = 0; i < nr; i++) { const line = []; for (let j = 0; j < nc; j++) line.push(cell(row - 1 + i, col - 1 + j)); out.push(line); } return out; },
        getValue: () => cell(row - 1, col - 1),
        setValue(v) { put(row - 1, col - 1, v); return this; },
        setValues(vals) { vals.forEach((line, i) => line.forEach((v, j) => put(row - 1 + i, col - 1 + j, v))); return this; },
        clearContent() { return this; },
        setNumberFormat() { return this; },
      };
    },
  };
}

// opts: script, user, email, me（/me が返す account_id）, meCode, sheets
function makeEnv(opts) {
  opts = opts || {};
  const script = makeProps(Object.assign({ WKM_OWNER: OWNER }, opts.script || {}));
  const user = makeProps(opts.user || {});
  const calls = [];
  const logs = [];
  const sheets = {};
  (opts.sheets || []).forEach((s) => { sheets[s.getName()] = s; });
  const book = {
    getSheetByName: (n) => sheets[n] || null,
    getSheets: () => Object.keys(sheets).map((k) => sheets[k]),
    insertSheet: (n) => { sheets[n] = makeSheet(n, []); return sheets[n]; },
  };
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
  const record = (...a) => logs.push(a.map(String).join(' '));
  const globals = {
    console: { log: record, info: record, warn: record, error: record },
    Logger: { log: record },
    PropertiesService: { getScriptProperties: () => script, getUserProperties: () => user },
    Session: { getEffectiveUser: () => ({ getEmail: () => (opts.email === undefined ? OWNER : opts.email) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Utilities: {
      sleep() {},
      formatDate: (d, tz, pat) => new Date(new Date(d).getTime() + 9 * 3600000).toISOString().replace('T', ' ').slice(0, pat && pat.length <= 10 ? 10 : 19),
    },
    SpreadsheetApp: { openById: () => book, getActiveSpreadsheet: () => book, flush() {} },
    // 動かした人の予約だけが返る（Apps Script と同じ）
    ScriptApp: { getProjectTriggers: () => (opts.triggers || ['notifyRetirementEdit', 'WKM_tick', 'WKM_tasksTick']).map((f) => ({ getHandlerFunction: () => f })) },
    UrlFetchApp: {
      fetch(url, o) {
        calls.push({ url, opt: o || {} });
        if (/\/me$/.test(url)) return opts.meCode ? reply(opts.meCode, { errors: ['x'] }) : reply(200, { account_id: opts.me === undefined ? AI_ID : opts.me, name: opts.me === MAEDA_ID ? '前田 将志' : 'AI業務通知' });
        if (/\/members$/.test(url)) return reply(200, opts.members || []);
        if (/\/messages$/.test(url)) return reply(200, { message_id: '123456' });
        return reply(200, {});
      },
    },
  };
  return { script, user, calls, logs, sheets, globals };
}

function load(env, files) {
  const ctx = vm.createContext(Object.assign({}, env.globals));
  files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }));
  return ctx;
}

function tokenOf(call) { return ((call.opt || {}).headers || {})['X-ChatWorkToken']; }

module.exports = { makeEnv, makeSheet, makeProps, load, tokenOf, OWNER, AI_ID, MAEDA_ID, KEY_OLD, KEY_NEW, KEY_USER };
