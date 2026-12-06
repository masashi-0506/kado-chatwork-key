/**
 * Weekly Chatwork Operations v1.4.2
 * Target: verified original spreadsheet. Default: no outbound requests/posts.
 * Replace code in the EXISTING PRIVATE weekly Apps Script project.
 * Existing payroll/roster/notification code and triggers are never replaced.
 * Time zone is explicitly Asia/Tokyo. Source sheets are read-only unless
 * the user separately runs WKM_addFifthWeek(). Setup updates the new control rows.
 * No OpenAI key is required. Install in the existing private weekly project.
 * Official references: https://developer.chatwork.com/reference/
 * https://developers.google.com/apps-script/guides/triggers/installable
 */
function WKM_schedule() { return WKM_APP.schedule(); }
function WKM_validate() { return WKM_APP.preview(); }
function WKM_setup() { return WKM_APP.setup(); }
function WKM_prepareNextWeek() { return WKM_APP.prepareNextWeek(); }
function WKM_preview() { return WKM_APP.preview(); }
function WKM_freezePlan() { return WKM_APP.freezePlan(); }
function WKM_listMembers() { return WKM_APP.listMembers(); }
function WKM_connectionCheck() { return WKM_APP.connectionCheck(); }
function WKM_start() { return WKM_APP.start(); }
function WKM_stop() { return WKM_APP.stop(); }
function WKM_tick() { return WKM_APP.tick(); }
function WKM_refreshReplies() { return WKM_APP.refreshReplies(); }
function WKM_addFifthWeek() { return WKM_APP.addFifthWeek(); }

