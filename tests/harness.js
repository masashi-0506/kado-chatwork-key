'use strict';
// Apps Script の .gs を Node の中で動かすための、まねの部品（試験のためだけ）。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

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
  const put = (i, j, v) => { (r[i] = r[i] || [])[j] = typeof v === 'string' ? v.replace(/^'(?=[=+@])/, '') : v; };
  const sheet = {
    _rows: r, _ops: [],
    getName: () => name,
    getLastRow: () => { let n = r.length; while (n && !(r[n - 1] || []).some((v) => v !== '' && v != null)) n--; return n; },
    getMaxRows: () => Math.max(r.length, 1000),
    insertRowsAfter() {},
    getRange(row, col, nr, nc) {
      if (typeof row === 'string') {
        const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(row);
        if (!m) throw Error('Unsupported test range: ' + row);
        const number = (s) => [...s].reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0);
        row = Number(m[2]); col = number(m[1]);
        nr = m[4] ? Number(m[4]) - row + 1 : 1; nc = m[3] ? number(m[3]) - col + 1 : 1;
      }
      nr = nr || 1; nc = nc || 1;
      const record = (type, method) => { const op = { sheet: name, type, method, row, col, nr, nc }; sheet._ops.push(op); if (sheet._trace) sheet._trace.push(op); };
      const range = {
        getValues() { record('read', 'getValues'); return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(row - 1 + i, col - 1 + j))); },
        getValue() { record('read', 'getValue'); return cell(row - 1, col - 1); },
        setValue(v) { record('write', 'setValue'); put(row - 1, col - 1, v); return this; },
        setValues(vals) { record('write', 'setValues'); vals.forEach((line, i) => line.forEach((v, j) => put(row - 1 + i, col - 1 + j, v))); return this; },
        clearContent() { record('write', 'clearContent'); for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) put(row - 1 + i, col - 1 + j, ''); return this; },
      };
      ['setNumberFormat', 'setFontFamily', 'setFontSize', 'setWrap', 'setVerticalAlignment', 'setFontWeight', 'setBackground'].forEach((k) => { range[k] = function () { return this; }; });
      return range;
    },
  };
  ['setFrozenRows', 'setHiddenGridlines', 'setColumnWidth', 'setRowHeights'].forEach((k) => { sheet[k] = function () { return this; }; });
  return sheet;
}

// opts: script, user, email, me（/me が返す account_id）, meCode, sheets
function makeEnv(opts) {
  opts = opts || {};
  const script = makeProps(Object.assign({ WKM_OWNER: OWNER }, opts.script || {}));
  const user = makeProps(opts.user || {});
  const calls = [];
  const logs = [];
  const sheets = {};
  const operations = [];
  (opts.sheets || []).forEach((s) => { sheets[s.getName()] = s; s._trace = operations; });
  const book = {
    getSheetByName: (n) => sheets[n] || null,
    getSheets: () => Object.keys(sheets).map((k) => sheets[k]),
    insertSheet: (n) => { sheets[n] = makeSheet(n, []); sheets[n]._trace = operations; return sheets[n]; },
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
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, value, charset) => Array.from(crypto.createHash(algorithm).update(value, charset).digest()),
      formatDate: (d, tz, pat) => { const s = new Date(new Date(d).getTime() + 9 * 3600000).toISOString().replace('T', ' '); return pat === 'H' ? String(Number(s.slice(11, 13))) : pat === 'm' ? String(Number(s.slice(14, 16))) : pat === 'HH:mm' ? s.slice(11, 16) : s.slice(0, pat ? pat.length : 19); },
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
  if (opts.now) {
    const at = new Date(opts.now).getTime();
    globals.Date = new Proxy(Date, { construct(target, args) { return new target(...(args.length ? args : [at])); }, get(target, key) { return key === 'now' ? () => at : Reflect.get(target, key); } });
  }
  return { script, user, calls, logs, sheets, globals, operations };
}

function load(env, files, dir = SRC) {
  const ctx = vm.createContext(Object.assign({}, env.globals));
  files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
  return ctx;
}

function tokenOf(call) { return ((call.opt || {}).headers || {})['X-ChatWorkToken']; }

module.exports = { makeEnv, makeSheet, makeProps, load, tokenOf, OWNER, AI_ID, MAEDA_ID, KEY_OLD, KEY_NEW, KEY_USER };