var WKM_APP = (function () {
  'use strict';
  var VERSION = '1.4.2';
  var BOOK_ID = '1FckzOkJZy1pwP5n7Ra60M86NFGMCOwaoJzcbPSCDZQI';
  var TZ = 'Asia/Tokyo';
  var S = {
    config:'週次_設定', people:'週次_担当者',
    periods:'週次_対象週', meetings:'週次_会議記録',
    checks:'週次_途中確認', logs:'週次_送信履歴',
    preview:'週次_通知プレビュー'
  };
  var H = {
    config:['設定名','設定値','説明'],
    people:['担当者','役割','Chatwork_ID','ルームID','有効'],
    periods:['対象週（月曜）','対象月','元シート','週番号','対応確認','メモ'],
    meetings:['対象週（月曜）','担当者','計画確定','先週行動の実施状況','遅れの理由','重点行動1','期限1','重点行動2','期限2','重点行動3','期限3','必要な支援','支援担当','支援期限','支援対応','社長への判断依頼','判断期限','金曜振り返り','結果確定','支援完了'],
    checks:['対象週','担当者','状態','返信内容','受信日時','メッセージID','取得注意','手動確認'],
    logs:['キー','日時','種別','担当者','ルームID','状態','送信先ID','本文・要点','技術情報','保存データ'],
    preview:['作成日時','種別','担当者','送信先','本文','注意']
  };
  var STAFF='担当者', MANAGER='部長', EXEC='社長';
  var CONFIRM='確定', VERIFIED='確認済', UNKNOWN='未確認';
  var METRICS=['新規受注','追加受注','新規決定','既存決定','退職者'];
  var STATUSES=['順調','要調整','要支援'];
  var BASECFG=[
    ['STATUS','停止','WKM_start / WKM_stopから切替。セルの書換えだけでは送信しません。'],
    ['PREVIEW_WEEK','','操作対象週の月曜日。yyyy-MM-dd。自動送信は実際の日付で判定。'],
    ['DEFAULT_ROOM_ID','','担当者向けの共通ルーム。個別指定があれば優先。'],
    ['MANAGER_ROOM_ID','','部長向け支援・例外通知。空欄は送信不可。'],
    ['EXEC_ROOM_ID','','前田さん向け要約。空欄は送信不可。'],
    ['MONDAY_TIME','08:30','週初めの通知（仮設定）。日本時間。'],
    ['WED_TIME','13:00','水曜の途中確認（仮設定）。'],
    ['FRIDAY_TIME','17:30','金曜の会議後要約（仮設定）。実際の終礼後に調整。'],
    ['HOLIDAYS','','会社休業日をyyyy-MM-ddでカンマ区切り。土日は自動除外。祝日自動取得はしません。'],
    ['TASKS','ON','重点行動を担当・期限付きChatworkタスクにする。ON/OFF。'],
    ['DASHBOARD','OFF','ONで月別ダッシュボードの月末見込を社長通知に追加。定義確認後に有効化。'],
    ['STAFF_TARGET_CELL','','月末稼働目標のセル（省略可）。例 シート名!B2。対象月と一致を要確認。'],
    ['STAFF_TARGET_MONTH','','上記目標セルが対象とする月。yyyy-MM。不一致時は差を計算しません。'],
    ['REVIEW_MODE','MEETING','MEETING: \u4f1a\u8b70\u5f8c / FIXED: \u5f93\u6765\u306e\u56fa\u5b9a\u901a\u77e5'],
    ['MEETING_DELAY_MINUTES','10','\u4f1a\u8b70\u7d42\u4e86\u4e88\u5b9a\u304b\u3089\u306e\u5f85\u6a5f\u5206\u6570: 0-180'],
    ['VERSION',VERSION,'既存の入社・退職通知とは独立して動作。']
  ];
  var cache={};

  // v1.4.2: top input panel.  The original source grid is six rows lower.
  // Legacy semantic row numbers and task keys are intentionally stable.
  var TOP_TITLE='\u9031\u6b21\u30b9\u30b1\u30b8\u30e5\u30fc\u30eb\u5165\u529b';
  function sourceOffset(sh){
    if(!sh||!/^\d{4}\.\d{1,2}\u6708\u9031\u6b21$/.test(sh.getName()))return 0;
    if(!cache.sourceOffsets)cache.sourceOffsets={};var name=sh.getName();
    if(Object.prototype.hasOwnProperty.call(cache.sourceOffsets,name))return cache.sourceOffsets[name];
    var offset=sh.getRange('A1').getValue()===TOP_TITLE?6:0;
    cache.sourceOffsets[name]=offset;return offset;
  }
  function sourceA1(sh,a1){var offset=sourceOffset(sh);return offset?String(a1).replace(/(\$?[A-Z]+\$?)(\d+)/g,function(_,col,row){return col+(Number(row)+offset);}):a1;}
  function sourceRange(sh,row,col,n,m){
    if(typeof row==='string')return sh.getRange(sourceA1(sh,row));
    var r=row+sourceOffset(sh);
    if(m!==undefined)return sh.getRange(r,col,n,m);
    if(n!==undefined)return sh.getRange(r,col,n);
    return sh.getRange(r,col);
  }
  // 2026-12-06 perf: cache source headings only during a tick or schedule rebuild.
  function scheduleHeading(sh,a1){if(!cache.scheduleHeadings)return sourceRange(sh,a1).getValue();var name=sh.getName(),a=cache.scheduleHeadings[name]||(cache.scheduleHeadings[name]={});if(!Object.prototype.hasOwnProperty.call(a,a1))a[a1]=sourceRange(sh,a1).getValue();return a[a1];}
  function sourceRowHeights(sh,row,n,height){return sh.setRowHeights(row+sourceOffset(sh),n,height);}
  function sourceFormula(sh,formula){return sourceA1(sh,formula);}
  function sourceRef(name,col,row){
    var sh=book().getSheetByName(name),offset=sourceOffset(sh),dest=row;
    if(offset){var top={49:2,62:3,50:4,41:5};dest=Object.prototype.hasOwnProperty.call(top,row)?top[row]:row+offset;}
    return name+'!'+columnName(col)+dest;
  }
  function visibleSource(ref){
    var m=/^(\d{4}\.\d{1,2}\u6708\u9031\u6b21)!([A-Z]+)(\d+)$/.exec(String(ref));
    if(!m)return ref;var col=0;for(var i=0;i<m[2].length;i++)col=col*26+m[2].charCodeAt(i)-64;
    return sourceRef(m[1],col,Number(m[3]));
  }

  function props(){ return PropertiesService.getScriptProperties(); }
  function book(){ return cache.book || (cache.book=SpreadsheetApp.openById(BOOK_ID)); }
  function sheet(k){ var sh=book().getSheetByName(S[k]); if(!sh) throw Error(S[k]+'がありません。WKM_setupを実行してください。'); return sh; }
  function rows(k){ if(cache.frozenRows&&cache.frozenRows[k]) return cache.frozenRows[k]; var sh=sheet(k), n=sh.getLastRow(); if(n<2) return []; return sh.getRange(2,1,n-1,H[k].length).getValues(); }
  function safe(v){ if(typeof v==='string' && /^[=+@]/.test(v)) return "'"+v; return v===undefined||v===null?'':v; }
  function append(k,a){ var sh=sheet(k);if(sh.getLastRow()+1>sh.getMaxRows())sh.insertRowsAfter(sh.getMaxRows(),500); sh.getRange(sh.getLastRow()+1,1,1,H[k].length).setValues([a.map(safe)]); }
  function text(x){ return x===null||x===undefined?'':String(x).trim(); }
  function esc(x){ return text(x).replace(/\[/g,'［').replace(/\]/g,'］'); }
  function cellDate(v){ if(v instanceof Date) return Utilities.formatDate(v,TZ,'yyyy-MM-dd'); return text(v).replace(/\//g,'-'); }
  function iso(v){ var s=cellDate(v); if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||isNaN(Date.parse(s+'T12:00:00+09:00'))) throw Error('日付をyyyy-MM-ddで入力: '+s); var d=new Date(s+'T12:00:00+09:00'); if(Utilities.formatDate(d,TZ,'yyyy-MM-dd')!==s) throw Error('存在しない日付: '+s); return s; }
  function nowDay(){ return Utilities.formatDate(new Date(),TZ,'yyyy-MM-dd'); }
  function stamp(){ return Utilities.formatDate(new Date(),TZ,'yyyy-MM-dd HH:mm:ss'); }
  function plus(s,n){ var d=new Date(iso(s)+'T12:00:00+09:00'); d.setUTCDate(d.getUTCDate()+n); return Utilities.formatDate(d,TZ,'yyyy-MM-dd'); }
  function weekday(s){ return new Date(iso(s)+'T12:00:00+09:00').getUTCDay(); }
  function monday(s){ return plus(s,-((weekday(s)+6)%7)); }
  function month(v){ var s=cellDate(v); if(/^\d{4}-\d{2}-01$/.test(s))s=s.slice(0,7); if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(s))throw Error('対象月はyyyy-MM: '+s);return s; }
  function weekId(s){return 'W'+s.replace(/-/g,'');}
  function num(v){ if(v===null||v===undefined||typeof v==='boolean'||(typeof v==='string'&&!v.trim()))return null; var n=typeof v==='number'?v:Number(text(v)); return Number.isFinite(n)&&Number.isInteger(n)&&n>=0?n:null; }
  function sumKnown(a){ return a.some(function(x){return x===null;})?null:a.reduce(function(s,n){return s+n;},0); }
  function show(n){return n===null?'未入力':String(n);}
  function delta(t,a,down){ if(t===null||a===null)return '差は算出不可'; if(down)return a>t?'管理基準を'+(a-t)+'超過':'管理基準以内'; return a>=t?'達成'+(a>t?'（'+(a-t)+'超過）':''):'残り'+(t-a); }
  function lag(t,a,down){if(t===null||a===null)return '計画差不明';if(down)return a>t?'計画上限を'+(a-t)+'超過':'計画上限以内';return a<t?'計画比'+(t-a)+'不足':a===t?'計画通り':'計画比'+(a-t)+'先行';}
  function settings(){var c={}; rows('config').forEach(function(r){c[text(r[0])]=r[1] instanceof Date?cellDate(r[1]):text(r[1]);});return c;}
  function setConfig(k,v){var rs=rows('config'),i=rs.findIndex(function(r){return r[0]===k;});if(i<0)append('config',[k,v,'']);else sheet('config').getRange(i+2,2).setValue(safe(v));}
  function persons(){return rows('people').filter(function(r){return text(r[0]);}).map(function(r){return {name:text(r[0]),role:text(r[1]),id:text(r[2]),room:text(r[3]),enabled:r[4]===true||text(r[4])==='ON'};});}
  function activeStaff(){return persons().filter(function(p){return p.enabled&&p.role!==EXEC;});}
  function planRows(week){return rows('meetings').filter(function(r){return cellDate(r[0])===week;});}
  function actionList(r,week){var out=[];[5,7,9].forEach(function(i){if(text(r[i])){var due=iso(r[i+1]);if(due<week||due>plus(week,6))throw Error(text(r[1])+': 行動期限は対象週内に設定');out.push({body:text(r[i]),due:due,slot:(i-3)/2});}else if(text(r[i+1]))throw Error('行動なしの期限があります');});return out;}
  function targetWeek(){return iso(settings().PREVIEW_WEEK);}
  function lock(fn){var l=LockService.getScriptLock();if(!l.tryLock(5000))return;try{cache={};return fn();}finally{l.releaseLock();}}
  function apiToken(){var token=WKM_chatworkToken_();if(!token)throw Error('この実行アカウントではChatworkの鍵を読めません（予約の持ち主で動かす・WKM_keyStatusで確認）');return token;}
  function idOK(s){return /^[1-9]\d*$/.test(text(s));}
  function defaultRoom(c){return c.DEFAULT_ROOM_ID||props().getProperty('CHATWORK_ROOM_ID')||'';}
  function destination(p,kind,c){var room=kind==='MANAGER'?c.MANAGER_ROOM_ID:kind==='EXEC'?c.EXEC_ROOM_ID:(p.room||defaultRoom(c));return {id:p.id,room:room,name:p.name};}
  function checkDest(d){if(!idOK(d.room)||!idOK(d.id))throw Error(d.name+': Chatwork_ID/ルームIDを確認');}
  function ensureFormat(k){var sh=sheet(k),last=Math.max(2,sh.getLastRow()),w=H[k].length;sh.setFrozenRows(1);if(w>5)sh.setFrozenColumns(2);sh.setHiddenGridlines(true);sh.getRange(1,1,last,w).setFontFamily('Arial').setFontSize(10).setVerticalAlignment('top').setWrap(true);sh.getRange(1,1,1,w).setBackground('#1f4e78').setFontColor('#ffffff').setFontWeight('bold');sh.setRowHeight(1,44);sh.setColumnWidths(1,w,140);if(k==='config'){sh.setColumnWidth(1,210);sh.setColumnWidth(2,190);sh.setColumnWidth(3,620);}if(k==='meetings'){[4,5,6,8,10,12,15,16,18].forEach(function(c){sh.setColumnWidth(c,250);});}if(k==='logs'){sh.setColumnWidth(8,520);sh.setColumnWidth(9,260);sh.hideColumns(10);}if(k==='preview'){sh.setColumnWidth(5,650);sh.setColumnWidth(6,260);}if(k==='checks'){sh.setColumnWidth(4,480);sh.setColumnWidth(7,260);}if(k==='periods')sh.setColumnWidth(3,230);}
  function dropdown(k,col,values){var rule=SpreadsheetApp.newDataValidation().requireValueInList(values,true).setAllowInvalid(false).build();sheet(k).getRange(2,col,Math.max(sheet(k).getMaxRows()-1,1),1).setDataValidation(rule);}
  function monthsForWeek(w){var a=w.slice(0,7),b=plus(w,4).slice(0,7);return a===b?[a]:[a,b];}
  function metricData(p,name,includeCurrent){var sh=book().getSheetByName(p.sheet);if(!sh)throw Error('元シートなし: '+p.sheet);var expectedName=p.month.slice(0,4)+'.'+Number(p.month.slice(5))+'月週次';if(p.sheet!==expectedName)throw Error('Source month does not match source sheet: '+p.sheet);var data=sourceRange(sh,1,1,40,18).getValues();var c=3+3*(p.index-1);if(text(data[1][c])!==p.index+'週目標'||text(data[1][c+1])!==p.index+'週結果')throw Error(p.sheet+': 週番号と列見出しが不一致（5週目は別途追加）');var found=[],section='';data.forEach(function(r,i){var a=text(r[0]);if(METRICS.indexOf(a)>=0)section=a;else if(a==='今週の振り返り')section='';else if(a===name&&section){var before=[],plans=[];for(var j=0;j<p.index-1;j++){before.push(num(r[4+3*j]));plans.push(num(r[3+3*j]));}var actual=includeCurrent?sumKnown(before.concat([num(r[c+1])])):sumKnown(before);found.push({metric:section,down:section===METRICS[4],month:p.month,target:num(r[1]),before:sumKnown(before),priorPlan:sumKnown(plans),weekly:num(r[c]),weekActual:includeCurrent?num(r[c+1]):null,actual:actual,source:p.sheet+'!'+(i+1)});}});if(!found.length)throw Error(name+': 元シートに担当指標がありません');return found;}
  function logRows(){return rows('logs');}
  function findLog(key){var a=logRows();for(var i=a.length-1;i>=0;i--)if(a[i][0]===key)return {row:i+2,data:a[i]};return null;}
  function log(key,kind,name,room,status,remote,body,info,json){append('logs',[key,stamp(),kind,name,room,status,remote,body,info,json?JSON.stringify(json):'']);}
  function eventLog(key,msg){if(!findLog(key))log(key,'SYSTEM','','','NOTICE','',msg,'',null);}
  function checkFor(w,name){var r=rows('checks').find(function(r){return cellDate(r[0])===w&&r[1]===name;});return r||[w,name,UNKNOWN,'','','','',''];}
  function ensureCheck(w,name){if(!rows('checks').some(function(r){return cellDate(r[0])===w&&r[1]===name;}))append('checks',[w,name,UNKNOWN,'','','','','']);}
  function wedBody(s,p){return ['【途中振り返り：進捗確認】',periodLabel(s.periods[0]),p.metrics.filter(function(m){return !m.down;}).map(function(m){return m.metric+' 期間目標: '+show(m.weekly);}).join('\n'),'','この通知に「返信」で状態を教えてください。','順調 / 要調整 / 要支援','要調整は変える行動、要支援は困り事と希望期限を一言。','直接書く場合: P'+s.week.replace(/-/g,'')+' 順調','※目標は管理期間全体で一つ。未返信は未確認です。'].join('\n');}
  function dashboardText(){var c=settings();if(c.DASHBOARD!=='ON')return '月末稼働見込: 連携未確認（DASHBOARD=OFF）';var sh=book().getSheetByName('月別ダッシュボード');if(!sh)return '見込取得不可';var m=cellDate(sh.getRange('B3').getValue()).slice(0,7),date=cellDate(sh.getRange('L3').getValue()),v=num(sh.getRange('H5').getValue());if(m!==nowDay().slice(0,7)||!date||date>nowDay())return '月末稼働見込: 対象月・判定基準日が不整合のため表示保留';var result='参考：'+m+'月末稼働見込 '+show(v)+'（ダッシュボードH5、判定基準 '+date+'）';if(c.STAFF_TARGET_CELL&&c.STAFF_TARGET_MONTH===m){var t=num(book().getRange(c.STAFF_TARGET_CELL).getValue());result+=' / 目標'+show(t)+' / '+delta(t,v,false);}else result+=' / 稼働目標の同月設定なし';return result+'\n※既存表の開始日・有効退職日に基づく参考値。決定数を稼働数に読み替ていません。';}
  // Read calls are side-effect free. Secret token and API response bodies are
  // never written to sheet/log; errors expose only the status and safe path.
  function api(path,method,payload){if(!/^\/rooms\/\d+(\/(members|messages|tasks)(\/\d+)?)?(\?force=1)?$/.test(path)&&path!=='/me')throw Error('Unexpected API path');var opt={method:method||'get',headers:{'X-ChatWorkToken':apiToken()},muteHttpExceptions:true};if(payload){opt.contentType='application/x-www-form-urlencoded';opt.payload=Object.keys(payload).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(payload[k]);}).join('&');}var response=UrlFetchApp.fetch('https://api.chatwork.com/v2'+path,opt),code=response.getResponseCode();if(code===204)return {code:code,data:[]};if(code<200||code>=300){var e=Error('Chatwork HTTP '+code+' '+path);e.http=code;throw e;}return {code:code,data:JSON.parse(response.getContentText()||'{}')};}
  function postOnce(key,kind,d,body,task){checkDest(d);var existing=findLog(key);if(existing&&existing.data[5]!=='RETRY_APPROVED')return existing.data[5]==='SENT'?text(existing.data[6]):null;
    // Write intent BEFORE calling a non-idempotent API. A timeout is ambiguous;
    // do not blindly retry it. An administrator must confirm in Chatwork first.
    if((cache.postCount||0)>=35)return null;cache.postCount=(cache.postCount||0)+1;
    var payload=task?(task.due?{body:body,to_ids:d.id,limit:Math.floor(new Date(task.due+'T23:59:59+09:00').getTime()/1000),limit_type:'date'}:{body:body,to_ids:d.id,limit_type:'none'}):{body:'[To:'+d.id+'] '+esc(d.name)+'さん\n'+body};
    if(payload.body.length>60000)throw Error('Message too long');
    log(key,kind,d.name,d.room,'SENDING','',body,'',null);var row=sheet('logs').getLastRow();SpreadsheetApp.flush();
    // More conservative than Chatwork's per-room burst limit; shared projects
    // may still get 429, which is held for a later scheduled retry.
    Utilities.sleep(1300);
    var ret;
    try{ret=api('/rooms/'+d.room+(task?'/tasks':'/messages'),'post',payload);}catch(e){var state=e.http===429?'RETRY_APPROVED':(e.http>=400&&e.http<500?'FAILED':'UNKNOWN');sheet('logs').getRange(row,6).setValue(state);sheet('logs').getRange(row,9).setValue(safe(e.http?'HTTP '+e.http:'送信成否不明。実際のChatworkを確認。'));if(e.http===401||e.http===403)throw e;return null;}
    var remote=task?(ret.data.task_ids||[])[0]:ret.data.message_id;
    if(!remote){sheet('logs').getRange(row,6).setValue('UNKNOWN');sheet('logs').getRange(row,9).setValue('HTTP success; remote id missing. Verify manually.');return null;}
    sheet('logs').getRange(row,6,1,2).setValues([['SENT',String(remote)]]);if(task)sheet('logs').getRange(row,9).setValue('open');return String(remote);
  }
  function verifyConnection(){var c=settings(),pp=persons().filter(function(p){return p.enabled;}),ds=[];if(!pp.some(function(p){return p.role===MANAGER;})||!pp.some(function(p){return p.role===EXEC;}))throw Error('有効な部長と社長の設定が必要');var ids={};pp.forEach(function(p){if(ids[p.id])throw Error('Chatwork_IDが重複: '+p.name);ids[p.id]=true;if(p.role!==EXEC)ds.push(destination(p,'STAFF',c));if(p.role===MANAGER)ds.push(destination(p,'MANAGER',c));if(p.role===EXEC)ds.push(destination(p,'EXEC',c));});var mc={};ds.forEach(function(d){checkDest(d);if(!mc[d.room])mc[d.room]=api('/rooms/'+d.room+'/members').data;if(!Array.isArray(mc[d.room])||!mc[d.room].some(function(m){return String(m.account_id)===d.id;}))throw Error(d.name+': 指定ルームに担当者がいません');});api('/me');return ds;}
  function routeSignature(){var c=settings();return JSON.stringify({common:defaultRoom(c),manager:c.MANAGER_ROOM_ID,executive:c.EXEC_ROOM_ID,people:persons().map(function(p){return [p.name,p.role,p.id,p.room,p.enabled];})});}
  function listMembers(){return lock(function(){var c=settings(),ids=[defaultRoom(c),c.MANAGER_ROOM_ID,c.EXEC_ROOM_ID].concat(persons().map(function(p){return p.room;})).filter(function(r,i,a){return idOK(r)&&a.indexOf(r)===i;});if(!ids.length)throw Error('DEFAULT_ROOM_IDにルームIDを入力');var output=[];ids.forEach(function(room){var members=api('/rooms/'+room+'/members').data;members.forEach(function(m){output.push([stamp(),'MEMBER',text(m.name),room,'Chatwork_ID: '+String(m.account_id),'本人と確認して担当者タブへ転記。名前から自動確定はしません']);});});var sh=sheet('preview');if(sh.getLastRow()>1)sh.getRange(2,1,sh.getLastRow()-1,6).clearContent();if(output.length)sh.getRange(2,1,output.length,6).setValues(output.map(function(r){return r.map(safe);}));return 'Members listed in preview. No posts.';});}
  function connectionCheck(){return lock(function(){var ds=verifyConnection();eventLog('CONNECTION|'+stamp(),'参加メンバー確認済。実際の投稿テストは行っていません');return 'Membership/authentication checked: '+ds.length+' destinations. No posts.';});}
  function validTime(t){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))throw Error('Time must be HH:mm: '+t);return Number(t.slice(0,2))*60+Number(t.slice(3));}
  function holidays(c){if(!c.HOLIDAYS)return [];return c.HOLIDAYS.split(/[\s,、]+/).filter(Boolean).map(iso);}
  function business(d,hol){return weekday(d)>0&&weekday(d)<6&&hol.indexOf(d)<0;}
  function eventDay(w,event,hol){var d=plus(w,event==='MON'?0:event==='WED'?2:4),dir=event==='FRI'?-1:1;while(d>=w&&d<=plus(w,4)){if(business(d,hol))return d;d=plus(d,dir);}return null;}
  function due(w,event,day,mins,c){var d=eventDay(w,event,holidays(c)),t=validTime(c[event==='MON'?'MONDAY_TIME':event==='WED'?'WED_TIME':'FRIDAY_TIME']);return d===day&&mins>=t&&mins<t+120;}
  function stop(){return lock(function(){props().deleteProperty('WKM_ACTIVE');ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='WKM_tick';}).forEach(function(t){ScriptApp.deleteTrigger(t);});if(book().getSheetByName(S.config))setConfig('STATUS','停止');return 'Stopped. Existing non-WKM triggers unchanged.';});}
  function compareId(a,b){a=String(a);b=String(b);return a.length!==b.length?a.length-b.length:a<b?-1:a>b?1:0;}
  function parseReply(msg,w,p,promptId,room,end){if(String((msg.account||{}).account_id)!==p.id)return null;var raw=text(msg.body);var noQuote=raw.replace(/\[qt\][\s\S]*?\[\/qt\]/g,'');var linked=promptId&&new RegExp('\\[rp\\s+[^\\]]*to='+room+'-'+promptId+'\\]').test(noQuote);var clean=noQuote.replace(/\[(?:rp[^\]]*|To:\d+)\][^\n]*/g,function(part){var after=part.replace(/^\[[^\]]*\]/,'').trim();return STATUSES.some(function(st){return after.indexOf(st)===0;})||after.indexOf(('P'+w.replace(/-/g,'')))===0?after:'';}).trim();var tagged=new RegExp('^'+'P'+w.replace(/-/g,'')+'(?:\\s|:|：)').test(clean);if(!linked&&!tagged)return null;if(tagged)clean=clean.replace(new RegExp('^'+('P'+w.replace(/-/g,''))+'(?:\\s|:|：)+'),'');var status=STATUSES.find(function(s){if(clean.indexOf(s)!==0)return false;var tail=clean.slice(s.length);return !tail||/^[\s。:：、]/.test(tail)||/^です(?:[\s。!！]|$)/.test(tail);});if(!status)return null;var ts=Number(msg.send_time||0);if(ts<new Date(w+'T00:00:00+09:00').getTime()/1000||ts>=new Date(plus(end||plus(w,6),1)+'T00:00:00+09:00').getTime()/1000)return null;return {status:status,detail:clean,id:String(msg.message_id),time:ts,update:Number(msg.update_time||msg.send_time||0)};}
  function poll(s,allowPost){var c=settings(),groups={};s.people.forEach(function(x){var p=persons().find(function(y){return y.enabled&&y.name===x.name;});if(!p)return;var d=destination(p,'STAFF',c);checkDest(d);if(!groups[d.room])groups[d.room]=[];groups[d.room].push(p);});Object.keys(groups).forEach(function(room){var list=api('/rooms/'+room+'/messages?force=1').data;if(!Array.isArray(list))throw Error('Unexpected messages response');list.sort(function(a,b){return compareId(a.message_id,b.message_id);});var pk='WKM_CURSOR_'+room,last=props().getProperty(pk);var gap=list.length>=100&&(!last||compareId(list[0].message_id,last)>0);if(list.length)props().setProperty(pk,String(list[list.length-1].message_id));groups[room].forEach(function(p){ensureCheck(s.week,p.name);var idx=rows('checks').findIndex(function(r){return cellDate(r[0])===s.week&&r[1]===p.name;})+2;var current=sheet('checks').getRange(idx,1,1,8).getValues()[0];if(gap){sheet('checks').getRange(idx,7).setValue('取得上限100件に達し、未取得の可能性あり。原文を手動確認');eventLog('GAP|'+s.week+'|'+room,'返信取得漏れの可能性。ルーム '+room);}if(text(current[7])==='手動')return;var prompt=latestPrompt(s.week,p.name);if(!prompt)return;var promptId=prompt.id;var parsed=list.map(function(m){var since=prompt.stamp instanceof Date?prompt.stamp.getTime()/1000:Date.parse(text(prompt.stamp).replace(' ','T')+'+09:00')/1000;if(Number(m.send_time||0)<since)return null;return parseReply(m,s.week,p,promptId,room,s.periods[0].end);}).filter(Boolean);if(!parsed.length)return;parsed.sort(function(a,b){return a.update-b.update||compareId(a.id,b.id);});var rr=parsed[parsed.length-1];var currentDate=current[4] instanceof Date?current[4].getTime()/1000:Date.parse(text(current[4]).replace(' ','T')+'+09:00')/1000;if(currentDate&&rr.update<currentDate)return;sheet('checks').getRange(idx,3,1,4).setValues([[rr.status,safe(rr.detail),Utilities.formatDate(new Date(rr.update*1000),TZ,'yyyy-MM-dd HH:mm:ss'),rr.id]]);if(allowPost&&rr.status===STATUSES[2])supportAlert(s,p,rr);});});}
  function refreshTasks(s){var latest={};logRows().forEach(function(r,i){if(r[2]==='TASK'&&r[5]==='SENT'&&text(r[0]).indexOf('TASK4|'+s.week+'|')===0)latest[r[0]]={r:r,i:i};});Object.keys(latest).forEach(function(k){var x=latest[k],r=x.r;try{var task=api('/rooms/'+r[4]+'/tasks/'+r[6]).data;sheet('logs').getRange(x.i+2,9).setValue(task.status==='done'?'done':task.status==='open'?'open':UNKNOWN);}catch(e){sheet('logs').getRange(x.i+2,9).setValue(e.http===404?'削除済み（完了とは別）':'取得失敗');}});}
  function refreshReplies(){return lock(function(){var q=periods(targetWeek())[0],s=getSnapshot(q.week);if(!s)throw Error('計画保存が必要');poll(s,false);refreshTasks(s);console.log(NO_POST);return 'Replies/tasks read';});}
  // v1.1.0: monthly worksheets are the only operational input source.
  var CONTROL_TITLE='週次通知（月別入力）';
  var RUNNING='稼働（v1.4.2）';
  var REVIEW='今週の振り返り';
  var NO_POST='Chatworkへの投稿は行っていません。';
  var MONTH_NOTE='※指定した営業管理期間の集計です。稼働・入退社の日付集計とは区別します。';
  function columnName(n){var s='';while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;}
  function sourceGrid(name){if(!cache.sourceGrids)cache.sourceGrids={};if(!cache.sourceGrids[name]){var sh=book().getSheetByName(name);if(!sh)throw Error('Source missing: '+name);cache.sourceGrids[name]=sourceRange(sh,1,1,36,18).getValues();}return cache.sourceGrids[name];}
  function calendarEntries(){
    if(cache.calendar)return cache.calendar;
    var all=[];
    book().getSheets().forEach(function(sh){
      var m=/^(\d{4})\.(\d{1,2})月週次$/.exec(sh.getName());
      if(!m||sourceRange(sh,'A38').getValue()!==CONTROL_TITLE)return;
      var a=sourceRange(sh,39,1,9,18).getValues();
      for(var n=1;n<=5;n++){
        var c=3+3*(n-1);if(!text(a[0][c]))continue;
        var start=iso(a[0][c]),end=text(a[8][c])?iso(a[8][c]):plus(monday(start),4);
        if(end<start||Date.parse(end)-Date.parse(start)>30*86400000)throw Error(sourceRef(sh.getName(),c+1,47)+': 終了日を確認（1～31日の範囲）');
        all.push({month:m[1]+'-'+('0'+m[2]).slice(-2),sheet:sh.getName(),index:n,col:c+1,week:start,end:end,approved:a[2][c]===true,resultsApproved:a[3][c]===true});
      }
    });
    all.sort(function(a,b){return a.week.localeCompare(b.week);});
    for(var i=1;i<all.length;i++)if(all[i].week<=all[i-1].end)throw Error('管理期間が重複: '+periodLabel(all[i-1])+' / '+periodLabel(all[i]));
    cache.calendar=all;return all;
  }
  function periods(day){
    day=iso(day);var a=calendarEntries().filter(function(p){return p.week<=day&&p.end>=day;});
    if(a.length!==1)throw Error(day+': 月別シートの期間開始日・終了日に該当する管理期間がありません。');
    return a;
  }
  function previousPeriod(p){
    if(!p)return null;
    if(p.index>1){
      var same=calendarEntries().filter(function(q){return q.sheet===p.sheet&&q.index===p.index-1;});
      return same[0]||{month:p.month,sheet:p.sheet,index:p.index-1,col:p.col-3,week:plus(monday(p.week),-7),end:plus(monday(p.week),-3)};
    }
    var before=calendarEntries().filter(function(q){return q.end<p.week;});return before.length?before[before.length-1]:null;
  }
  function samePeriod(a,b){return !!a&&!!b&&a.sheet===b.sheet&&a.index===b.index&&a.week===b.week&&a.end===b.end;}
  function periodLabel(p){return p.month+'管理分・第'+p.index+'週 <'+p.week+' - '+p.end+'>';}
  function feedback(p,name){
    if(!p)return '';var data=sourceGrid(p.sheet),at=data.findIndex(function(r){return text(r[0])===REVIEW;});
    if(at<0)return '';var found=data.slice(at+1).filter(function(r){return text(r[0])===name;});
    if(found.length>1)throw Error(p.sheet+': 振り返り行が重複 '+name);
    return found.length?text(found[0][5+3*(p.index-1)]):'';
  }
  function metadataTags(s){
    var out={},keys=['支援','支援担当','支援期限','支援対応','支援完了ID','社長判断','判断期限','実施','理由'];
    String(s||'').split(/\r?\n/).forEach(function(line){var m=/^\s*[\[【]([^\]】]+)[\]】]\s*[:：]?\s*(.*)$/.exec(line);if(m&&keys.indexOf(m[1])>=0)out[m[1]]=m[2].trim();});return out;
  }
  function parseDeadline(body,w,hol,end){
    end=end||plus(w,6);var norm=String(body).replace(/[０-９]/g,function(c){return String(c.charCodeAt(0)-0xff10);}).replace(/／/g,'/'),found=[],dates=[],bad=false,m;
    var re=/(?:期限\s*[:：]?\s*)((?:\d{4}[\/-])?\d{1,2}[\/-]\d{1,2})|((?:\d{4}[\/-])?\d{1,2}[\/-]\d{1,2})(?:\s*[\(（][^\)）]*[\)）])?\s*(?:まで|〆|締切)/g;
    while((m=re.exec(norm))!==null)found.push(m[1]||m[2]);
    re=/(月|火|水|木|金|土|日)曜(?:日)?(?:午前|午後)?\s*まで/g;
    while((m=re.exec(norm))!==null){
      var target='日月火水木金土'.indexOf(m[1]),candidate=[];
      for(var d=w;d<=end;d=plus(d,1))if(weekday(d)===target)candidate.push(d);
      if(candidate.length!==1)bad=true;else found.push(candidate[0]);
    }
    found.forEach(function(raw){try{
      var a=raw.replace(/\//g,'-').split('-'),d;
      if(a.length===3)d=iso(a[0]+'-'+('0'+a[1]).slice(-2)+'-'+('0'+a[2]).slice(-2));
      else{var y=Number(w.slice(0,4)),cand=[y-1,y,y+1].map(function(yr){try{return iso(yr+'-'+('0'+a[0]).slice(-2)+'-'+('0'+a[1]).slice(-2));}catch(e){return null;}}).filter(Boolean);cand.sort(function(x,z){return Math.abs(Date.parse(x)-Date.parse(w))-Math.abs(Date.parse(z)-Date.parse(w));});d=cand[0];if(!d)throw Error('invalid');}
      if(dates.indexOf(d)<0)dates.push(d);
    }catch(e){bad=true;}});
    if(bad||dates.length>1)return {due:null,defaultDue:false,warning:'期限を一つに確定できません。日付で記入してください。'};
    if(dates.length){if(dates[0]<w||dates[0]>end)return {due:null,defaultDue:false,warning:'期限が管理期間外です。自動変更しません。'};return {due:dates[0],defaultDue:false,warning:''};}
    if(/期限|まで|〆|締切/.test(norm))return {due:null,defaultDue:false,warning:'期限の記述を確認してください。'};
    if(/今週中/.test(norm)&&end>plus(monday(w),6))return {due:null,defaultDue:false,warning:'「今週中」は複数週のため日付確認が必要です。'};
    var days=periodBusinessDays({week:w,end:end},hol||[]);return {due:days.length?days[days.length-1]:null,defaultDue:true,warning:days.length?'':'対象期間に営業日がありません。'};
  }
  function collectActions(p,name){
    var prev=previousPeriod(p),out={items:[],warnings:[],source:''};
    if(!prev){out.warnings.push('前の管理期間の行動取得元が未設定です。');return out;}
    var c=5+3*(prev.index-1),section='',hol=holidays(settings());out.source=prev.sheet+'!'+columnName(c+1);
    sourceGrid(prev.sheet).forEach(function(r,i){var a=text(r[0]);if(METRICS.indexOf(a)>=0)section=a;else if(a===REVIEW)section='';else if(a===name&&section&&text(r[c])){
      var body=text(r[c]),d=parseDeadline(body,p.week,hol,p.end),ref=prev.sheet+'!'+columnName(c+1)+(i+1);
      out.items.push({body:body,metric:section,due:d.due,defaultDue:d.defaultDue,source:ref,slot:ref});if(d.warning)out.warnings.push(visibleSource(ref)+': '+d.warning);
    }});return out;
  }
  function planFor(w,name){
    var p=periods(w)[0],before=feedback(previousPeriod(p),name),current=feedback(p,name),tags=metadataTags(before+'\n'+current),r=Array(20).fill('');
    r[0]=w;r[1]=name;r[2]=p.approved?CONFIRM:'下書き';r[3]=tags['実施']||UNKNOWN;r[4]=before;
    r[11]=tags['支援']||'';r[12]=tags['支援担当']||'';r[13]=tags['支援期限']||'';r[14]=tags['支援対応']||'';
    r[15]=tags['社長判断']||'';r[16]=tags['判断期限']||'';r[17]=current;r[18]=p.resultsApproved?CONFIRM:UNKNOWN;
    var check=checkFor(w,name),done=metadataTags(current)['支援完了ID'];r[19]=done&&String(done)===String(check[5])?'完了':UNKNOWN;
    return r;
  }
  function snapshot(day,strict){
    var ps=periods(day),p=ps[0],prev=previousPeriod(p),s={schema:4,week:p.week,cutoff:prev?prev.end:plus(p.week,-1),captured:stamp(),version:VERSION,periods:ps,people:[],warnings:[],blocking:[]};
    if(!p.approved)s.blocking.push(sourceRef(p.sheet,p.col,41)+': 「通知内容を確認済」にチェックが必要です。');
    activeStaff().forEach(function(person){
      var ms=[],r=planFor(p.week,person.name),actions=collectActions(p,person.name),warn=actions.warnings.slice();
      try{ms=metricData(p,person.name,false);}catch(e){s.blocking.push(String(e.message));}
      ms.forEach(function(m){var row=m.source.split('!').pop();if(m.target===null)warn.push(sourceRef(p.sheet,2,Number(row))+': '+person.name+' '+m.metric+' 月目標未入力');if(m.weekly===null)warn.push(sourceRef(p.sheet,p.col,Number(row))+': '+person.name+' '+m.metric+' 期間目標未入力');if(m.before===null)warn.push(person.name+' '+m.metric+': 前期間までの結果に空欄あり。実績・差は未確定です。');});
      if(!actions.items.length)warn.push(person.name+': 行動未入力（自動で作成しません）');
      s.people.push({name:person.name,metrics:ms,actions:actions.items,actionSource:actions.source,priorAction:r[3],reason:r[4],support:r[11],supportOwner:r[12],supportDue:r[13],decision:r[15],decisionDue:r[16],warnings:warn});s.warnings=s.warnings.concat(warn);
    });
    if(!s.people.length)s.blocking.push('有効な担当者がいません。');
    if(legacyPosts(p))s.blocking.push('旧版の投稿履歴が重なる期間です。重複送信防止のため管理者が原文を確認してください。');
    s.hash=planHash(s);if(strict&&s.blocking.length)throw Error(s.blocking.join('\n'));return s;
  }
  function planHash(s){var data={schema:4,week:s.week,periods:s.periods.map(function(p){return {month:p.month,sheet:p.sheet,index:p.index,week:p.week,end:p.end};}),people:s.people};return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(data),Utilities.Charset.UTF_8).map(function(v){return ('0'+((v+256)%256).toString(16)).slice(-2);}).join('');}
  function getSnapshot(w){var row=findLog('SNAP4|'+w);if(!row||row.data[5]!=='CONFIRMED')return null;var s=JSON.parse(row.data[9]);return s.schema===4?s:null;}
  function saveSnapshot(s){var old=getSnapshot(s.week);if(old&&old.hash===s.hash)return;var json=JSON.stringify(s);if(json.length>45000)throw Error('通知計画が長すぎます。');log('SNAP4|'+s.week,'SNAPSHOT','','','CONFIRMED','','管理期間ごとの目標・行動を保存','',s);}
  function planLocked(w){return logRows().some(function(r){return /^(?:OPEN4|MON4|WED4|FRI4|CLOSE4|TASK4|MEETING5)\|/.test(text(r[0]))&&text(r[0]).split('|')[1]===w;});}
  function actionText(a){return a.map(function(x,i){return (i+1)+'. '+esc(x.metric||'')+': '+esc(x.body)+'\n   期限: '+(x.due||'要確認')+(x.defaultDue?'（標準期限：管理期間内）':'')+' / '+visibleSource(x.source);}).join('\n')||'行動未入力';}
  function mondayBody(s,p,continuing){
    var q=s.periods[0],a=[continuing?'【週初め：同じ管理期間の継続確認】':'【管理期間開始：月目標と行動】',periodLabel(q),'取得: '+stamp(),'期間目標はこの期間全体で一回だけ計上します。',''];
    var live=metricData(q,p.name,true);
    p.metrics.forEach(function(m){var l=live.find(function(x){return x.metric===m.metric;})||m;
      a.push(m.metric+': '+(m.down?'月管理基準':'月目標')+show(m.target)+' / 期間開始前実績'+show(m.before),
        '  期間'+(m.down?'上限':'目標')+show(m.weekly)+' / 期間内入力累計'+show(l.weekActual)+' / '+delta(m.weekly,l.weekActual,m.down),
        '  月実績（入力値）'+show(l.actual)+' / '+delta(m.target,l.actual,m.down));
    });
    a.push('','■ この管理期間の行動',actionText(p.actions));
    if(p.reason)a.push('','■ 直前期間の振り返り（原文）',esc(p.reason));
    if(p.warnings.length)a.push('','■ 確認事項',p.warnings.map(esc).join('\n'));
    a.push('','結果欄は期間開始からの累計を入力します。差分の追加入力はしません。',
      '未入力は0に変換しません。入力値は取得時点の参考値です。',MONTH_NOTE);return a.join('\n');
  }
  function currentResult(s,p){var q=periods(s.week)[0],r=planFor(s.week,p.name);if(!samePeriod(q,s.periods[0]))throw Error('保存時と期間の対応が異なります。');return {confirmed:q.resultsApproved&&nowDay()>=q.end,reason:nowDay()<q.end?'管理期間の途中経過です。':q.resultsApproved?'結果確認済みの期間集計です。':'結果未確認（「結果を確認済」欄で確認）',metrics:metricData(q,p.name,true),plan:r};}
  function fridayBody(s,p){var res=currentResult(s,p),a=['【行動と成果の確認】',periodLabel(s.periods[0]),'取得: '+stamp(),res.confirmed?'結果確認済':'途中経過・未確認の入力値（確定実績ではありません）','■ 行動の完了状況',taskState(s.week,p.name)];
    res.metrics.forEach(function(m){var f=p.metrics.find(function(x){return x.metric===m.metric;});if(!f)return;a.push(m.metric+': 保存時期間目標'+show(f.weekly)+' / 期間内累計'+show(m.weekActual)+' / '+lag(f.weekly,m.weekActual,m.down),'  月入力累計'+show(m.actual)+' / '+delta(f.target,m.actual,m.down));if(f.weekly!==m.weekly||f.target!==m.target)a.push('※元表の目標に変更あり。比較は通知計画保存時の数値。');});
    a.push('',res.reason,'■ '+REVIEW,esc(res.plan[17]||'未入力'),'','期間の途中で週が変わっても、目標と結果を二重に加算しません。',MONTH_NOTE);return a.join('\n');}
  function summaryBody(s,kind,stage){
    var q=s.periods[0],a=['【'+(kind==='EXEC'?'前田さん向け週次要約':'部長向け進捗・支援確認')+'】',periodLabel(q),stage+' / '+stamp(),'数字は取得時点の入力累計です。未入力は0にしません。'],totals={},decisions=[],needs=[];
    var confirmed=q.resultsApproved&&nowDay()>=q.end;
    a.push(confirmed?'結果確認済':'途中経過・結果未確認');
    s.people.forEach(function(p){var r=planFor(s.week,p.name),st=checkFor(s.week,p.name),live=metricData(q,p.name,true);
      live.forEach(function(m){var f=p.metrics.find(function(x){return x.metric===m.metric;});if(!f)return;var t=totals[m.metric]||(totals[m.metric]={down:m.down,mt:[],ma:[],pt:[],pa:[]});t.mt.push(f.target);t.ma.push(m.actual);t.pt.push(f.weekly);t.pa.push(m.weekActual);});
      if(kind==='MANAGER'){
        a.push('','■ '+esc(p.name)+' / '+esc(st[2]||UNKNOWN),taskState(s.week,p.name));
        if(st[3])a.push('返信: '+esc(st[3]));if(st[6])a.push(esc(st[6]));
        if(r[4])a.push('直前期間振り返り: '+esc(r[4]));
        if(p.warnings.length)a.push(p.warnings.map(esc).join('\n'));
      }
      if(st[2]===STATUSES[2]&&r[19]!=='完了')needs.push(p.name);
      if(r[11]||st[2]===STATUSES[2])a.push('支援 ('+esc(p.name)+'): '+esc(r[11]||st[3]||UNKNOWN)+' / 担当: '+esc(r[12]||UNKNOWN)+' / 期限: '+esc(r[13]||UNKNOWN)+' / '+esc(r[14]||UNKNOWN));
      if(r[15])decisions.push(esc(p.name)+': '+esc(r[15])+' / 期限: '+esc(r[16]||UNKNOWN));
    });
    a.push('','■ チーム数値（有効担当者の合計）');
    Object.keys(totals).forEach(function(k){var t=totals[k],g=sumKnown(t.mt),v=sumKnown(t.ma),pg=sumKnown(t.pt),pv=sumKnown(t.pa);a.push(k+': 月入力累計'+show(v)+' / 月'+(t.down?'管理基準':'目標')+show(g)+' / '+delta(g,v,t.down),'  期間内累計'+show(pv)+' / 期間'+(t.down?'上限':'目標')+show(pg)+' / '+delta(pg,pv,t.down));});
    var team=feedback(stage==='FRI'?q:previousPeriod(q),'チーム全体');if(team)a.push('','■ チーム全体',esc(team));
    if(kind==='EXEC'){a.push('',decisions.length?'社長判断依頼\n'+decisions.join('\n'):'社長判断依頼: 記録なし（不要と自動判断したものではありません）','未解消の要支援: '+(needs.join(', ')||'0'));if(settings().DASHBOARD==='ON')a.push('',dashboardText());}
    a.push('',MONTH_NOTE);return a.join('\n');
  }
  function routeIssues(){
    var c=settings(),pp=persons().filter(function(p){return p.enabled;}),out=[],ids={};
    if(!WKM_chatworkToken_())out.push('Chatworkの鍵: この実行アカウントでは読めません（予約の持ち主で動かしてください・WKM_keyStatusで確認）。');
    if(!pp.some(function(p){return p.role===MANAGER;}))out.push('有効な部長が未設定です。');if(!pp.some(function(p){return p.role===EXEC;}))out.push('有効な社長が未設定です。');
    pp.forEach(function(p){
      if(!idOK(p.id))out.push(p.name+': Chatwork_ID 未設定');else{if(ids[p.id])out.push(p.name+': Chatwork_ID 重複');ids[p.id]=true;}
      if([STAFF,MANAGER,EXEC].indexOf(p.role)<0)out.push(p.name+': 役割を確認');
      var kinds=p.role===MANAGER?['STAFF','MANAGER']:p.role===EXEC?['EXEC']:['STAFF'];kinds.forEach(function(k){if(!idOK(destination(p,k,c).room))out.push(p.name+' / '+k+': ルームID 未設定');});
    });return out;
  }
  function writePreviewRows(out){var sh=sheet('preview');if(sh.getLastRow()>1)sh.getRange(2,1,sh.getLastRow()-1,6).clearContent();if(out.length)sh.getRange(2,1,out.length,6).setValues(out.map(function(r){return r.map(safe);}));ensureFormat('preview');if(out.length)sh.autoResizeRows(2,out.length);}
  function writeProblems(issues){writePreviewRows(issues.filter(function(x,i,a){return a.indexOf(x)===i;}).map(function(x){return [stamp(),'CHECK','','',x,NO_POST];}));}
  function writePreview(s){
    var out=[],c=settings(),issues=s.blocking.concat(s.warnings,routeIssues(),midIssues(s.periods[0]));periodEvents(s.periods[0],c).forEach(function(e){out.push([stamp(),'SCHEDULE','',e.date+' '+('0'+Math.floor(eventMinutes(e,c)/60)).slice(-2)+':'+('0'+eventMinutes(e,c)%60).slice(-2),e.type+' / '+periodLabel(s.periods[0]),NO_POST]);});
    issues.filter(function(x,i,a){return a.indexOf(x)===i;}).forEach(function(x){out.push([stamp(),'CHECK','','',x,NO_POST]);});
    s.people.forEach(function(p){var who=persons().find(function(x){return x.name===p.name;}),d=destination(who,'STAFF',c);[['MON',mondayBody(s,p)],['WED',wedBody(s,p)],['FRI',fridayBody(s,p)]].filter(function(x){return x[0]!=='FRI'||!meetingMode(c);}).forEach(function(x){out.push([stamp(),x[0],p.name,d.room||'未設定',x[1],'プレビューのみ。'+NO_POST]);});});
    [['MANAGER',MANAGER],['EXEC',EXEC]].forEach(function(k){persons().filter(function(p){return p.enabled&&p.role===k[1];}).forEach(function(p){out.push([stamp(),k[0],p.name,destination(p,k[0],c).room||'未設定',summaryBody(s,k[0],'MON'),NO_POST]);});});
    if(meetingMode(c))out=out.concat(meetingPreview(s));writeSchedule();writePreviewRows(out);var q=s.periods[0];sourceRange(book().getSheetByName(q.sheet),44,q.col).setValue(s.blocking.length?'通知の確認が必要です。\n詳細は通知プレビュー':s.warnings.length?'確認事項 '+s.warnings.length+'件\n詳細は通知プレビュー':'確認事項なし');
    props().setProperty('WKM_PREVIEW_HASH',s.week+'|'+s.hash);return out;
  }
  function preview(){return lock(function(){try{var q=periods(targetWeek())[0],s=planLocked(q.week)?getSnapshot(q.week):snapshot(q.week,false);if(!s)throw Error('保存計画を確認');writePreview(s);console.log('通知プレビューと確認事項を作成しました。');console.log(NO_POST);return 'Preview generated';}catch(e){writeProblems([String(e.message)]);console.log('確認が必要: '+e.message);console.log(NO_POST);return 'HOLD';}});}
  function freezePlan(){return lock(function(){try{var s=snapshot(targetWeek(),false);writePreview(s);if(s.blocking.length){console.log(s.blocking.join('\n'));return 'HOLD';}if(planLocked(s.week)){console.log('送信開始後の計画は上書きしません。');return 'HOLD';}saveSnapshot(s);console.log(NO_POST);return 'Plan saved';}catch(e){writeProblems([String(e.message)]);console.log(e.message);return 'HOLD';}});}
  function prepare(w,select){iso(w);if(select!==false)setConfig('PREVIEW_WEEK',w);var q=calendarEntries().find(function(p){return p.week<=w&&p.end>=w;});if(q)activeStaff().forEach(function(p){ensureCheck(q.week,p.name);});}
  function prepareNextWeek(){return lock(function(){var mondayNext=plus(monday(nowDay()),7),next=calendarEntries().find(function(p){return p.end>=mondayNext;});if(!next)throw Error('次の管理期間が未設定です');var d=next.week>mondayNext?next.week:mondayNext;prepare(d);console.log('確認対象: '+periodLabel(next));console.log(NO_POST);return d;});}
  function updateActionSourceLabels(){calendarEntries().forEach(function(p){var prev=previousPeriod(p);sourceRange(book().getSheetByName(p.sheet),43,p.col).setValue(prev?prev.sheet+'!'+columnName(6+3*(prev.index-1)):'前週未設定');});}
  function setup(){return lock(function(){
    ['config','people','checks','logs','preview'].forEach(function(k){var sh=book().getSheetByName(S[k]);if(!sh){sh=book().insertSheet(S[k]);sh.getRange(1,1,1,H[k].length).setValues([H[k]]);}else if(sh.getRange(1,1,1,H[k].length).getValues()[0].join('|')!==H[k].join('|'))throw Error(S[k]+': 列構成が異なります。上書きしません。');});
    var known=rows('config').map(function(r){return r[0];});BASECFG.forEach(function(r){if(known.indexOf(r[0])<0)append('config',r);});
    props().deleteProperty('WKM_ACTIVE');ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='WKM_tick';}).forEach(function(t){ScriptApp.deleteTrigger(t);});setConfig('STATUS','停止');props().deleteProperty('WKM_PREVIEW_HASH');
    if(!calendarEntries().length)throw Error('元の稼働人数管理に月別入力用の期間設定欄が必要です。別の表を指定していないか確認してください。');
    sheet('logs').getRange(2,7,Math.max(1,sheet('logs').getMaxRows()-1),1).setNumberFormat('@');
    sheet('checks').getRange(2,6,Math.max(1,sheet('checks').getMaxRows()-1),1).setNumberFormat('@');
    sheet('people').getRange(2,3,Math.max(1,sheet('people').getMaxRows()-1),2).setNumberFormat('@');
    ensureMeetingInputs();ensureMidInputs();updateActionSourceLabels();setConfig('VERSION',VERSION);setConfig('INPUT_MODE','CUSTOM_PERIOD_V4');if(!settings().PREVIEW_WEEK)setConfig('PREVIEW_WEEK','2026-09-28');
    ['periods','meetings'].forEach(function(k){var sh=book().getSheetByName(S[k]);if(sh)sh.hideSheet();});
    writeSchedule();SpreadsheetApp.flush();console.log('初期設定が完了しました（v'+VERSION+'）。');console.log('月別シートが入力元です。自動送信は停止中です。');console.log(NO_POST);return 'Setup complete';
  });}
  function start(){return lock(function(){
    var c=settings(),issues=routeIssues(),s,q;
    try{meetingDelay(c);if(['MEETING','FIXED'].indexOf(c.REVIEW_MODE||'MEETING')<0)throw Error('REVIEW_MODE: MEETING or FIXED');}catch(e){issues.push(String(e.message));}
    ['MONDAY_TIME','WED_TIME','FRIDAY_TIME'].forEach(function(k){try{var v=validTime(c[k]);if(v<420||v>1200)issues.push(k+': 07:00-20:00 JST');}catch(e){issues.push(k+': HH:mm');}});
    try{holidays(c);}catch(e){issues.push('HOLIDAYS: yyyy-MM-dd');}if(['ON','OFF'].indexOf(c.TASKS)<0||['ON','OFF'].indexOf(c.DASHBOARD)<0)issues.push('TASKS / DASHBOARD: ON or OFF');
    try{q=periods(targetWeek())[0];if(q.end<nowDay()||q.week>plus(nowDay(),14))issues.push('PREVIEW_WEEK: 現在または14日以内に開始する管理期間');s=planLocked(q.week)?getSnapshot(q.week):snapshot(q.week,false);if(!s)throw Error('保存計画がありません');issues=issues.concat(snapshot(q.week,false).blocking,midIssues(q));if(!samePeriod(q,s.periods[0]))issues.push('保存時と管理期間が異なります');if(props().getProperty('WKM_PREVIEW_HASH')!==s.week+'|'+s.hash)issues.push('WKM_previewで最新内容を確認');}catch(e){issues.push(String(e.message));}
    if(issues.length){writeProblems(issues);console.log('自動通知の開始を保留しました。\n'+issues.join('\n'));return 'HOLD';}
    verifyConnection();var owner=Session.getEffectiveUser().getEmail(),oldOwner=props().getProperty('WKM_OWNER');if(!owner||oldOwner&&oldOwner!==owner)throw Error('トリガー管理者の確認が必要');
    if(!planLocked(q.week))saveSnapshot(s);
    ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='WKM_tick';}).forEach(function(t){ScriptApp.deleteTrigger(t);});var tr=ScriptApp.newTrigger('WKM_tick').timeBased().everyMinutes(15).create();
    props().setProperties({WKM_ACTIVE:'1',WKM_ACTIVE_VERSION:VERSION,WKM_OWNER:owner,WKM_TRIGGER_ID:tr.getUniqueId(),WKM_STARTED_AT:new Date().toISOString(),WKM_ROUTES:routeSignature(),WKM_START_PERIOD:q.week});setConfig('STATUS',RUNNING);
    eventLog('START4|'+stamp(),'任意期間版の自動通知を設定。即時投稿はしません。');console.log('自動通知を設定しました。設定した時間帯に実行します。');return 'Started';
  });}
  function taskState(w,name){var map={};logRows().forEach(function(r){if(r[2]==='TASK'&&text(r[0]).indexOf('TASK4|'+w+'|'+name+'|')===0)map[r[0]]=r;});return Object.keys(map).map(function(k,i){var r=map[k];var slot=text(k).split('|').pop();return (i+1)+': '+(r[8]==='done'?'完了':r[8]==='open'?'未完了':UNKNOWN)+' ('+(slot==='ALL'?'行動まとめ':slot)+')';}).join(' / ')||'タスク未連携';}
  // 2026-10-14 まさしさん（案A）：行動のタスクは1人1件にまとめる。前の作り方で行動ごとのタスクを作った管理期間には作らない。
  function actionTask(s,p){var acts=p.actions||[];if(!acts.length)return null;var pre='TASK4|'+s.week+'|'+p.name+'|',key=pre+'ALL';
    if(logRows().some(function(r){return r[2]==='TASK'&&text(r[0]).indexOf(pre)===0&&text(r[0])!==key;}))return null;
    var due=acts.map(function(a){return a.due||'';}).filter(String).sort().pop()||'';
    var body=['P'+s.week.replace(/-/g,'')+' この管理期間の行動（'+acts.length+'件）'].concat(acts.map(function(a,i){return (i+1)+'. '+esc(a.metric)+': '+esc(a.body)+'（期限: '+(a.due||'要確認')+(a.defaultDue?'・標準期限':'')+'）';}),['','全部終わったら、このタスクを完了にしてください。']).join('\n');
    return {key:key,body:body,due:due};}
  function broadcast(s,event){
    var c=settings(),kind=event.type,day=event.date;if(!lockMidSchedule(s.periods[0],event))return;
    s.people.forEach(function(p){var who=persons().find(function(x){return x.name===p.name&&x.enabled;});if(!who)return;
      var d=destination(who,'STAFF',c),body=kind==='OPEN'||kind==='MON'?mondayBody(s,p,kind==='MON'):kind==='WED'?wedBody(s,p):fridayBody(s,p),key=kind+'4|'+s.week+'|'+day+'|'+p.name,old=findLog(key);
      var sent=postOnce(key,kind,d,body,null);
      if(kind==='WED'&&sent&&(!old||old.data[5]!=='SENT')){ensureCheck(s.week,p.name);var ix=rows('checks').findIndex(function(r){return cellDate(r[0])===s.week&&r[1]===p.name;});sheet('checks').getRange(ix+2,3,1,6).setValues([[UNKNOWN,'','','','','']]);}
      if((kind==='OPEN'||kind==='MON')&&sent&&c.TASKS==='ON'){var t=actionTask(s,p);if(t)postOnce(t.key,'TASK',d,t.body,{due:t.due});}
    });
    if(kind!=='WED')[['MANAGER',MANAGER],['EXEC',EXEC]].forEach(function(k){persons().filter(function(p){return p.enabled&&p.role===k[1];}).forEach(function(p){postOnce(k[0]+'4|'+s.week+'|'+day+'|'+kind+'|'+p.name,k[0],destination(p,k[0],c),summaryBody(s,k[0],kind==='FRI'||kind==='CLOSE'?'FRI':'MON'),null);});});
  }
  function supportAlert(s,p,r){var c=settings(),pr=planFor(s.week,p.name);if(pr[19]==='完了')return;persons().filter(function(x){return x.enabled&&x.role===MANAGER;}).forEach(function(manager){var body=['【要支援: '+esc(p.name)+'さん】',periodLabel(s.periods[0]),esc(r.detail),'',s.periods[0].sheet+'の「'+REVIEW+'」に支援担当・期限・対応を記録してください。','現在: '+esc(pr[12]||UNKNOWN)+' / '+esc(pr[13]||UNKNOWN),'原文: https://www.chatwork.com/#!rid'+destination(p,'STAFF',c).room+'-'+r.id,'解決後: [支援完了ID] '+r.id].join('\n');postOnce('SUPPORT4|'+s.week+'|'+p.name+'|'+r.id+'|'+r.update,'SUPPORT',destination(manager,'MANAGER',c),body,null);});}
  function calendarTickUnlocked(){
    if(props().getProperty('WKM_ACTIVE')!=='1'||props().getProperty('WKM_ACTIVE_VERSION')!==VERSION)return;
    var c=settings();if(c.STATUS!==RUNNING)return;if(props().getProperty('WKM_ROUTES')!==routeSignature())throw Error('Routing changed. WKM_connectionCheck / WKM_start required.');
    var day=nowDay(),mins=Number(Utilities.formatDate(new Date(),TZ,'H'))*60+Number(Utilities.formatDate(new Date(),TZ,'m'));if(mins<420||mins>=1260||!business(day,holidays(c)))return;
    var q=calendarEntries().find(function(p){return p.week<=day&&p.end>=day;});if(!q||q.week<(props().getProperty('WKM_START_PERIOD')||''))return;
    var events=periodEvents(q,c).filter(function(e){return eventDue(e,day,mins,c);}),s=getSnapshot(q.week);
    if(!q.approved){if(events.length)persons().filter(function(p){return p.enabled&&p.role===MANAGER;}).forEach(function(p){postOnce('MISSING4|'+q.week+'|'+day+'|'+p.name,'MANAGER',destination(p,'MANAGER',c),periodLabel(q)+'\n通知保留: '+sourceRef(q.sheet,q.col,41)+'を確認してください。',null);});return;}
    try{
      if(s&&!samePeriod(q,s.periods[0]))throw Error('保存後に期間が変更されています');
      if(events.some(function(e){return e.type==='OPEN'||e.type==='MON'||(!s&&e.type==='WED'&&e.reviewSlot);})&&!planLocked(q.week)){s=snapshot(q.week,true);saveSnapshot(s);}
      if(!s)return;
      var pollKey='WKM_LAST_POLL4_'+s.week,last=Number(props().getProperty(pollKey)||0);
      if(Date.now()-last>=14*60*1000){try{poll(s,true);}catch(e){eventLog('POLL4_ERROR|'+day+'|'+String(e.message).slice(0,80),String(e.message));if(e.http===401||e.http===403)throw e;}props().setProperty(pollKey,String(Date.now()));}
      events.forEach(function(e){if(e.type==='FRI'||e.type==='CLOSE')refreshTasks(s);broadcast(s,e);});
      if(midFollowupDue(q,day,mins,c)){var pending=s.people.some(function(p){var z=latestPrompt(s.week,p.name);return !!z&&z.day<day;});if(pending)persons().filter(function(p){return p.enabled&&p.role===MANAGER;}).forEach(function(p){postOnce('FOLLOWUP4|'+s.week+'|'+day+'|'+p.name,'MANAGER',destination(p,'MANAGER',c),summaryBody(s,'MANAGER','THU'),null);});}
    }catch(e){eventLog('ERROR4|'+day+'|'+String(e.message).slice(0,100),String(e.message));throw e;}
  }
  function addFifthWeek(){return lock(function(){
    if(props().getProperty('WKM_ACTIVE')==='1')throw Error('WKM_stopで停止してから実行してください。');
    var changes=[];calendarEntries().filter(function(p){return p.index===5;}).forEach(function(p){var sh=book().getSheetByName(p.sheet);if(sourceRange(sh,'P2').getValue()==='5週目標')return;var block=sourceRange(sh,'P2:R36');if(block.getValues().some(function(r){return r.some(function(v){return v!=='';});})||block.getFormulas().some(function(r){return r.some(Boolean);}))throw Error(p.sheet+': P:Rに既存入力があります。');var a=sourceRange(sh,'A1:C36').getValues(),f=sourceRange(sh,'C1:C36').getFormulas(),section='',rr=[];a.forEach(function(r,i){if(METRICS.indexOf(r[0])>=0)section=r[0];else if(r[0]===REVIEW)section='';else if(section&&text(r[0])){var n=i+1,expected='=IF(COUNT(E'+n+',H'+n+',K'+n+',N'+n+')=0,"",SUM(E'+n+',H'+n+',K'+n+',N'+n+'))';if(text(f[i][0]).replace(/\s/g,'')!==sourceFormula(sh,expected))throw Error(p.sheet+'!C'+n+': 既存式が異なります。');rr.push({row:n,formula:f[i][0]});}});changes.push({sh:sh,rows:rr});});
    changes.forEach(function(c){log('BACKUP_5V2|'+c.sh.getName(),'BACKUP','','','SAVED','','5週目追加前の数式','',{sheet:c.sh.getName(),rows:c.rows});sourceRange(c.sh,'M2:O36').copyTo(sourceRange(c.sh,'P2:R36'),{formatOnly:true});sourceRange(c.sh,'P2:R2').setValues([['5週目標','5週結果','来週、具体的にやること（3つ）']]);c.rows.forEach(function(x){var n=x.row;sourceRange(c.sh,n,3).setFormula(sourceFormula(c.sh,'=IF(COUNT(E'+n+',H'+n+',K'+n+',N'+n+',Q'+n+')=0,"",SUM(E'+n+',H'+n+',K'+n+',N'+n+',Q'+n+'))'));});});console.log('5週目の確認が完了しました。');console.log(NO_POST);return changes.length;
  });}

  function periodBusinessDays(p,hol){var out=[];for(var d=p.week;d<=p.end;d=plus(d,1))if(business(d,hol||[]))out.push(d);return out;}
  function calendarPeriodEvents(p,c){
    var hol=holidays(c),days=periodBusinessDays(p,hol),out=[],used={};if(!days.length)return out;
    function add(type,date){var k=type+'|'+date;if(!used[k]){used[k]=1;out.push({type:type,date:date});}}
    add('OPEN',days[0]);
    var weeks={};days.forEach(function(d){var w=monday(d);if(!weeks[w])weeks[w]=[];weeks[w].push(d);});
    Object.keys(weeks).sort().forEach(function(w){
      var ds=weeks[w];if(ds[0]!==days[0])add('MON',ds[0]);
      var wed=plus(w,2);if(wed>=p.week&&wed<=p.end){var check=ds.find(function(d){return d>=wed;});if(check&&check!==days[0])add('WED',check);}
      var fri=plus(w,4);if(fri>=p.week&&fri<=p.end){var eligible=ds.filter(function(d){return d<=fri;});if(eligible.length)add('FRI',eligible[eligible.length-1]);}
    });
    // A period can end on Monday/Tuesday/Wednesday. Do not close it early on Friday.
    add('CLOSE',days[days.length-1]);
    out=out.filter(function(e){return !(e.type==='FRI'&&e.date===days[days.length-1]);});
    return out.sort(function(a,b){return a.date.localeCompare(b.date)||['OPEN','MON','WED','FRI','CLOSE'].indexOf(a.type)-['OPEN','MON','WED','FRI','CLOSE'].indexOf(b.type);});
  }
  function eventMinutes(e,c){if(e.minutes!==undefined)return e.minutes;return validTime(c[e.type==='OPEN'||e.type==='MON'?'MONDAY_TIME':e.type==='WED'?'WED_TIME':'FRIDAY_TIME']);}
  function eventDue(e,day,mins,c){var t=eventMinutes(e,c);return e.date===day&&mins>=t&&mins<t+120;}
  function legacyPosts(p){return logRows().some(function(r){var m=/^(?:MON|WED|FRI|TASK)\|(\d{4}-\d{2}-\d{2})\|/.exec(text(r[0]));return m&&m[1]<=p.end&&plus(m[1],6)>=p.week;});}
  function latestPrompt(w,name){var found=null;logRows().forEach(function(r){var a=text(r[0]).split('|');if(a[0]==='WED4'&&a[1]===w&&a[3]===name&&r[5]==='SENT'&&(!found||a[2]>found.day))found={id:String(r[6]),day:a[2],stamp:r[1]};});return found;}
  // v1.4.0 adds meeting dates without replacing source data or legacy delivery keys.
  var MEETING_TITLE='\u4f1a\u8b70\u5f8c\u901a\u77e5\uff08v1.4.0\uff09';
  var MEETING_ROWS=[49,53,57];
  var SCHEDULE_NAME='\u9031\u6b21_\u901a\u77e5\u4e88\u5b9a';
  var SCHEDULE_HEADERS=['\u901a\u77e5\u4e88\u5b9a\u65e5\u6642','\u901a\u77e5\u7a2e\u985e','\u5bfe\u8c61\u671f\u9593','\u5b9b\u5148','\u72b6\u614b','\u5165\u529b\u5143','\u5099\u8003','\u66f4\u65b0\u65e5\u6642','\u8a08\u7b97\u30d0\u30fc\u30b8\u30e7\u30f3'];
  function meetingMode(c){return (c.REVIEW_MODE||'MEETING')==='MEETING';}
  function meetingDelay(c){var n=num(c.MEETING_DELAY_MINUTES===undefined?'10':c.MEETING_DELAY_MINUTES);if(n===null||n>180)throw Error('MEETING_DELAY_MINUTES: 0-180');return n;}
  function enabledNow(){return settings().STATUS===RUNNING&&props().getProperty('WKM_ACTIVE')==='1'&&props().getProperty('WKM_ACTIVE_VERSION')===VERSION;}
  function dateTimeText(v){
    if(v instanceof Date){if(isNaN(v.getTime()))throw Error('Invalid datetime');return Utilities.formatDate(v,TZ,'yyyy-MM-dd HH:mm');}
    var s=text(v).replace(/[\uff10-\uff19]/g,function(x){return String(x.charCodeAt(0)-0xff10);});
    var m=/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})[ T]+(\d{1,2}):(\d{2})(?::00)?$/.exec(s);
    if(!m)throw Error('\u65e5\u6642\u3092 2026/9/25 17:30 \u306e\u5f62\u3067\u5165\u529b');
    var d=iso(m[1]+'-'+('0'+m[2]).slice(-2)+'-'+('0'+m[3]).slice(-2));
    if(Number(m[4])>23||Number(m[5])>59)throw Error('\u6642\u523b\u3092\u78ba\u8a8d');
    return d+' '+('0'+m[4]).slice(-2)+':'+m[5];
  }
  function millis(s){return new Date(s.replace(' ','T')+':00+09:00').getTime();}
  function meetingEntries(){
    if(cache.meetingEntries)return cache.meetingEntries;
    var bySheet={},all=[],delay=meetingDelay(settings());
    calendarEntries().forEach(function(p){
      var sh=book().getSheetByName(p.sheet);if(scheduleHeading(sh,'A48')!==MEETING_TITLE)return;
      if(!bySheet[p.sheet])bySheet[p.sheet]=sourceRange(sh,49,1,12,18).getValues();
      MEETING_ROWS.forEach(function(row,i){var a=bySheet[p.sheet],v=a[row-49][p.col-1];if(!text(v))return;
        var m={p:p,slot:i+1,row:row,key:p.week+'|'+(i+1),source:sourceRef(p.sheet,p.col,row),ready:a[row-48][p.col-1]===true,error:''};
        try{
          m.endText=dateTimeText(v);m.endAt=millis(m.endText);m.at=m.endAt+delay*60000;m.when=Utilities.formatDate(new Date(m.at),TZ,'yyyy-MM-dd HH:mm');
          if(m.endText.slice(0,10)<plus(p.week,-21)||m.endText.slice(0,10)>plus(p.end,7))throw Error('\u4f1a\u8b70\u65e5\u3068\u5bfe\u8c61\u671f\u9593\u306e\u5217\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044');
        }catch(e){m.error=String(e.message);m.when='';m.at=null;}
        all.push(m);
      });
    });
    cache.meetingEntries=all;return all;
  }
  function meetingDue(m,at){return !m.error&&m.ready&&m.p.approved&&at>=m.at&&at<m.at+86400000;}
  function meetingStatus(m,at){
    if(m.error)return '\u65e5\u6642\u30a8\u30e9\u30fc: '+m.error;
    if(findLog('MEETING5_DONE|'+m.key))return '\u9001\u4fe1\u6e08\u307f\uff08\u540c\u3058\u67a0\u306f\u518d\u9001\u3057\u307e\u305b\u3093\uff09';
    var latest={};logRows().forEach(function(r){if(text(r[0]).indexOf('MEETING5|'+m.key+'|')===0)latest[r[0]]=r[5];});
    if(Object.keys(latest).some(function(k){return ['UNKNOWN','FAILED','SENDING'].indexOf(latest[k])>=0;}))return '\u8981\u78ba\u8a8d\uff1a\u9001\u4fe1\u5931\u6557\u30fb\u6210\u5426\u4e0d\u660e';
    if(at>=m.at+86400000)return '\u4e88\u5b9a\u304b\u308924\u6642\u9593\u7d4c\u904e\uff1a\u81ea\u52d5\u9001\u4fe1\u3057\u307e\u305b\u3093';
    if(!m.ready)return '\u4f1a\u8b70\u7d42\u4e86\u30fb\u5165\u529b\u5b8c\u4e86\u5f85\u3061';
    if(!m.p.approved)return '\u4fdd\u7559\uff1a\u300c\u901a\u77e5\u5185\u5bb9\u3092\u78ba\u8a8d\u6e08\u300d\u306e\u901a\u77e5\u5185\u5bb9\u78ba\u8a8d\u304c\u5fc5\u8981';
    if(!enabledNow())return '\u672a\u958b\u59cb\u30fb\u505c\u6b62\u4e2d\uff08WKM_start\u304c\u5fc5\u8981\uff09';
    return at<m.at?'\u4e88\u5b9a\u6642\u523b\u5f85\u3061':'\u6b21\u56de\u306e\u5b9a\u671f\u5b9f\u884c\u3067\u9001\u4fe1';
  }
  function reviewForMeeting(m){return m.endText.slice(0,10)<m.p.week?previousPeriod(m.p):m.p;}
  function meetingBody(s,p,m){
    var q=m.p,review=reviewForMeeting(m),lines=['\u3010\u30df\u30fc\u30c6\u30a3\u30f3\u30b0\u5f8c\u306e\u78ba\u8a8d\u3011','\u4f1a\u8b70\u7d42\u4e86\u4e88\u5b9a: '+m.endText,'\u53d6\u5f97: '+stamp(),'\u76ee\u6a19\u306e\u5bfe\u8c61: '+periodLabel(q),''];
    if(review){
      lines.push('\u25a0 \u632f\u308a\u8fd4\u308a: '+periodLabel(review));
      try{metricData(review,p.name,true).forEach(function(x){lines.push(x.metric+': \u671f\u9593\u76ee\u6a19'+show(x.weekly)+' / \u5165\u529b\u7d2f\u8a08'+show(x.weekActual)+' / '+lag(x.weekly,x.weekActual,x.down));});}catch(e){lines.push('\u53d6\u5f97\u4e0d\u53ef: '+String(e.message));}
      lines.push('\u884c\u52d5\u306e\u5b8c\u4e86\u72b6\u6cc1: '+taskState(review.week,p.name));
      var known=review.resultsApproved&&nowDay()>=review.end;
      lines.push(known?'\u7d50\u679c\u78ba\u8a8d\u6e08\u307f':'\u203b\u9014\u4e2d\u7d4c\u904e\u30fb\u672a\u78ba\u8a8d\u306e\u5165\u529b\u5024\u3067\u3059\u3002',esc(feedback(review,p.name)||'\u632f\u308a\u8fd4\u308a\u672a\u5165\u529b'));
    }
    lines.push('','\u25a0 \u6708\u76ee\u6a19\u30fb\u5bfe\u8c61\u671f\u9593\u306e\u76ee\u6a19');
    var live=metricData(q,p.name,true);
    p.metrics.forEach(function(x){var v=live.find(function(z){return z.metric===x.metric;})||x;
      lines.push(x.metric+': \u6708'+(x.down?'\u7ba1\u7406\u57fa\u6e96':'\u76ee\u6a19')+show(v.target)+' / \u671f\u9593\u958b\u59cb\u524d\u5b9f\u7e3e'+show(v.before)+' / \u671f\u9593'+(x.down?'\u4e0a\u9650':'\u76ee\u6a19')+show(v.weekly));
      lines.push('  \u6708\u76ee\u6a19\u3068\u306e\u5dee: '+delta(v.target,nowDay()>=q.week?v.actual:v.before,v.down));
      if(nowDay()>=q.week)lines.push('  \u671f\u9593\u5185\u5165\u529b\u7d2f\u8a08'+show(v.weekActual)+' / '+delta(v.weekly,v.weekActual,v.down));
      if(x.weekly!==v.weekly||x.target!==v.target)lines.push('  \u203b\u521d\u56de\u4fdd\u5b58\u6642\u76ee\u6a19: \u6708'+show(x.target)+' / \u671f\u9593'+show(x.weekly)+'\uff08\u5143\u8868\u304c\u66f4\u65b0\u3055\u308c\u3066\u3044\u307e\u3059\uff09');
    });
    lines.push('','\u25a0 \u3053\u306e\u671f\u9593\u306b\u5177\u4f53\u7684\u306b\u3084\u308b\u3053\u3068',actionText(p.actions));
    if(p.warnings.length)lines.push('','\u25a0 \u78ba\u8a8d\u4e8b\u9805',p.warnings.map(esc).join('\n'));
    lines.push('','\u884c\u52d5\u3068\u6570\u5b57\u306f\u6708\u5225\u30b7\u30fc\u30c8\u306e\u8a18\u5165\u5185\u5bb9\u3067\u3059\u3002\u672a\u5165\u529b\u30920\u306b\u306f\u5909\u3048\u307e\u305b\u3093\u3002',MONTH_NOTE);return lines.join('\n');
  }
  function processMeetings(){
    var c=settings();if(!meetingMode(c))return;
    meetingEntries().forEach(function(m){
      if(m.p.week<(props().getProperty('WKM_START_PERIOD')||'')||!meetingDue(m,Date.now())||findLog('MEETING5_DONE|'+m.key))return;
      try{
        var key='MEETING5_BUNDLE|'+m.key,old=findLog(key),bundle;
        if(old){bundle=JSON.parse(old.data[9]);if(!samePeriod(m.p,bundle.period)||bundle.routes!==routeSignature()||bundle.endText!==m.endText||bundle.delay!==meetingDelay(c))throw Error('\u9001\u4fe1\u51e6\u7406\u958b\u59cb\u5f8c\u306b\u671f\u9593\u30fb\u5b9b\u5148\u30fb\u4f1a\u8b70\u65e5\u6642\u304c\u5909\u66f4\u3055\u308c\u307e\u3057\u305f\u3002\u9001\u4fe1\u5c65\u6b74\u3092\u78ba\u8a8d');}
        else{
          var current=snapshot(m.p.week,true),frozen=getSnapshot(m.p.week),s=current;
          if(planLocked(m.p.week)){if(!frozen||!samePeriod(m.p,frozen.periods[0]))throw Error('\u4fdd\u5b58\u8a08\u753b\u3068\u7ba1\u7406\u671f\u9593\u3092\u78ba\u8a8d');s=frozen;}else saveSnapshot(s);
          var review=reviewForMeeting(m);refreshTasks(s);if(review&&review.week!==s.week)refreshTasks({week:review.week});
          var jobs=[];
          current.people.forEach(function(person){var who=persons().find(function(x){return x.enabled&&x.name===person.name;});if(!who)return;
            var orig=s.people.find(function(x){return x.name===person.name;})||person,display=Object.assign({},person,{metrics:orig.metrics});
            jobs.push({key:'MEETING5|'+m.key+'|STAFF|'+person.name,kind:'MEETING',dest:destination(who,'STAFF',c),body:meetingBody(s,display,m)});
          });
          [[MANAGER,'MANAGER'],[EXEC,'EXEC']].forEach(function(a){persons().filter(function(p){return p.enabled&&p.role===a[0];}).forEach(function(p){jobs.push({key:'MEETING5|'+m.key+'|'+a[1]+'|'+p.name,kind:a[1],dest:destination(p,a[1],c),body:'\u3010\u4f1a\u8b70\u5f8c\u30b5\u30de\u30ea\u30fc\u3011\n\u4f1a\u8b70\u7d42\u4e86\u4e88\u5b9a: '+m.endText+'\n'+summaryBody(current,a[1],review&&review.week!==m.p.week?'MON':'FRI')});});});
          bundle={endText:m.endText,delay:meetingDelay(c),period:{sheet:m.p.sheet,index:m.p.index,week:m.p.week,end:m.p.end},routes:routeSignature(),jobs:jobs};
          if(JSON.stringify(bundle).length>45000)throw Error('\u4f1a\u8b70\u901a\u77e5\u304c\u9577\u3059\u304e\u307e\u3059\u3002\u5143\u8868\u306e\u6587\u91cf\u3092\u78ba\u8a8d');
          log(key,'MEETING_SNAPSHOT','','','SAVED','','\u4f1a\u8b70\u5f8c\u901a\u77e5\u672c\u6587\u3092\u56fa\u5b9a','',bundle);
        }
        var complete=true;bundle.jobs.forEach(function(j){if(!postOnce(j.key,j.kind,j.dest,j.body,null))complete=false;});
        if(complete)eventLog('MEETING5_DONE|'+m.key,'\u4f1a\u8b70\u5f8c\u901a\u77e5\u9001\u4fe1\u5b8c\u4e86: '+m.source+' / '+m.endText);
      }catch(e){eventLog('MEETING5_ERROR|'+m.key+'|'+String(e.message).slice(0,80),String(e.message));if(e.http===401||e.http===403)throw e;}
    });
  }
  function periodEvents(p,c){var events=calendarPeriodEvents(p,c),custom=midReviews(p);if(meetingMode(c))events=events.filter(function(e){return e.type!=='FRI'&&e.type!=='CLOSE';});if(custom.length){events=events.filter(function(e){return e.type!=='WED';});custom.filter(function(e){return !e.error;}).forEach(function(e){events.push(e);});}return events.sort(function(a,b){return a.date.localeCompare(b.date)||eventMinutes(a,c)-eventMinutes(b,c);});}
  function ensureMeetingInputs(){
    var names={};calendarEntries().forEach(function(p){names[p.sheet]=true;});
    Object.keys(names).forEach(function(name){var sh=book().getSheetByName(name);if(sourceRange(sh,'A48').getValue()===MEETING_TITLE)return;
      var block=sourceRange(sh,48,1,13,18);if(block.getValues().some(function(r){return r.some(function(v){return v!=='';});})||block.getFormulas().some(function(r){return r.some(Boolean);}))throw Error(name+'!A48:R60: \u65e2\u5b58\u5165\u529b\u304c\u3042\u308b\u305f\u3081\u8ffd\u52a0\u4e2d\u6b62');
      block.setFontFamily('Arial').setFontSize(10).setVerticalAlignment('middle').setWrap(true);sourceRowHeights(sh,48,13,40);
      for(var r=48;r<=60;r++)[1,4,7,10,13,16].forEach(function(col){sourceRange(sh,r,col,1,3).merge();});
      sourceRange(sh,'A48').setValue(MEETING_TITLE);sourceRange(sh,'D48').setValue('\u76ee\u6a19\u3092\u78ba\u8a8d\u3059\u308b\u671f\u9593\u306e\u5217\u306b\u5165\u529b');
      MEETING_ROWS.forEach(function(r,i){sourceRange(sh,r,1).setValue('\u4f1a\u8b70'+(i+1)+' \u7d42\u4e86\u4e88\u5b9a\u65e5\u6642');sourceRange(sh,r+1,1).setValue('\u4f1a\u8b70\u7d42\u4e86\u30fb\u5165\u529b\u5b8c\u4e86');sourceRange(sh,r+2,1).setValue('\u901a\u77e5\u4e88\u5b9a\uff08\u81ea\u52d5\uff09');sourceRange(sh,r+3,1).setValue('\u9001\u4fe1\u72b6\u614b\uff08\u81ea\u52d5\uff09');
        [4,7,10,13,16].forEach(function(col){var a=columnName(col)+(r+sourceOffset(sh));sourceRange(sh,r,col).setNumberFormat('yyyy/mm/dd hh:mm');sourceRange(sh,r+1,col).insertCheckboxes();sourceRange(sh,r+2,col).setFormula('=IF('+a+'="","",IFERROR(VALUE('+a+')+VALUE(VLOOKUP("MEETING_DELAY_MINUTES",\'\u9031\u6b21_\u8a2d\u5b9a\'!$A$2:$B$100,2,FALSE))/1440,"\u65e5\u6642\u3092\u78ba\u8a8d"))').setNumberFormat('yyyy/mm/dd hh:mm');});
      });
    });
  }
  function calendarStatus(p,e){
    var keys=[];activeStaff().forEach(function(x){keys.push(e.type+'4|'+p.week+'|'+e.date+'|'+x.name);});
    if(e.type!=='WED')persons().filter(function(x){return x.enabled&&(x.role===MANAGER||x.role===EXEC);}).forEach(function(x){keys.push((x.role===MANAGER?'MANAGER':'EXEC')+'4|'+p.week+'|'+e.date+'|'+e.type+'|'+x.name);});
    var rs=keys.map(findLog);if(rs.length&&rs.every(function(r){return r&&r.data[5]==='SENT';}))return '\u9001\u4fe1\u6e08\u307f';
    if(rs.some(function(r){return r&&['SENDING','UNKNOWN','FAILED'].indexOf(r.data[5])>=0;}))return '\u8981\u78ba\u8a8d\uff1a\u9001\u4fe1\u5c65\u6b74';
    if(!enabledNow())return '\u672a\u958b\u59cb\u30fb\u505c\u6b62\u4e2d';
    return p.approved?'\u4e88\u5b9a':'\u4fdd\u7559\uff1a\u300c\u901a\u77e5\u5185\u5bb9\u3092\u78ba\u8a8d\u6e08\u300d\u306e\u78ba\u8a8d\u5f85\u3061';
  }
  function scheduleRows(){
    var c=settings(),out=[],day=nowDay(),at=Date.now(),ms=meetingEntries(),labels={OPEN:'\u7ba1\u7406\u671f\u9593\u958b\u59cb',MON:'\u9031\u521d\u3081\u30fb\u7d99\u7d9a\u78ba\u8a8d',WED:'\u9014\u4e2d\u78ba\u8a8d',FRI:'\u91d1\u66dc\u78ba\u8a8d\uff08\u56fa\u5b9a\uff09',CLOSE:'\u671f\u9593\u7d42\u4e86\u78ba\u8a8d\uff08\u56fa\u5b9a\uff09'},everybody='\u5404\u62c5\u5f53\u8005\u30fb\u90e8\u9577\u30fb\u793e\u9577';
    calendarEntries().forEach(function(p){if(p.end<day)return;
      periodEvents(p,c).filter(function(e){return e.date>=day;}).forEach(function(e){var mins=eventMinutes(e,c),time=('0'+Math.floor(mins/60)).slice(-2)+':'+('0'+mins%60).slice(-2);out.push([e.date+' '+time,labels[e.type],periodLabel(p),e.type==='WED'?'\u5404\u62c5\u5f53\u8005':everybody,e.reviewSlot?midStatus(p,e):calendarStatus(p,e),e.source||sourceRef(p.sheet,p.col,41),'15\u5206\u9593\u9694\u3067\u78ba\u8a8d\u3002\u5b9f\u884c\u6642\u523b\u306b\u305a\u308c\u304c\u3042\u308a\u307e\u3059',stamp(),VERSION]);});
      midFollowupDays(p,c).filter(function(d){return d>=day;}).forEach(function(d){out.push([d+' 13:00','\u90e8\u9577\u5411\u3051\u30d5\u30a9\u30ed\u30fc',periodLabel(p),'\u90e8\u9577','\u6761\u4ef6\u4ed8\u304d',S.checks,'\u9014\u4e2d\u78ba\u8a8d\u3092\u9001\u4fe1\u6e08\u307f\u306e\u5834\u5408',stamp(),VERSION]);});
      midReviews(p).filter(function(e){return e.error;}).forEach(function(e){out.push([e.when||'','\u9014\u4e2d\u632f\u308a\u8fd4\u308a',periodLabel(p),'\u5404\u62c5\u5f53\u8005',midStatus(p,e),e.source,'\u65e5\u6642\u3092\u4fee\u6b63\u3057\u3066\u304f\u3060\u3055\u3044',stamp(),VERSION]);});
      if(meetingMode(c)&&!ms.some(function(m){return m.p.week===p.week;}))out.push(['','\u4f1a\u8b70\u5f8c\u901a\u77e5',periodLabel(p),everybody,'\u4f1a\u8b70\u65e5\u6642\u672a\u5165\u529b',sourceRef(p.sheet,p.col,49),'\u5b9f\u969b\u306e\u7d42\u4e86\u4e88\u5b9a\u65e5\u6642\u3092\u5165\u529b',stamp(),VERSION]);
    });
    if(meetingMode(c))ms.filter(function(m){return m.error||m.p.end>=plus(day,-7);}).forEach(function(m){out.push([m.when,'\u4f1a\u8b70\u5f8c\u901a\u77e5',periodLabel(m.p),everybody,meetingStatus(m,at),m.source,'\u7d42\u4e86\u4e88\u5b9a+'+meetingDelay(c)+'\u5206\u4ee5\u964d\u3001\u4f1a\u8b70\u7d42\u4e86\u30fb\u5165\u529b\u5b8c\u4e86\u78ba\u8a8d\u5f8c',stamp(),VERSION]);});
    return out.sort(function(a,b){return (a[0]||'9999').localeCompare(b[0]||'9999')||a[2].localeCompare(b[2]);});
  }
  // 2026-10-14 perf: the schedule rebuild never writes logs/people/config, so read each sheet once
  // for the whole rebuild instead of once per status lookup (hundreds of reads exceeded 6 minutes).
  function writeSchedule(){cache.frozenRows={};cache.scheduleHeadings={};try{['logs','people','config'].forEach(function(k){cache.frozenRows[k]=rows(k);});return writeScheduleOnce();}finally{delete cache.frozenRows;delete cache.scheduleHeadings;}}
  function writeScheduleOnce(){
    var started=Date.now(),sh=book().getSheetByName(SCHEDULE_NAME);if(!sh)sh=book().insertSheet(SCHEDULE_NAME);
    if(sh.getLastRow()&&sh.getRange(1,1,1,9).getValues()[0].join('|')!==SCHEDULE_HEADERS.join('|'))throw Error(SCHEDULE_NAME+': \u540c\u540d\u30b7\u30fc\u30c8\u306e\u5217\u3092\u78ba\u8a8d');
    // 2026-12-06 perf: finish status reads before any schedule or source cell writes.
    var data=scheduleRows(),updates=[],bySheet={};
    function statusCell(name,row,col,value){var a=bySheet[name];if(!a)a=bySheet[name]={sh:book().getSheetByName(name),first:row,last:row};a.first=Math.min(a.first,row);a.last=Math.max(a.last,row);var cell={row:row,col:col,value:value};updates.push({sheet:a,cell:cell});}
    meetingEntries().forEach(function(m){statusCell(m.p.sheet,m.row+3,m.p.col,meetingStatus(m,Date.now()));});
    calendarEntries().forEach(function(p){var entries=midReviews(p),byRow={};entries.forEach(function(e){byRow[e.row]=e;});var source=book().getSheetByName(p.sheet);if(scheduleHeading(source,'A61')===MID_TITLE)MID_ROWS.forEach(function(row){statusCell(p.sheet,row+1,p.col,byRow[row]?midStatus(p,byRow[row]):'');});});
    Object.keys(bySheet).forEach(function(name){var a=bySheet[name];a.current=sourceRange(a.sh,a.first,4,a.last-a.first+1,13).getValues();});
    var readAt=Date.now();if(sh.getMaxRows()<data.length+1)sh.insertRowsAfter(sh.getMaxRows(),data.length+1-sh.getMaxRows());
    if(sh.getLastRow()>1)sh.getRange(2,1,sh.getLastRow()-1,9).clearContent();sh.getRange(1,1,1,9).setValues([SCHEDULE_HEADERS]);
    if(data.length)sh.getRange(2,1,data.length,9).setValues(data.map(function(r){return r.map(safe);}));
    sh.setFrozenRows(1);sh.setHiddenGridlines(true);sh.getRange(1,1,Math.max(1,data.length+1),9).setFontFamily('Arial').setFontSize(10).setWrap(true).setVerticalAlignment('top');
    sh.getRange(1,1,1,9).setFontWeight('bold').setBackground('#e8edf2');[170,175,340,200,300,245,345,175,135].forEach(function(v,i){sh.setColumnWidth(i+1,v);});sh.setRowHeights(1,Math.max(1,data.length+1),52);
    // 2026-12-06 perf: compare raw values because Sheets removes safe's leading apostrophe on read.
    var tableAt=Date.now(),written=0;updates.forEach(function(u){var a=u.sheet,c=u.cell;if(String(a.current[c.row-a.first][c.col-4])!==String(c.value)){sourceRange(a.sh,c.row,c.col).setValue(safe(c.value));written++;}});
    props().setProperty('WKM_SCHEDULE_REFRESH_AT',String(Date.now()));console.log('通知予定の作り直し: 読む '+((readAt-started)/1000).toFixed(1)+'秒・表 '+((tableAt-readAt)/1000).toFixed(1)+'秒・月のシート '+((Date.now()-tableAt)/1000).toFixed(1)+'秒（書いたマス '+written+'）');return data;
  }
  function schedule(){return lock(function(){var data=writeSchedule();console.log('\u901a\u77e5\u4e88\u5b9a\u3092\u66f4\u65b0\u3057\u307e\u3057\u305f\u3002'+NO_POST);return data.length;});}
  function meetingPreview(s){
    var rows=[],c=settings();meetingEntries().filter(function(m){return m.p.week===s.week;}).forEach(function(m){
      if(m.error){rows.push([stamp(),'CHECK','','',m.source+': '+m.error,NO_POST]);return;}
      var note=m.when+' / '+meetingStatus(m,Date.now())+' / '+NO_POST;
      s.people.forEach(function(p){var who=persons().find(function(x){return x.name===p.name;});rows.push([stamp(),'MEETING',p.name,destination(who,'STAFF',c).room,meetingBody(s,p,m),note]);});
      [[MANAGER,'MANAGER'],[EXEC,'EXEC']].forEach(function(a){persons().filter(function(x){return x.enabled&&x.role===a[0];}).forEach(function(p){rows.push([stamp(),'MEETING_'+a[1],p.name,destination(p,a[1],c).room,summaryBody(s,a[1],m.endText.slice(0,10)<m.p.week?'MON':'FRI'),note]);});});
    });return rows;
  }
  // 連続停止だけを別プロパティで見守る。知らせの失敗は本来の処理に影響させない。
  function healthKind(e){var m=String(e&&e.message||e);return /Routing changed|Routes changed|Monthly header changed/i.test(m)?'設定の変更':/server error|Service[\s\S]*(?:timed out|failed|unavailable)/i.test(m)?'Google側':'そのほか';}
  function healthNotice(body){api('/rooms/'+(props().getProperty('CHATWORK_ERROR_ROOM_ID')||'450349792')+'/messages','post',{body:'【週次の目標・行動の通知】本体（15分ごと）'+body});}
  function healthFailure(kind){try{var p=props(),k='WKM_HEALTH_TICK_',n=Number(p.getProperty(k+'FAILURES')||0)+1;p.setProperty(k+'FAILURES',String(n));p.setProperty(k+'KIND',kind);if(n>=3&&p.getProperty(k+'NOTIFIED')!=='1'){healthNotice('が'+n+'回続けて止まりました（種類：'+kind+'）。実行数の画面で確かめてください：https://script.google.com/home/projects/'+ScriptApp.getScriptId()+'/executions');p.setProperty(k+'NOTIFIED','1');}}catch(ignore){}}
  function healthStart(){try{var p=props(),k='WKM_HEALTH_TICK_';if(p.getProperty(k+'RUNNING_AT'))healthFailure('時間切れ');p.setProperty(k+'RUNNING_AT',String(Date.now()));}catch(ignore){}}
  function healthFinish(ok,e){try{var p=props(),k='WKM_HEALTH_TICK_';p.deleteProperty(k+'RUNNING_AT');if(!ok){healthFailure(healthKind(e));return;}if(p.getProperty(k+'NOTIFIED')==='1'){try{healthNotice('が直りました（続けて止まっていた回数：'+Number(p.getProperty(k+'FAILURES')||0)+'）');}catch(ignore){}}p.deleteProperty(k+'FAILURES');p.deleteProperty(k+'KIND');p.deleteProperty(k+'NOTIFIED');}catch(ignore){}}
  function healthRun(fn){healthStart();var result;try{result=fn();}catch(e){healthFinish(false,e);throw e;}healthFinish(true);return result;}
  function tick(){return lock(function(){return healthRun(function(){
    // 2026-12-06 perf: tick paths never write source headings; discard even on early exit or error.
    cache.scheduleHeadings={};try{
    if(!enabledNow())return;
    if(props().getProperty('WKM_ROUTES')!==routeSignature())throw Error('Routing changed. WKM_connectionCheck / WKM_start required.');
    try{processMeetings();calendarTickUnlocked();}finally{if(Date.now()-Number(props().getProperty('WKM_SCHEDULE_REFRESH_AT')||0)>55*60000)writeSchedule();}
    }finally{delete cache.scheduleHeadings;}
  });});}

  // v1.4.2: optional date/time overrides for mid-period review notifications.
  // Blank dates retain the existing Wednesday schedule and existing delivery keys.
  var MID_TITLE='\u9014\u4e2d\u632f\u308a\u8fd4\u308a\u901a\u77e5\uff08\u65e5\u6642\u6307\u5b9a\uff09';
  var MID_ROWS=[62,64,66];
  function midReviews(p){
    if(!cache.midReviews)cache.midReviews={};if(cache.midReviews[p.week])return cache.midReviews[p.week];
    var sh=book().getSheetByName(p.sheet),out=[],hol=holidays(settings());
    if(scheduleHeading(sh,'A61')!==MID_TITLE)return [];
    var a=sourceRange(sh,62,p.col,6,1).getValues();
    MID_ROWS.forEach(function(row,i){var v=a[row-62][0];if(!text(v))return;
      var e={type:'WED',reviewSlot:i+1,row:row,source:sourceRef(p.sheet,p.col,row),error:''};
      try{e.when=dateTimeText(v);e.date=e.when.slice(0,10);e.minutes=validTime(e.when.slice(11));e.at=millis(e.when);
        if(e.date<p.week||e.date>p.end)throw Error('\u5bfe\u8c61\u671f\u9593\u5185\u306e\u65e5\u6642\u3092\u5165\u529b');
        if(e.minutes<420||e.minutes>1200)throw Error('\u901a\u77e5\u6642\u523b\u306f07:00\u301c20:00');
        if(!business(e.date,hol))throw Error('\u571f\u65e5\u30fb\u8a2d\u5b9a\u6e08\u307f\u4f11\u696d\u65e5\u4ee5\u5916\u306e\u65e5\u3092\u5165\u529b');
      }catch(err){e.error=String(err.message);}out.push(e);
    });
    out.forEach(function(e){if(e.date&&out.filter(function(x){return x.date===e.date;}).length>1)e.error='\u540c\u3058\u65e5\u306e\u9014\u4e2d\u632f\u308a\u8fd4\u308a\u306f1\u56de\u307e\u3067';});
    cache.midReviews[p.week]=out;return out;
  }
  function midIssues(p){return midReviews(p).filter(function(e){return e.error;}).map(function(e){return e.source+': '+e.error;});}
  function midLockKey(p,e){return 'MID6_LOCK|'+p.week+'|'+e.reviewSlot;}
  function midScheduleChanged(p,e){var old=findLog(midLockKey(p,e));return !!old&&text(old.data[8])!==e.when;}
  function lockMidSchedule(p,e){
    if(!e.reviewSlot)return true;
    if(midScheduleChanged(p,e)){eventLog('MID6_EDIT_HOLD|'+p.week+'|'+e.reviewSlot+'|'+e.when,'\u9014\u4e2d\u632f\u308a\u8fd4\u308a: \u9001\u4fe1\u958b\u59cb\u5f8c\u306e\u65e5\u6642\u5909\u66f4\u3092\u4fdd\u7559\u3002\u65e7\u65e5\u6642\u3078\u623b\u3059\u304b\u672a\u4f7f\u7528\u67a0\u3092\u4f7f\u7528\u3002');return false;}
    if(!findLog(midLockKey(p,e)))log(midLockKey(p,e),'SYSTEM','','','NOTICE','','\u9014\u4e2d\u632f\u308a\u8fd4\u308a\u65e5\u6642\u3092\u9001\u4fe1\u958b\u59cb\u6642\u306b\u56fa\u5b9a',e.when,null);
    return true;
  }
  function midStatus(p,e){
    if(e.error)return '\u65e5\u6642\u30a8\u30e9\u30fc: '+e.error;
    if(midScheduleChanged(p,e))return '\u4fdd\u7559: \u9001\u4fe1\u958b\u59cb\u5f8c\u306b\u65e5\u6642\u5909\u66f4';
    var s=calendarStatus(p,e);if(s==='\u9001\u4fe1\u6e08\u307f'||s.indexOf('\u8981\u78ba\u8a8d')===0)return s;
    if(Date.now()>=e.at+120*60000||nowDay()>e.date)return '\u671f\u9650\u5207\u308c: \u672a\u9001\u4fe1\u5206\u306f\u65e5\u6642\u3092\u518d\u8a2d\u5b9a';
    return s;
  }
  function midFollowupDays(p,c){
    var ev=periodEvents(p,c).filter(function(e){return e.type==='WED';}),hol=holidays(c),days=[];
    ev.forEach(function(e){var d;if(e.reviewSlot){d=plus(e.date,1);while(d<=p.end&&!business(d,hol))d=plus(d,1);}else{d=plus(monday(e.date),3);}
      if(d<=p.end&&d>=p.week&&d>e.date&&business(d,hol)&&days.indexOf(d)<0)days.push(d);
    });return days;
  }
  function midFollowupDue(p,day,mins,c){return mins>=780&&mins<900&&midFollowupDays(p,c).indexOf(day)>=0;}
  function ensureMidInputs(){
    var seen={};calendarEntries().forEach(function(p){if(seen[p.sheet])return;seen[p.sheet]=true;
      var sh=book().getSheetByName(p.sheet);if(sourceRange(sh,'A61').getValue()===MID_TITLE)return;
      var r=sourceRange(sh,61,1,8,18);if(r.getValues().some(function(a){return a.some(function(v){return v!=='';});})||r.getFormulas().some(function(a){return a.some(Boolean);}))throw Error(p.sheet+'!A61:R68: \u65e2\u5b58\u5165\u529b\u304c\u3042\u308a\u307e\u3059');
      r.setFontFamily('Arial').setFontSize(10).setWrap(true).setVerticalAlignment('middle');sourceRowHeights(sh,61,8,40);
      for(var row=61;row<=67;row++)[1,4,7,10,13,16].forEach(function(c){sourceRange(sh,row,c,1,3).merge();});
      sourceRange(sh,68,1,1,3).merge();sourceRange(sh,68,4,1,15).merge();
      sourceRange(sh,'A61').setValue(MID_TITLE);sourceRange(sh,'D61').setValue('1\u9031');sourceRange(sh,'G61').setValue('2\u9031');sourceRange(sh,'J61').setValue('3\u9031');sourceRange(sh,'M61').setValue('4\u9031');sourceRange(sh,'P61').setValue('5\u9031');
      sourceRange(sh,61,1,1,18).setBackground('#e8edf2').setFontWeight('bold');
      MID_ROWS.forEach(function(row,i){sourceRange(sh,row,1).setValue('\u9014\u4e2d\u632f\u308a\u8fd4\u308a'+(i+1)+' \u901a\u77e5\u65e5\u6642');sourceRange(sh,row+1,1).setValue('\u9001\u4fe1\u72b6\u614b\uff08\u81ea\u52d5\uff09');[4,7,10,13,16].forEach(function(c){sourceRange(sh,row,c).setNumberFormat('yyyy/mm/dd hh:mm');});});
      sourceRange(sh,'A68').setValue('\u5165\u529b\u306e\u30eb\u30fc\u30eb');sourceRange(sh,'D68').setValue('\u65e5\u6642\u30921\u3064\u3067\u3082\u5165\u529b\u3059\u308b\u3068\u3001\u305d\u306e\u7ba1\u7406\u671f\u9593\u306e\u6c34\u66dc\u56fa\u5b9a\u901a\u77e5\u3092\u7f6e\u304d\u63db\u3048\u307e\u3059\u3002\u5168\u3066\u7a7a\u6b04\u306a\u3089\u5f93\u6765\u3069\u304a\u308a\u3002\u5e73\u65e507:00\u301c20:00\u3001\u5b9f\u969b\u306e\u901a\u77e5\u65e5\u6642\u3092\u5165\u529b\u3002');
    });
  }

  return {schedule:schedule,setup:setup,prepareNextWeek:prepareNextWeek,preview:preview,freezePlan:freezePlan,connectionCheck:connectionCheck,listMembers:listMembers,start:start,stop:stop,tick:tick,refreshReplies:refreshReplies,addFifthWeek:addFifthWeek,
    // Pure/core exports are used by the included Node.js regression tests.
    _test:{actionTask:actionTask,sourceOffset:sourceOffset,sourceRange:sourceRange,sourceRef:sourceRef,visibleSource:visibleSource,sourceFormula:sourceFormula,TOP_TITLE:TOP_TITLE,midReviews:midReviews,midStatus:midStatus,midIssues:midIssues,midFollowupDays:midFollowupDays,ensureMidInputs:ensureMidInputs,MID_TITLE:MID_TITLE,eventMinutes:eventMinutes,calendarTickUnlocked:calendarTickUnlocked,meetingEntries:meetingEntries,meetingDue:meetingDue,meetingStatus:meetingStatus,dateTimeText:dateTimeText,meetingBody:meetingBody,processMeetings:processMeetings,scheduleRows:scheduleRows,calendarPeriodEvents:calendarPeriodEvents,MEETING_TITLE:MEETING_TITLE,periodEvents:periodEvents,periodBusinessDays:periodBusinessDays,eventDue:eventDue,latestPrompt:latestPrompt,legacyPosts:legacyPosts,getSnapshot:getSnapshot,broadcast:broadcast,calendarEntries:calendarEntries,previousPeriod:previousPeriod,parseDeadline:parseDeadline,collectActions:collectActions,feedback:feedback,metadataTags:metadataTags,planHash:planHash,planLocked:planLocked,summaryBody:summaryBody,fridayBody:fridayBody,sourceGrid:sourceGrid,planFor:planFor,routeIssues:routeIssues,RUNNING:RUNNING,CONTROL_TITLE:CONTROL_TITLE,iso:iso,plus:plus,monday:monday,weekday:weekday,num:num,sumKnown:sumKnown,delta:delta,lag:lag,monthsForWeek:monthsForWeek,parseReply:parseReply,compareId:compareId,eventDay:eventDay,due:due,actionList:actionList,metricData:metricData,mondayBody:mondayBody,wedBody:wedBody,postOnce:postOnce,settings:settings,snapshot:snapshot,periods:periods,parseReply:parseReply,currentResult:currentResult,taskState:taskState,H:H,S:S,BASECFG:BASECFG,reset:function(){cache={};}}
  };
})();
/*************************************************
 * 決定・退職 Chatwork通知
 *************************************************/

function notifyRetirementEdit(e) {
  if (!e || !e.range) return;

  const SHEET_NAME = '派遣スタッフマスタ';
  const DATA_START_ROW = 4;

  const COL_CODE = 3;       // C スタッフコード
  const COL_NAME = 4;       // D スタッフ氏名
  const COL_SALES = 5;      // E 担当営業
  const COL_SM = 6;         // F 担当SM
  const COL_COMPANY = 7;    // G 派遣先名
  const COL_DECISION = 8;   // H 決定日
  const COL_RETIRE = 13;    // M 退職予定日

  const sheet = e.range.getSheet();

  // 対象シート以外は無視
  if (sheet.getName() !== SHEET_NAME) return;

  // ヘッダー行は無視
  if (e.range.getRow() < DATA_START_ROW) return;

  const row = e.range.getRow();
  const col = e.range.getColumn();

  // H列・M列以外の編集は無視
  if (col !== COL_DECISION && col !== COL_RETIRE) return;

  const code = sheet.getRange(row, COL_CODE).getDisplayValue();
  const name = sheet.getRange(row, COL_NAME).getDisplayValue();
  const sales = sheet.getRange(row, COL_SALES).getDisplayValue();
  const sm = sheet.getRange(row, COL_SM).getDisplayValue();
  const company = sheet.getRange(row, COL_COMPANY).getDisplayValue();

  const newValue = e.value || '';
  const oldValue = e.oldValue || '';

  /*************************************************
   * 決定通知
   * H列「決定日」
   *************************************************/
  if (col === COL_DECISION) {

    // 空欄 → 日付入力時だけ通知
    if (oldValue || !newValue) return;

    const decisionDate =
      sheet.getRange(row, COL_DECISION).getValue();

    const message =
      '[toall]\n' +
      '🎉【新規決定】\n' +
      'スタッフコード：' + code + '\n' +
      'スタッフ氏名：' + name + '\n' +
      '派遣先：' + company + '\n' +
      '担当営業：' + sales + '\n' +
      '担当SM：' + sm + '\n' +
      '決定日：' + formatDate_(decisionDate);

    sendChatwork_(message);

    return;
  }

  /*************************************************
   * 退職通知
   * M列「退職予定日」
   *************************************************/
  if (col === COL_RETIRE) {

    let action = '';

    // 新規入力
    if (!oldValue && newValue) {
      action = '登録';

    // 日付変更
    } else if (oldValue && newValue) {
      action = '変更';

    // 削除
    } else if (oldValue && !newValue) {
      action = '削除';

    } else {
      return;
    }

    const retireDate =
      sheet.getRange(row, COL_RETIRE).getValue();

    let message =
      '[toall]\n' +
      '🔔【退職予定日・' + action + '】\n' +
      'スタッフコード：' + code + '\n' +
      'スタッフ氏名：' + name + '\n' +
      '派遣先：' + company + '\n' +
      '担当営業：' + sales + '\n' +
      '担当SM：' + sm + '\n';

    if (newValue) {

      message +=
        '退職予定日：' +
        formatDate_(retireDate);

    } else {

      message +=
        '退職予定日：削除';
    }

    sendChatwork_(message);
  }
}


/*************************************************
 * Chatwork送信
 *************************************************/
function sendChatwork_(message) {

  const props =
    PropertiesService.getScriptProperties();

  const token =
    WKM_chatworkToken_();

  const roomId =
    props.getProperty('CHATWORK_ROOM_ID') ||
    '447913251';

  if (!token) {
    throw new Error(
      'この実行アカウントではChatworkの鍵を読めません（WKM_keyStatusで確認）。'
    );
  }

  const url =
    'https://api.chatwork.com/v2/rooms/' +
    roomId +
    '/messages';

  const options = {
    method: 'post',

    headers: {
      'X-ChatWorkToken': token
    },

    payload: {
      body: message
    },

    muteHttpExceptions: true
  };

  const response =
    UrlFetchApp.fetch(url, options);

  const responseCode =
    response.getResponseCode();

  // 200番台以外はエラー
  if (
    responseCode < 200 ||
    responseCode >= 300
  ) {

    throw new Error(
      'Chatwork送信失敗: HTTP ' +
      responseCode +
      ' / ' +
      response.getContentText()
    );
  }
}


/*************************************************
 * 日付整形
 *************************************************/
function formatDate_(value) {

  if (!value) return '';

  if (
    Object.prototype.toString.call(value) ===
    '[object Date]'
  ) {

    return Utilities.formatDate(
      value,
      'Asia/Tokyo',
      'yyyy/MM/dd'
    );
  }

  return String(value);
}


/*************************************************
 * 決定・退職通知トリガー再作成
 *************************************************/
function setupTrigger() {

  const ss =
    SpreadsheetApp.getActiveSpreadsheet();

  // 古いnotifyRetirementEditトリガーを削除
  ScriptApp
    .getProjectTriggers()
    .forEach(function(trigger) {

      if (
        trigger.getHandlerFunction() ===
        'notifyRetirementEdit'
      ) {

        ScriptApp.deleteTrigger(trigger);
      }

    });

  // 新しい編集時トリガーを作成
  ScriptApp
    .newTrigger('notifyRetirementEdit')
    .forSpreadsheet(ss)
    .onEdit()
    .create();
}


/*************************************************
 * Chatworkの鍵（AI業務通知）の置き場所（2026-10-14）
 * 鍵は、予約の持ち主（WKM_OWNER）のアカウントだけが読める
 * ユーザー プロパティにしまう。設定の画面（スクリプト プロパティ）には置かない。
 * 切り替えの間は、今のスクリプト プロパティの鍵も読む。
 *************************************************/
var WKM_KEY_NAME_ = 'WKM_CHATWORK_TOKEN';
var WKM_KEY_NEW_ = 'WKM_NEW_CHATWORK_TOKEN';
var WKM_KEY_ACCOUNT_ = '11687305'; // AI業務通知

function WKM_chatworkToken_() {

  const user =
    PropertiesService.getUserProperties().getProperty(WKM_KEY_NAME_);

  if (user) return user;

  const props =
    PropertiesService.getScriptProperties();

  return (
    props.getProperty('WKM_CHATWORK_TOKEN') ||
    props.getProperty('CHATWORK_TOKEN') ||
    ''
  );
}


// 予約の持ち主のアカウントで動かしているか（ユーザー プロパティは人ごとに別）
function WKM_keyOwnerCheck_() {

  const owner =
    PropertiesService.getScriptProperties().getProperty('WKM_OWNER');

  const me =
    Session.getEffectiveUser().getEmail();

  if (!owner || me !== owner) {
    throw new Error(
      '予約の持ち主（' + (owner || '未設定') + '）のアカウントで動かしてください。' +
      '今は ' + (me || '不明') + ' です。'
    );
  }
}


// 鍵で Chatwork の「自分」を読む。鍵の値は記録に出さない。
function WKM_keyAccount_(token) {

  const response =
    UrlFetchApp.fetch('https://api.chatwork.com/v2/me', {
      method: 'get',
      headers: { 'X-ChatWorkToken': token },
      muteHttpExceptions: true
    });

  const code =
    response.getResponseCode();

  if (code < 200 || code >= 300) {
    throw new Error(
      'Chatworkが鍵を受け付けませんでした（HTTP ' + code + '）。'
    );
  }

  const me =
    JSON.parse(response.getContentText() || '{}');

  return {
    id: String(me.account_id || ''),
    name: String(me.name || '')
  };
}


// 動かした人が持っている予約の関数の名前（ほかの人の予約は見えない）
function WKM_keyTriggers_() {

  return ScriptApp.getProjectTriggers().map(function(trigger) {
    return trigger.getHandlerFunction();
  });
}


function WKM_keyCheckAi_(token) {

  const account =
    WKM_keyAccount_(token);

  if (account.id !== WKM_KEY_ACCOUNT_) {
    throw new Error(
      'この鍵は AI業務通知のものではありません（' + account.name + '）。しまいません。'
    );
  }

  return account;
}


/*************************************************
 * 鍵をしまう（予約の持ち主のアカウントで、エディタから1回動かす）
 * スクリプト プロパティに WKM_NEW_CHATWORK_TOKEN（作り直した新しい鍵）があればそれを、
 * なければ今の WKM_CHATWORK_TOKEN / CHATWORK_TOKEN を、
 * AI業務通知の鍵と確かめてから、持ち主のユーザー プロパティにしまう。
 * WKM_NEW_CHATWORK_TOKEN は、しまえてもしまえなくても消す。
 *************************************************/
function WKM_keyStore() {

  const props =
    PropertiesService.getScriptProperties();

  const fresh =
    props.getProperty(WKM_KEY_NEW_);

  try {

    WKM_keyOwnerCheck_();

    const token =
      String(
        fresh ||
        props.getProperty('WKM_CHATWORK_TOKEN') ||
        props.getProperty('CHATWORK_TOKEN') ||
        ''
      ).trim();

    if (!/^[0-9a-f]{32}$/i.test(token)) {
      throw new Error(
        '鍵の形が違います（32文字の英数字）。しまいません。'
      );
    }

    const account =
      WKM_keyCheckAi_(token);

    PropertiesService.getUserProperties().setProperty(WKM_KEY_NAME_, token);

    console.log(
      '鍵をしまいました（' + account.name + '・' + (fresh ? '新しい鍵' : '今の鍵') + '）。'
    );

    return 'STORED';

  } finally {

    if (fresh !== null) props.deleteProperty(WKM_KEY_NEW_);
  }
}


/*************************************************
 * 共有の鍵を消す（鍵をしまい、通知が動くのを確かめてから、持ち主のアカウントで1回動かす）
 * 持ち主のユーザー プロパティの鍵が AI業務通知の鍵として使えるときだけ、
 * スクリプト プロパティの WKM_CHATWORK_TOKEN と CHATWORK_TOKEN を消す。ほかは消さない。
 *************************************************/
function WKM_keyRemoveShared() {

  WKM_keyOwnerCheck_();

  const token =
    PropertiesService.getUserProperties().getProperty(WKM_KEY_NAME_);

  if (!token) {
    throw new Error(
      '持ち主のアカウントに鍵がしまわれていません。先に WKM_keyStore を動かしてください。消しません。'
    );
  }

  WKM_keyCheckAi_(token);

  // 編集時の予約は、作った人のユーザー プロパティを読む。持ち主が違うと、消したあと止まる
  if (WKM_keyTriggers_().indexOf('notifyRetirementEdit') < 0) {
    throw new Error(
      'このアカウントは決定・退職の通知の予約（notifyRetirementEdit）を持っていません。' +
      '「トリガー」の画面で持ち主を確かめてください。消しません。'
    );
  }

  const props =
    PropertiesService.getScriptProperties();

  props.deleteProperty('WKM_CHATWORK_TOKEN');
  props.deleteProperty('CHATWORK_TOKEN');

  console.log(
    '設定の画面の共有の鍵（WKM_CHATWORK_TOKEN・CHATWORK_TOKEN）を消しました。'
  );

  return 'REMOVED';
}


/*************************************************
 * 鍵の確認（読むだけ）
 * 鍵がどこにあり、誰の鍵かを出す。鍵の値は出さない。
 *************************************************/
function WKM_keyStatus() {

  const props =
    PropertiesService.getScriptProperties();

  const user =
    PropertiesService.getUserProperties().getProperty(WKM_KEY_NAME_);

  const token =
    WKM_chatworkToken_();

  const status = {
    runAs: Session.getEffectiveUser().getEmail() || '',
    owner: props.getProperty('WKM_OWNER') || '',
    place: user ? 'user' : (token ? 'script' : 'none'),
    shared: !!(props.getProperty('WKM_CHATWORK_TOKEN') || props.getProperty('CHATWORK_TOKEN')),
    accountId: '',
    accountName: '',
    triggers: WKM_keyTriggers_(),
    error: ''
  };

  if (token) {
    try {
      const account = WKM_keyAccount_(token);
      status.accountId = account.id;
      status.accountName = account.name;
    } catch (e) {
      status.error = String(e.message);
    }
  }

  console.log(JSON.stringify(status));

  return status;
}
