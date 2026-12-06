/**
 * Weekly Chatwork Task Assist 1.0.0 -- additive extension for WKM 1.4.2.
 * Add this as a NEW .gs file in the SAME project; do not replace Code.gs.
 * WKM_tasksPreview: local preview only. WKM_tasksStart: install, no posts.
 * WKM_tasksTick: five-minute trigger, shares the original script lock.
 * No original functions, triggers, action tasks, or monthly input rows are replaced.
 * Official API: https://developer.chatwork.com/ja/reference/post-rooms-room_id-tasks
 * https://developer.chatwork.com/gp/reference/put-rooms-room_id-tasks-task_id-status
 */
function WKM_tasksPreview() { return WKM_TASK_ASSIST.preview(); }
function WKM_tasksStart() { return WKM_TASK_ASSIST.start(); }
function WKM_tasksStop() { return WKM_TASK_ASSIST.stop(); }
function WKM_tasksStatus() { return WKM_TASK_ASSIST.status(); }
function WKM_tasksTick() { return WKM_TASK_ASSIST.tick(); }

var WKM_TASK_ASSIST = (function () {
  'use strict';
  var VERSION = '1.0.0', PARENT_VERSION = '1.4.2';
  var BOOK_ID = '1FckzOkJZy1pwP5n7Ra60M86NFGMCOwaoJzcbPSCDZQI';
  var TZ = 'Asia/Tokyo', PREFIX = 'WKM_TASK_ASSIST_', MAX_MS = 180000, MAX_WRITES = 12;
  // Deadlines are initial operating defaults, not inferred meeting agreements.
  var DEADLINE_TIME = '12:00', AUTO_COMPLETE_REPLIES = true, REPLY_LOOKBACK_DAYS = 14;
  var N = {
    config:'\u9031\u6b21_\u8a2d\u5b9a', people:'\u9031\u6b21_\u62c5\u5f53\u8005',
    logs:'\u9031\u6b21_\u9001\u4fe1\u5c65\u6b74', preview:'\u9031\u6b21_\u8ffd\u52a0\u901a\u77e5\u30d7\u30ec\u30d3\u30e5\u30fc',
    top:'\u9031\u6b21\u30b9\u30b1\u30b8\u30e5\u30fc\u30eb\u5165\u529b',
    control:'\u9031\u6b21\u901a\u77e5\uff08\u6708\u5225\u5165\u529b\uff09',
    review:'\u4eca\u9031\u306e\u632f\u308a\u8fd4\u308a', manager:'\u90e8\u9577', executive:'\u793e\u9577',
    metrics:['\u65b0\u898f\u53d7\u6ce8','\u8ffd\u52a0\u53d7\u6ce8','\u65b0\u898f\u6c7a\u5b9a','\u65e2\u5b58\u6c7a\u5b9a','\u9000\u8077\u8005'],
    statuses:['\u9806\u8abf','\u8981\u8abf\u6574','\u8981\u652f\u63f4']
  };
  var ctx = null, runtime = null;
  function text(v) { return v == null ? '' : String(v).trim(); }
  function esc(v) { return text(v).replace(/\[/g,'\uff3b').replace(/\]/g,'\uff3d'); }
  function safe(v) { return typeof v === 'string' && /^[=+@]/.test(v) ? "'"+v : v == null ? '' : v; }
  function prop() { return PropertiesService.getScriptProperties(); }
  function id(v) { return /^[1-9]\d*$/.test(text(v)); }
  function letter(n) { var s=''; for(;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s; return s; }
  function fmt(t, pat) { return Utilities.formatDate(new Date(t),TZ,pat || 'yyyy-MM-dd HH:mm:ss'); }
  function day(t) { return fmt(t,'yyyy-MM-dd'); }
  function stamp() { return fmt(Date.now()); }
  function epoch(v) {
    if(v instanceof Date)return v.getTime();
    if(typeof v === 'number')return Math.round((v-25569)*86400000-9*3600000);
    var s=text(v).normalize('NFKC').replace(/\u3000/g,' ').replace(/\//g,'-');
    var m=/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
    if(!m)return NaN;
    var ds=m[1]+'-'+('0'+m[2]).slice(-2)+'-'+('0'+m[3]).slice(-2), hh=+(m[4]||0), mm=+(m[5]||0), ss=+(m[6]||0);
    if(hh>23||mm>59||ss>59)return NaN;
    var t=Date.parse(ds+'T'+('0'+hh).slice(-2)+':'+('0'+mm).slice(-2)+':'+('0'+ss).slice(-2)+'+09:00');
    return Number.isFinite(t)&&day(t)===ds?t:NaN;
  }
  function iso(v) { var t=epoch(v); if(!Number.isFinite(t))throw Error('Invalid date/time: '+text(v));return day(t); }
  function plus(d,n) { return day(epoch(d)+n*86400000); }
  function dow(d) { return new Date(d+'T12:00:00+09:00').getUTCDay(); }
  function monday(d) { return plus(d,-((dow(d)+6)%7)); }
  function clock(v) { var s=v instanceof Date?fmt(v,'HH:mm'):text(v);if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))throw Error('HH:mm required: '+s);return (+s.slice(0,2))*60+(+s.slice(3)); }
  function hhmm(n) { return ('0'+Math.floor(n/60)).slice(-2)+':'+('0'+n%60).slice(-2); }
  function blank(v) { return text(v)===''; }
  function numeric(v) { return typeof v!=='boolean'&&!blank(v)&&Number.isInteger(Number(v))&&Number(v)>=0; }
  function formulaError(v) { return /^#(?:REF!|DIV\/0!|VALUE!|N\/A|NAME\?|NUM!|ERROR!|SPILL!|CALC!|NULL!)/.test(text(v)); }
  function at(g,r,c) { return (g[r-1]||[])[c-1] == null ? '' : g[r-1][c-1]; }
  function business(d,hol) { return dow(d)>0&&dow(d)<6&&hol.indexOf(d)<0; }
  function deadline(t,hol) { var d=plus(day(t),1), n=0;while(!business(d,hol)){d=plus(d,1);if(++n>370)throw Error('No business day');}return epoch(d+' '+DEADLINE_TIME); }
  function withLock(fn) {
    var l=LockService.getScriptLock();if(!l.tryLock(5000)){var s='BUSY: \u5225\u306e\u51e6\u7406\u304c\u5b9f\u884c\u4e2d\u3067\u3059\u3002\u624b\u52d5\u64cd\u4f5c\u306f\u7d42\u4e86\u5f8c\u306b\u518d\u5b9f\u884c\u3002\u5b9a\u671f\u51e6\u7406\u306f\u6b21\u56de\u306b\u518d\u78ba\u8a8d\u3057\u307e\u3059\u3002';console.log(s);return s;}
    try{ctx=null;runtime={started:Date.now(),writes:0,reads:0};return fn();}finally{l.releaseLock();}
  }
  function budget() { return Date.now()-runtime.started<MAX_MS&&runtime.writes<MAX_WRITES; }
  function readRows(sh,w) { var n=sh.getLastRow();return n<2?[]:sh.getRange(2,1,n-1,w).getValues(); }
  function ensureHeader(sh,expected) { if(!sh||sh.getRange(1,1,1,expected.length).getValues()[0].join('|')!==expected.join('|'))throw Error('Unexpected sheet/header: '+(sh?sh.getName():'missing')); }
  function load() {
    if(ctx)return ctx;
    var b=SpreadsheetApp.openById(BOOK_ID),cs=b.getSheetByName(N.config),ps=b.getSheetByName(N.people),ls=b.getSheetByName(N.logs);
    ensureHeader(cs,['\u8a2d\u5b9a\u540d','\u8a2d\u5b9a\u5024','\u8aac\u660e']);
    ensureHeader(ps,['\u62c5\u5f53\u8005','\u5f79\u5272','Chatwork_ID','\u30eb\u30fc\u30e0ID','\u6709\u52b9']);
    ensureHeader(ls,['\u30ad\u30fc','\u65e5\u6642','\u7a2e\u5225','\u62c5\u5f53\u8005','\u30eb\u30fc\u30e0ID','\u72b6\u614b','\u9001\u4fe1\u5148ID','\u672c\u6587\u30fb\u8981\u70b9','\u6280\u8853\u60c5\u5831','\u4fdd\u5b58\u30c7\u30fc\u30bf']);
    var config={},cr=readRows(cs,3);cr.forEach(function(r){if(text(r[0]))config[text(r[0])]=r[1];});
    var people=readRows(ps,5).filter(function(r){return text(r[0])&&(r[4]===true||text(r[4])==='ON');}).map(function(r){return {name:text(r[0]),role:text(r[1]),id:text(r[2]),room:text(r[3])};});
    var names={},ids={};people.forEach(function(p){if(names[p.name]||ids[p.id]||!id(p.id))throw Error('Duplicate/invalid person: '+p.name);names[p.name]=true;ids[p.id]=true;});
    var hol=blank(config.HOLIDAYS)?[]:text(config.HOLIDAYS).split(/[\s,\u3001]+/).filter(Boolean).map(iso);
    ctx={book:b,cs:cs,ls:ls,config:config,configRows:cr,people:people,staff:people.filter(function(p){return p.role!==N.executive;}),managers:people.filter(function(p){return p.role===N.manager;}),holidays:hol,logs:readRows(ls,10),sheets:{},periods:[],repairs:[]};
    b.getSheets().forEach(function(sh){if(!/^\d{4}\.\d{1,2}\u6708\u9031\u6b21$/.test(sh.getName()))return;
      var g=sh.getRange(1,1,74,18).getValues(),name=sh.getName();
      if(at(g,8,4)!=='1\u9031\u76ee\u6a19'||at(g,44,1)!==N.control)throw Error('Unsupported monthly layout: '+name);
      if(at(g,1,1)!==N.top){if(name==='2026.10\u6708\u9031\u6b21'&&at(g,1,1)===1)ctx.repairs.push({sheet:name,a1:'A1',old:1,value:N.top});else throw Error(name+'!A1: \u898b\u51fa\u3057\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044');}
      ctx.sheets[name]={sh:sh,g:g};
      for(var i=1;i<=5;i++){var col=1+i*3,v=at(g,45,col);if(blank(v))continue;
        var start=iso(v),end=blank(at(g,53,col))?plus(monday(start),4):iso(at(g,53,col));
        if(end<start||epoch(end)-epoch(start)>30*86400000)throw Error(name+': invalid period');
        if(at(g,8,col)!==i+'\u9031\u76ee\u6a19'||at(g,8,col+1)!==i+'\u9031\u7d50\u679c')throw Error(name+': invalid weekly columns');
        ctx.periods.push({sheet:name,sheetId:sh.getSheetId(),index:i,col:col,week:start,end:end,approved:at(g,5,col)===true});
      }
    });
    ctx.periods.sort(function(a,b){return a.week.localeCompare(b.week);});
    ctx.periods.forEach(function(p,i){if(i&&p.week<=ctx.periods[i-1].end)throw Error('Overlapping periods: '+p.week);});
    return ctx;
  }
  function label(p) { return p.sheet+' \u7b2c'+p.index+'\u9031 <'+p.week+' - '+p.end+'>'; }
  function previous(p,c) { var a=c.periods.filter(function(q){return q.end<p.week;});return a.length?a[a.length-1]:null; }
  function parentInstalled() { return typeof WKM_APP!=='undefined'&&WKM_APP._test&&typeof WKM_APP._test.sourceOffset==='function'&&WKM_APP._test.TOP_TITLE===N.top&&WKM_APP._test.RUNNING==='\u7a3c\u50cd\uff08v'+PARENT_VERSION+'\uff09'; }
  function parentReady(c) { return parentInstalled()&&text(c.config.VERSION)===PARENT_VERSION&&text(c.config.STATUS)==='\u7a3c\u50cd\uff08v'+PARENT_VERSION+'\uff09'&&prop().getProperty('WKM_ACTIVE')==='1'&&prop().getProperty('WKM_ACTIVE_VERSION')===PARENT_VERSION; }
  function route(c) {
    return JSON.stringify({common:text(c.config.DEFAULT_ROOM_ID)||prop().getProperty('CHATWORK_ROOM_ID')||'',manager:text(c.config.MANAGER_ROOM_ID),executive:text(c.config.EXEC_ROOM_ID),people:readRows(c.book.getSheetByName(N.people),5).filter(function(r){return text(r[0]);}).map(function(r){return [text(r[0]),text(r[1]),text(r[2]),text(r[3]),r[4]===true||text(r[4])==='ON'];})});
  }
  function destination(p,manager,c) { var room=manager?text(c.config.MANAGER_ROOM_ID):(p.room||text(c.config.DEFAULT_ROOM_ID)||prop().getProperty('CHATWORK_ROOM_ID')||'');if(!id(room)||!id(p.id))throw Error('Invalid destination: '+p.name);return {name:p.name,id:p.id,room:room}; }
  function token() { var t=PropertiesService.getUserProperties().getProperty('WKM_CHATWORK_TOKEN')||prop().getProperty('WKM_CHATWORK_TOKEN')||prop().getProperty('CHATWORK_TOKEN');if(!t)throw Error('Existing Chatwork API token is missing');return t; }
  function api(path,method,payload) {
    if(!/^\/rooms\/\d+\/(?:members|messages(?:\/\d+|\?force=1)?|tasks(?:\/\d+(?:\/status)?)?)$/.test(path))throw Error('Invalid API path');
    var opt={method:method||'get',headers:{'X-ChatWorkToken':token()},muteHttpExceptions:true};
    if(payload){opt.contentType='application/x-www-form-urlencoded';opt.payload=Object.keys(payload).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(payload[k]);}).join('&');}
    var ret=UrlFetchApp.fetch('https://api.chatwork.com/v2'+path,opt),code=ret.getResponseCode();
    if(code<200||code>=300){var e=Error('Chatwork HTTP '+code+' '+path);e.http=code;throw e;}
    if(code===204)return [];
    return JSON.parse(ret.getContentText()||'{}');
  }
  function latest(c,key) { for(var i=c.logs.length-1;i>=0;i--)if(text(c.logs[i][0])===key)return {row:i+2,data:c.logs[i]};return null; }
  function log(c,key,kind,d,status,remote,body,info,meta) {
    var a=[key,stamp(),kind,d?d.name:'',d?d.room:'',status,text(remote),body||'',info||'',meta?JSON.stringify(meta):''];
    var n=c.ls.getLastRow()+1;if(n>c.ls.getMaxRows())c.ls.insertRowsAfter(c.ls.getMaxRows(),200);
    c.ls.getRange(n,7).setNumberFormat('@');c.ls.getRange(n,1,1,10).setValues([a.map(safe)]);c.logs.push(a);return {row:n,data:a};
  }
  function change(c,entry,col,values) { c.ls.getRange(entry.row,col,1,values.length).setValues([values.map(safe)]);for(var i=0;i<values.length;i++)entry.data[col-1+i]=values[i]; }
  function note(c,key,body,meta) { if(!latest(c,key))log(c,key,'TASK_ASSIST',null,'NOTICE','',body,'',meta); }
  function sendOnce(c,key,kind,d,body,dueAt,meta) {
    var old=latest(c,key);if(old&&old.data[5]!=='RETRY_APPROVED')return old.data[5]==='SENT'?text(old.data[6]):null;
    if(!budget())return null;
    runtime.writes++;
    var task=dueAt!=null,payload=task?{body:body,to_ids:d.id,limit:Math.floor(dueAt/1000),limit_type:'time'}:{body:'[To:'+d.id+'] '+esc(d.name)+'\u3055\u3093\n'+body};
    if(payload.body.length>60000)throw Error('Message too long');
    var entry=log(c,key,kind,d,'SENDING','',body,'',meta);SpreadsheetApp.flush();Utilities.sleep(1300);
    try{
      var r=api('/rooms/'+d.room+(task?'/tasks':'/messages'),'post',payload),remote=task?(r.task_ids||[])[0]:r.message_id;
      if(!id(remote)){change(c,entry,6,['UNKNOWN']);change(c,entry,9,['\u6210\u5426\u4e0d\u660e\uff1aChatwork\u3067\u78ba\u8a8d']);return null;}
      change(c,entry,6,['SENT',String(remote)]);if(task)change(c,entry,9,['open']);return String(remote);
    }catch(e){change(c,entry,6,[e.http===429?'RETRY_APPROVED':e.http>=400&&e.http<500?'FAILED':'UNKNOWN']);change(c,entry,9,[e.http?'HTTP '+e.http:'\u6210\u5426\u4e0d\u660e\uff1a\u81ea\u52d5\u518d\u6295\u7a3f\u3057\u307e\u305b\u3093']);if(e.http===401||e.http===403)throw e;return null;}
  }
  function rowsFor(g,name) { var section='',a=[];g.slice(8,42).forEach(function(r,j){if(N.metrics.indexOf(text(r[0]))>=0)section=text(r[0]);else if(text(r[0])===N.review)section='';else if(section&&text(r[0])===name)a.push({row:j+9,metric:section,data:r});});return a; }
  function feedbackCell(p,name,c) { if(!p)return null;var g=c.sheets[p.sheet].g,i=g.findIndex(function(r){return text(r[0])===N.review;});if(i<0)return null;for(var j=i+1;j<42;j++)if(text(at(g,j+1,1))===name)return {row:j+1,col:p.col+2,value:at(g,j+1,p.col+2)};return null; }
  function audit(p,event,c) {
    var missing=[],technical=[],g=c.sheets[p.sheet].g,prev=previous(p,c),names={};
    function add(arr,who,what,sheet,row,col){var ref=sheet+'!'+letter(col)+row,key=who+'|'+what+'|'+ref;if(names[key])return;names[key]=true;arr.push({name:who,item:what,ref:ref,sheet:sheet,row:row,col:col});}
    function value(who,what,sheet,row,col,v,isNum){if(blank(v))add(missing,who,what,sheet,row,col);else if(formulaError(v)||isNum&&!numeric(v))add(technical,who,what+'\uff1a\u5024\u30fb\u6570\u5f0f\u306e\u78ba\u8a8d',sheet,row,col);}
    c.staff.forEach(function(person){var rr=rowsFor(g,person.name);if(!rr.length){add(technical,person.name,'\u62c5\u5f53\u6307\u6a19\u306e\u884c\u304c\u898b\u3064\u304b\u308a\u307e\u305b\u3093',p.sheet,8,1);return;}
      rr.forEach(function(r){value(person.name,r.metric+' \u6708\u76ee\u6a19',p.sheet,r.row,2,r.data[1],true);value(person.name,r.metric+' \u9031\u76ee\u6a19',p.sheet,r.row,p.col,r.data[p.col-1],true);
        for(var w=1;w<p.index;w++)value(person.name,r.metric+' \u7b2c'+w+'\u9031\u7d50\u679c',p.sheet,r.row,2+w*3,r.data[1+w*3],true);
      });
      if(prev){var actions=rowsFor(c.sheets[prev.sheet].g,person.name),valid=actions.filter(function(r){return !blank(r.data[prev.col+1])&&!formulaError(r.data[prev.col+1]);});
        actions.filter(function(r){return formulaError(r.data[prev.col+1]);}).forEach(function(r){add(technical,person.name,'\u884c\u52d5\u6b04\u306e\u6570\u5f0f\u30a8\u30e9\u30fc',prev.sheet,r.row,prev.col+2);});
        if(!valid.length){if(actions.length&&!actions.some(function(r){return formulaError(r.data[prev.col+1]);}))add(missing,person.name,'\u4eca\u9031\u3084\u308b\u884c\u52d5\uff08\u524d\u9031\u306e\u300c\u6765\u9031\u300d\u6b04\u304b\u30891\u4ef6\u4ee5\u4e0a\uff09',prev.sheet,actions[0].row,prev.col+2);else if(!actions.length)add(technical,person.name,'\u524d\u9031\u306e\u884c\u52d5\u53d6\u5f97\u5143\u3092\u78ba\u8a8d',prev.sheet,8,prev.col+2);}
      }else add(technical,person.name,'\u524d\u9031\u306e\u884c\u52d5\u53d6\u5f97\u5143\u304c\u672a\u8a2d\u5b9a',p.sheet,49,p.col);
      // Current results are not mandatory before their end-of-period deadline.
      var endDue=epoch(p.end+' '+hhmm(clock(c.config.FRIDAY_TIME||'17:30')));
      if(event.at>=endDue)rr.forEach(function(r){value(person.name,r.metric+' \u671f\u9593\u5168\u4f53\u306e\u7d50\u679c',p.sheet,r.row,p.col+1,r.data[p.col],true);});
      if(event.type==='MEETING'){
        var review=day(event.at)<p.week?prev:p,reviewDue=review&&epoch(review.end+' '+hhmm(clock(c.config.FRIDAY_TIME||'17:30')));
        if(review&&event.at>=reviewDue){var fr=feedbackCell(review,person.name,c);if(fr)value(person.name,'\u632f\u308a\u8fd4\u308a',review.sheet,fr.row,fr.col,fr.value,false);}
      }
    });
    var mtg=at(g,2,p.col),futureMeeting=!blank(mtg)&&Number.isFinite(epoch(mtg))&&epoch(mtg)>event.at;
    if(text(c.config.REVIEW_MODE||'MEETING')==='MEETING'&&blank(mtg))add(missing,'\u5171\u901a','\u9031\u6b21MTG\u7d42\u4e86\u4e88\u5b9a\u65e5\u6642',p.sheet,2,p.col);
    else if(!blank(mtg)&&!Number.isFinite(epoch(mtg)))add(technical,'\u5171\u901a','MTG\u65e5\u6642\u306e\u5f62\u5f0f',p.sheet,2,p.col);
    // Do not label an unfinished future meeting as negligence.
    if(!p.approved&&!futureMeeting)add(missing,'\u5171\u901a','MTG\u7d42\u4e86\u30fb\u5165\u529b\u78ba\u8a8d\uff08\u5ef6\u9577\u4e2d\u306a\u3089\u65e5\u7a0b\u78ba\u8a8d\uff09',p.sheet,5,p.col);
    // Optional review dates are not mandatory, but malformed/duplicate dates
    // are technical problems rather than staff negligence.
    var reviewDates={};[68,70,72].forEach(function(r){var v=at(g,r,p.col);if(blank(v))return;
      var t=epoch(v),shownRow=r===68?3:r;
      if(!Number.isFinite(t)){add(technical,'\u5171\u901a','\u9031\u4e2d\u901a\u77e5\u65e5\u6642\u306e\u5f62\u5f0f',p.sheet,shownRow,p.col);return;}
      var d=day(t),min=clock(fmt(t,'HH:mm'));if(d<p.week||d>p.end||!business(d,c.holidays)||min<420||min>1200)add(technical,'\u5171\u901a','\u9031\u4e2d\u901a\u77e5\u65e5\u6642\uff1a\u5bfe\u8c61\u671f\u9593\u30fb\u55b6\u696d\u65e5\u30fb\u6642\u523b\u3092\u78ba\u8a8d',p.sheet,shownRow,p.col);
      if(reviewDates[d])add(technical,'\u5171\u901a','\u540c\u3058\u65e5\u306e\u9031\u4e2d\u901a\u77e5\u304c\u91cd\u8907',p.sheet,shownRow,p.col);reviewDates[d]=true;
    });
    if(event.type==='MEETING'&&event.slot>1){var readyRow=[56,60,64][event.slot-1];if(at(g,readyRow,p.col)!==true)add(missing,'\u5171\u901a','\u8ffd\u52a0MTG\u7d42\u4e86\u30fb\u5165\u529b\u78ba\u8a8d',p.sheet,readyRow,p.col);}
    return {missing:missing,technical:technical,approvalPending:!p.approved,futureMeeting:futureMeeting};
  }
  function events(p,c) {
    var ds=[],es=[],seen={},weeks={},g=c.sheets[p.sheet].g;for(var d=p.week;d<=p.end;d=plus(d,1))if(business(d,c.holidays))ds.push(d);
    function add(type,date,min,slot){var key=type+'|'+date;if(seen[key])return;seen[key]=true;es.push({type:type,date:date,at:epoch(date+' '+hhmm(min)),slot:slot||0});}
    if(!ds.length)return [];
    add('OPEN',ds[0],clock(c.config.MONDAY_TIME));ds.forEach(function(d){var w=monday(d);(weeks[w]||(weeks[w]=[])).push(d);});
    Object.keys(weeks).sort().forEach(function(w){var a=weeks[w];if(a[0]!==ds[0])add('MON',a[0],clock(c.config.MONDAY_TIME));var wd=plus(w,2),fr=plus(w,4);
      if(wd>=p.week&&wd<=p.end){var next=a.find(function(d){return d>=wd;});if(next&&next!==ds[0])add('WED',next,clock(c.config.WED_TIME));}
      if(text(c.config.REVIEW_MODE)==='FIXED'&&fr>=p.week&&fr<=p.end){var b=a.filter(function(d){return d<=fr;});if(b.length)add('FRI',b[b.length-1],clock(c.config.FRIDAY_TIME));}
    });
    if(text(c.config.REVIEW_MODE)==='FIXED'){es=es.filter(function(e){return e.type!=='FRI'||e.date!==ds[ds.length-1];});add('CLOSE',ds[ds.length-1],clock(c.config.FRIDAY_TIME));}
    var custom=[68,70,72].map(function(r,i){return {v:at(g,r,p.col),slot:i+1};}).filter(function(x){return !blank(x.v);});
    if(custom.length){es=es.filter(function(e){return e.type!=='WED';});Object.keys(seen).forEach(function(k){if(k.indexOf('WED|')===0)delete seen[k];});custom.forEach(function(x){var t=epoch(x.v);if(!Number.isFinite(t))return;var date=day(t),min=clock(fmt(t,'HH:mm'));if(custom.filter(function(z){var q=epoch(z.v);return Number.isFinite(q)&&day(q)===date;}).length>1)return;if(date<p.week||date>p.end||!business(date,c.holidays)||min<420||min>1200)return;add('WED',date,min,x.slot);});}
    if(text(c.config.REVIEW_MODE||'MEETING')==='MEETING')[55,59,63].forEach(function(r,i){var v=at(g,r,p.col);if(blank(v))return;var t=epoch(v);if(!Number.isFinite(t))return;var date=day(t);if(date<plus(p.week,-21)||date>plus(p.end,7))return;var delay=Number(c.config.MEETING_DELAY_MINUTES);if(!Number.isInteger(delay)||delay<0||delay>180)throw Error('Invalid meeting delay');t+=delay*60000;es.push({type:'MEETING',date:day(t),at:t,slot:i+1});});
    return es.sort(function(a,b){return a.at-b.at;});
  }
  function eventKey(p,e) { return 'TA_AUDIT1|'+p.week+'|'+e.type+'|'+(e.type==='MEETING'?e.slot:e.date); }
  function itemLines(items) { return items.map(function(x){return '- '+esc(x.name)+': '+esc(x.item)+' / '+x.ref;}).join('\n'); }
  function sheetUrl(p,cell) { return 'https://docs.google.com/spreadsheets/d/'+BOOK_ID+'/edit#gid='+p.sheetId+'&range='+encodeURIComponent(cell||'A1:O8'); }
  function warningBody(plan,technical) {
    var a=plan.audit,items=technical?a.technical:a.missing;
    return [(technical?'\u3010\u8981\u78ba\u8a8d\uff1a\u9031\u6b21\u7ba1\u7406\u8868\u306e\u6280\u8853\u30a8\u30e9\u30fc\u3011':'\u3010\u8981\u5bfe\u5fdc\uff1a\u9031\u6b21\u7ba1\u7406\u8868\u306e\u672a\u5165\u529b\u3011'),label(plan.p),
      '\u78ba\u8a8d\u6642\u523b: '+fmt(plan.checkedAt), '\u901a\u77e5\u7a2e\u985e: '+plan.event.type, '',itemLines(items),'',
      technical?'\u53c2\u7167\u5207\u308c\u30fb\u5165\u529b\u5f62\u5f0f\u30fb\u53d6\u5f97\u5143\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044\u3002\u62c5\u5f53\u8005\u306e\u5165\u529b\u6020\u6162\u3068\u306f\u5224\u65ad\u3057\u3066\u3044\u307e\u305b\u3093\u3002':'\u90e8\u9577\u3068\u3057\u3066\u3001\u62c5\u5f53\u8005\u3078\u306e\u5165\u529b\u6307\u793a\u3068\u4fee\u6b63\u5185\u5bb9\u306e\u78ba\u8a8d\u3092\u884c\u3063\u3066\u304f\u3060\u3055\u3044\u3002\u672a\u5165\u529b\u306e\u7406\u7531\u3068\u6b21\u56de\u306e\u4e88\u9632\u65b9\u6cd5\u3082\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044\u3002',
      technical?'':'\u4fee\u6b63\u78ba\u8a8d\u671f\u9650: '+fmt(plan.dueAt,'yyyy-MM-dd HH:mm')+'\uff08\u521d\u671f\u8a2d\u5b9a\uff1a\u7fcc\u55b6\u696d\u65e512\u6642\uff09',
      '\u203b\u672a\u5165\u529b\u30920\u306b\u3057\u305f\u308a\u3001\u672a\u78ba\u8a8d\u306e\u5185\u5bb9\u3092\u78ba\u8a8d\u6e08\u307f\u306b\u3057\u306a\u3044\u3067\u304f\u3060\u3055\u3044\u3002',sheetUrl(plan.p)].filter(function(s){return s!=='';}).join('\n');
  }
  function auditEvents(c) {
    var now=Date.now(),cutoff=Number(prop().getProperty(PREFIX+'CUTOVER')||now),start=prop().getProperty('WKM_START_PERIOD')||'';
    c.periods.filter(function(p){return p.week>=start&&p.week<=plus(day(now),21)&&p.end>=plus(day(now),-7);}).forEach(function(p){events(p,c).forEach(function(e){
      var key=eventKey(p,e),old=latest(c,key),plan;
      if(old){if(old.data[5]==='CLEAR')return;try{plan=JSON.parse(old.data[9]);}catch(err){throw Error('Corrupt audit ledger: '+key);}}
      else{if(e.at<cutoff||now<e.at||now-e.at>86400000)return;var a=audit(p,e,c);if(!a.missing.length&&!a.technical.length){log(c,key,'INPUT_AUDIT',null,'CLEAR','','\u672a\u5165\u529b\u30fb\u6280\u8853\u30a8\u30e9\u30fc\u306a\u3057','',null);return;}
        plan={p:p,event:e,checkedAt:now,dueAt:deadline(now,c.holidays),audit:a};log(c,key,'INPUT_AUDIT',null,'SAVED','','\u672a\u5165\u529b\u78ba\u8a8d\u306e\u5185\u5bb9\u3092\u4fdd\u5b58','',plan);}
      if(!budget())return;
      c.managers.forEach(function(m){var dest=destination(m,true,c),base=key+'|'+m.id;
        if(plan.audit.missing.length){var body=warningBody(plan,false);sendOnce(c,base+'|NOTICE','INPUT_ALERT',dest,body,null,plan);
          sendOnce(c,base+'|TASK','FIX_TASK',dest,'\u3010\u672a\u5165\u529b\u306e\u4fee\u6b63\u78ba\u8a8d\u3011\n'+body+'\n\n\u4fee\u6b63\u3055\u308c\u305f\u5185\u5bb9\u3092\u78ba\u8a8d\u3057\u3066\u304b\u3089\u3001\u3053\u306e\u30bf\u30b9\u30af\u3092\u5b8c\u4e86\u306b\u3057\u3066\u304f\u3060\u3055\u3044\u3002',plan.dueAt,{auditKey:key,dueAt:plan.dueAt});}
        if(plan.audit.technical.length)sendOnce(c,base+'|TECH','TECH_ALERT',dest,warningBody(plan,true),null,{auditKey:key});
      });
    });});
  }
  function replyMeta(c,r) {
    var a=text(r[0]).split('|');if(a.length!==4||a[0]!=='WED4'||r[5]!=='SENT'||!id(r[6]))return null;
    if(a[3]!==text(r[3]))return null;var p=c.people.find(function(x){return x.name===text(r[3])&&x.role!==N.executive;});if(!p)return null;
    var d=destination(p,false,c);if(d.room!==text(r[4]))return null;
    var sent=epoch(r[1]),cut=Number(prop().getProperty(PREFIX+'CUTOVER')||Date.now());if(!Number.isFinite(sent)||sent<cut||Date.now()-sent>REPLY_LOOKBACK_DAYS*86400000)return null;
    return {week:a[1],date:a[2],prompt:text(r[6]),promptAt:sent,room:d.room,name:p.name,accountId:p.id,dueAt:deadline(sent,c.holidays)};
  }
  function replyBody(m) {
    return ['\u3010\u9031\u4e2d\u632f\u308a\u8fd4\u308a\u3078\u306e\u8fd4\u4fe1\u3011','\u5bfe\u8c61: '+m.week+'\u958b\u59cb\u306e\u7ba1\u7406\u671f\u9593 / '+m.date+'\u306e\u901a\u77e5','',
      '\u4e0b\u306e\u901a\u77e5\u3092\u958b\u304d\u3001\u300c\u8fd4\u4fe1\u300d\u3067\u72b6\u6cc1\u3092\u9001\u3063\u3066\u304f\u3060\u3055\u3044\u3002','\u9806\u8abf / \u8981\u8abf\u6574 / \u8981\u652f\u63f4',
      '\u8981\u8abf\u6574: \u5909\u3048\u308b\u884c\u52d5\u3092\u4e00\u8a00\u3002\u8981\u652f\u63f4: \u56f0\u308a\u4e8b\u3068\u5e0c\u671b\u671f\u9650\u3092\u4e00\u8a00\u3002',
      'https://www.chatwork.com/#!rid'+m.room+'-'+m.prompt,'TaskAssist:reply:'+m.prompt+':'+m.accountId,'', '\u8fd4\u4fe1\u671f\u9650: '+fmt(m.dueAt,'yyyy-MM-dd HH:mm')+'\uff08\u7fcc\u55b6\u696d\u65e512\u6642\uff09',
      '\u6709\u52b9\u306a\u8fd4\u4fe1\u3092\u53d6\u5f97\u3067\u304d\u308b\u3068\u81ea\u52d5\u3067\u5b8c\u4e86\u66f4\u65b0\u3057\u307e\u3059\u3002\u53cd\u6620\u3055\u308c\u306a\u3044\u5834\u5408\u306f\u8fd4\u4fe1\u5f8c\u306b\u624b\u52d5\u3067\u5b8c\u4e86\u306b\u3057\u3066\u304f\u3060\u3055\u3044\u3002','\u203b\u884c\u52d5\u30bf\u30b9\u30af\u306e\u5b8c\u4e86\u30fb\u76ee\u6a19\u9054\u6210\u3068\u306f\u5225\u306e\u30bf\u30b9\u30af\u3067\u3059\u3002'].join('\n');
  }
  function makeReplyTasks(c) {
    c.logs.slice().forEach(function(r){if(!budget())return;var m=replyMeta(c,r);if(!m)return;
      var key='REPLY_TASK1|'+m.room+'|'+m.prompt+'|'+m.accountId,old=latest(c,key);if(old){try{m=JSON.parse(old.data[9]);}catch(e){throw Error('Corrupt reply task ledger');}}
      sendOnce(c,key,'REPLY_TASK',{name:m.name,id:m.accountId,room:m.room},replyBody(m),m.dueAt,m);
    });
  }
  function validReply(msg,m) {
    var sent=Number(msg.send_time||0)*1000;if(text((msg.account||{}).account_id)!==m.accountId||!Number.isFinite(sent)||sent<m.promptAt||sent>Date.now()+300000)return false;
    var body=text(msg.body).replace(/\[qt\][\s\S]*?\[\/qt\]/g,'');
    var link=new RegExp('\\[rp\\s+[^\\]]*\\bto='+m.room+'-'+m.prompt+'(?:\\s|\\])');
    if(!link.test(body))return false;
    body=body.replace(/\[(?:rp[^\]]*|To:\d+)\][^\n]*/g,function(part){var tail=part.replace(/^\[[^\]]*\]/,'').trim();return N.statuses.some(function(s){return tail.indexOf(s)===0;})?tail:'';}).trim();
    return N.statuses.some(function(s){if(body.indexOf(s)!==0)return false;var tail=body.slice(s.length);return !tail||/^[\s\u3002:\uff1a\u3001!\uff01]/.test(tail)||/^\u3067\u3059(?:[\s\u3002!\uff01]|$)/.test(tail);});
  }
  function completeReplies(c) {
    if(!AUTO_COMPLETE_REPLIES)return;
    var map={},messages={},count=0;c.logs.forEach(function(r,i){if(r[2]==='REPLY_TASK')map[r[0]]={row:i+2,data:r};});
    Object.keys(map).forEach(function(key){var entry=map[key],r=entry.data;if(r[5]!=='SENT'||r[8]==='done'||r[8]==='deleted'||!budget()||count>=12)return;
      var m;try{m=JSON.parse(r[9]);}catch(e){return;}if(!m||Date.now()-m.promptAt>REPLY_LOOKBACK_DAYS*86400000)return;
      var current=c.people.find(function(p){return p.name===m.name&&p.id===m.accountId;});if(!current||destination(current,false,c).room!==m.room)return;
      if(!Object.prototype.hasOwnProperty.call(messages,m.room)){try{messages[m.room]=api('/rooms/'+m.room+'/messages?force=1');if(!Array.isArray(messages[m.room]))throw Error('Unexpected messages');}catch(e){messages[m.room]=null;note(c,'TA_REPLY_READ|'+day(Date.now())+'|'+m.room,'\u8fd4\u4fe1\u53d6\u5f97\u5931\u6557\uff1a\u672a\u8fd4\u4fe1\u3068\u306f\u5224\u65ad\u3057\u307e\u305b\u3093\u3002',{http:e.http||0});}}
      var list=messages[m.room];if(!list)return;var msg=list.find(function(x){return validReply(x,m);});
      if(!msg){if(list.length>=100)note(c,'TA_REPLY_LIMIT|'+day(Date.now())+'|'+m.room,'\u8fd4\u4fe1\u53d6\u5f97\u4e0a\u9650100\u4ef6\u3002\u53d6\u5f97\u3067\u304d\u306a\u3044\u8fd4\u4fe1\u306f\u624b\u52d5\u78ba\u8a8d\u3002\u672a\u8fd4\u4fe1\u3068\u65ad\u5b9a\u3057\u307e\u305b\u3093\u3002');return;}
      count++;runtime.writes++;Utilities.sleep(1300);
      try{var remoteTask=api('/rooms/'+m.room+'/tasks/'+text(r[6]));if(text(remoteTask.body).indexOf('TaskAssist:reply:'+m.prompt+':'+m.accountId)<0)throw Error('Task identity mismatch');if(['open','done'].indexOf(remoteTask.status)<0)throw Error('Unknown task status');if(remoteTask.status!=='done')api('/rooms/'+m.room+'/tasks/'+text(r[6])+'/status','put',{body:'done'});change(c,entry,9,['done']);note(c,'TA_REPLY_DONE|'+key,'\u8fd4\u4fe1\u3092\u78ba\u8a8d\u3057\u3001\u8fd4\u4fe1\u30bf\u30b9\u30af\u3092\u5b8c\u4e86\u306b\u66f4\u65b0',{replyId:text(msg.message_id),taskId:text(r[6])});}
      catch(e){if(e.http===404)change(c,entry,9,['deleted']);else change(c,entry,9,['\u8fd4\u4fe1\u691c\u77e5\u6e08\u307f\u30fb\u5b8c\u4e86\u66f4\u65b0\u4fdd\u7559']);note(c,'TA_REPLY_UPDATE|'+day(Date.now())+'|'+key,'\u8fd4\u4fe1\u306f\u78ba\u8a8d\u6e08\u307f\u3002\u30bf\u30b9\u30af\u5b8c\u4e86\u66f4\u65b0\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044\u3002',{http:e.http||0});}
    });
  }
  function setStatus(c,value) { var key='TASK_ASSIST_STATUS',i=c.configRows.findIndex(function(r){return r[0]===key;});if(i>=0)c.cs.getRange(i+2,2).setValue(value);else{var n=c.cs.getLastRow()+1;if(n>c.cs.getMaxRows())c.cs.insertRowsAfter(c.cs.getMaxRows(),10);c.cs.getRange(n,1,1,3).setValues([[key,value,'\u8ffd\u52a0\u6a5f\u80fd\u306e\u307f\u3002\u65e2\u5b58\u306ev1.4.2\u3068\u306f\u5225\u306e\u958b\u59cb\u30fb\u505c\u6b62\u72b6\u614b\u3002']]);} }
  function verify(c) {
    if(!parentInstalled()||text(c.config.VERSION)!==PARENT_VERSION)throw Error('WKM 1.4.2 must remain installed in this same project');
    if(!parentReady(c))throw Error('\u65e2\u5b58\u306ev1.4.2\u304c\u7a3c\u50cd\u4e2d\u306e\u540c\u3058\u30d7\u30ed\u30b8\u30a7\u30af\u30c8\u3067\u958b\u59cb\u3057\u3066\u304f\u3060\u3055\u3044');
    if(!c.managers.length)throw Error('No enabled manager');
    if(prop().getProperty('WKM_ROUTES')!==route(c))throw Error('Base routes changed: run the existing WKM_connectionCheck / WKM_start first');
    var owner=Session.getEffectiveUser().getEmail();if(!owner||prop().getProperty('WKM_OWNER')!==owner)throw Error('Use the existing trigger owner account');
    var rooms={};c.people.filter(function(p){return p.role!==N.executive;}).forEach(function(p){[false].concat(p.role===N.manager?[true]:[]).forEach(function(m){var d=destination(p,m,c);if(!rooms[d.room])rooms[d.room]=api('/rooms/'+d.room+'/members');if(!Array.isArray(rooms[d.room])||!rooms[d.room].some(function(x){return String(x.account_id)===d.id;}))throw Error('Room membership mismatch: '+d.name);});});
    return owner;
  }
  function repairKnownControls(c) {
    c.repairs.forEach(function(x){var sh=c.sheets[x.sheet].sh;if(sh.getRange(x.a1).getValue()!==x.old)throw Error('Header changed during install');note(c,'TA_REPAIR|'+x.sheet+'|'+stamp(),'\u901a\u77e5\u5224\u5b9a\u306b\u5fc5\u8981\u306a\u898b\u51fa\u3057\u3092\u5fa9\u5143',x);sh.getRange(x.a1).setValue(x.value);if(sh.getRange(x.a1).getValue()!==x.value)throw Error('Header repair verification failed');});
    Object.keys(c.sheets).forEach(function(name){var sh=c.sheets[name].sh,validations=sh.getRange(2,4,2,15).getDataValidations();[4,7,10,13,16].forEach(function(col){[2,3].forEach(function(row){var cell=sh.getRange(row,col),r=validations[row-2][col-4];if(!r)return;var args=r.getCriteriaValues()||[];if(args.some(function(x){return String(x).indexOf('#REF!')>=0;})){var ref=letter(col)+row;note(c,'TA_VALIDATION|'+name+'|'+ref+'|'+stamp(),'\u65e5\u6642\u5165\u529b\u898f\u5247\u306e\u53c2\u7167\u3092\u5fa9\u5143',{sheet:name,ref:ref,old:args.map(String)});cell.setDataValidation(SpreadsheetApp.newDataValidation().requireFormulaSatisfied('=OR('+ref+'="",ISNUMBER('+ref+'))').setAllowInvalid(false).setHelpText('yyyy/mm/dd hh:mm').build());}});});});
    SpreadsheetApp.flush();
  }
  function start() { return withLock(function(){var c=load(),owner=verify(c);repairKnownControls(c);
    var current=ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='WKM_tasksTick';}),tr=current[0];
    if(!tr)tr=ScriptApp.newTrigger('WKM_tasksTick').timeBased().everyMinutes(5).create();
    current.slice(1).forEach(function(t){ScriptApp.deleteTrigger(t);});
    var first=prop().getProperty(PREFIX+'CUTOVER')||String(Date.now());prop().setProperties((function(){var a={};a[PREFIX+'ENABLED']='1';a[PREFIX+'CUTOVER']=first;a[PREFIX+'ROUTES']=route(c);a[PREFIX+'OWNER']=owner;a[PREFIX+'VERSION']=VERSION;a[PREFIX+'TRIGGER_ID']=tr.getUniqueId();return a;})());
    setStatus(c,'\u7a3c\u50cd\uff08\u8ffd\u52a0\u30bf\u30b9\u30af v'+VERSION+'\uff09');note(c,'TA_START|'+stamp(),'\u8fd4\u4fe1\u30bf\u30b9\u30af\u30fb\u672a\u5165\u529b\u901a\u77e5\u306e\u81ea\u52d5\u78ba\u8a8d\u3092\u958b\u59cb\u3002\u3053\u306e\u64cd\u4f5c\u3067\u306f\u6295\u7a3f\u3057\u3066\u3044\u307e\u305b\u3093\u3002',{version:VERSION,cutover:first});
    console.log('\u8ffd\u52a0\u30bf\u30b9\u30af\u6a5f\u80fd\u3092\u958b\u59cb\u3057\u307e\u3057\u305f\u3002\u65e2\u5b58\u306ev1.4.2\u306f\u5909\u66f4\u305b\u305a\u30015\u5206\u9593\u9694\u3067\u78ba\u8a8d\u3057\u307e\u3059\u3002\u5373\u6642\u6295\u7a3f\u306f\u884c\u3063\u3066\u3044\u307e\u305b\u3093\u3002');return 'STARTED';}); }
  function stop() { return withLock(function(){prop().deleteProperty(PREFIX+'ENABLED');ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='WKM_tasksTick';}).forEach(function(t){ScriptApp.deleteTrigger(t);});setStatus(load(),'\u505c\u6b62\uff08\u8ffd\u52a0\u6a5f\u80fd\u306e\u307f\uff09');console.log('\u8ffd\u52a0\u6a5f\u80fd\u3060\u3051\u505c\u6b62\u3057\u307e\u3057\u305f\u3002\u65e2\u5b58\u901a\u77e5\u306f\u5909\u66f4\u3057\u3066\u3044\u307e\u305b\u3093\u3002');return 'STOPPED';}); }
  // 連続停止だけを別プロパティで見守る。知らせの失敗は本来の処理に影響させない。
  function healthKind(e){var m=String(e&&e.message||e);return /Routing changed|Routes changed|Monthly header changed/i.test(m)?'設定の変更':/server error|Service[\s\S]*(?:timed out|failed|unavailable)/i.test(m)?'Google側':'そのほか';}
  function healthNotice(body){api('/rooms/'+(prop().getProperty('CHATWORK_ERROR_ROOM_ID')||'450349792')+'/messages','post',{body:'【週次の目標・行動の通知】タスク補助（5分ごと）'+body});}
  function healthFailure(kind){try{var p=prop(),k='WKM_HEALTH_TASKS_',n=Number(p.getProperty(k+'FAILURES')||0)+1;p.setProperty(k+'FAILURES',String(n));p.setProperty(k+'KIND',kind);if(n>=3&&p.getProperty(k+'NOTIFIED')!=='1'){healthNotice('が'+n+'回続けて止まりました（種類：'+kind+'）。実行数の画面で確かめてください：https://script.google.com/home/projects/'+ScriptApp.getScriptId()+'/executions');p.setProperty(k+'NOTIFIED','1');}}catch(ignore){}}
  function healthStart(){try{var p=prop(),k='WKM_HEALTH_TASKS_';if(p.getProperty(k+'RUNNING_AT'))healthFailure('時間切れ');p.setProperty(k+'RUNNING_AT',String(Date.now()));}catch(ignore){}}
  function healthFinish(ok,e){try{var p=prop(),k='WKM_HEALTH_TASKS_';p.deleteProperty(k+'RUNNING_AT');if(!ok){healthFailure(healthKind(e));return;}if(p.getProperty(k+'NOTIFIED')==='1'){try{healthNotice('が直りました（続けて止まっていた回数：'+Number(p.getProperty(k+'FAILURES')||0)+'）');}catch(ignore){}}p.deleteProperty(k+'FAILURES');p.deleteProperty(k+'KIND');p.deleteProperty(k+'NOTIFIED');}catch(ignore){}}
  function healthRun(fn){healthStart();var result;try{result=fn();}catch(e){healthFinish(false,e);throw e;}healthFinish(true);return result;}
  function tick() { return withLock(function(){return healthRun(function(){if(prop().getProperty(PREFIX+'ENABLED')!=='1')return 'DISABLED';var now=Date.now(),today=day(now),mins=clock(fmt(now,'HH:mm'));if(!business(today,[])||mins<420||mins>=1260)return 'OUTSIDE_HOURS';
    var last=Number(prop().getProperty(PREFIX+'LAST_WORK_AT'));if(last&&now-last<570000)return 'SKIP';var c=load();if(!parentReady(c))return 'BASE_STOPPED';if(prop().getProperty(PREFIX+'ROUTES')!==route(c)||prop().getProperty('WKM_ROUTES')!==route(c))throw Error('Routes changed: no tasks posted');if(c.repairs.length)throw Error('Monthly header changed: run WKM_tasksPreview / WKM_tasksStart');
    if(!business(today,c.holidays))return 'OUTSIDE_HOURS';
    /* 2026-10-14 まさしさん（案A）：「週中振り返りへの返信」のタスクは作らない（返信の受け取りと自動の完了はそのまま） */auditEvents(c);completeReplies(c);prop().setProperty(PREFIX+'LAST_TICK',stamp());prop().setProperty(PREFIX+'LAST_WORK_AT',String(Date.now()));console.log('Task Assist finished; writes='+runtime.writes);return 'OK';});}); }
  function preview() { return withLock(function(){var c=load(),today=day(Date.now()),p=c.periods.find(function(p){return p.week<=today&&p.end>=today;})||c.periods.find(function(p){return p.week>today;});if(!p)throw Error('No current/upcoming period');
    var e=events(p,c).find(function(e){return e.at>=Date.now();})||{type:'MON',date:today,at:Date.now()},a=audit(p,e,c),plan={p:p,event:e,checkedAt:Date.now(),dueAt:deadline(Date.now(),c.holidays),audit:a},out=[];
    c.repairs.forEach(function(r){out.push(['CHECK',r.sheet,r.a1,'\u958b\u59cb\u6642\u306b\u898b\u51fa\u3057\u3092\u5fa9\u5143\uff081 \u2192 \u9031\u6b21\u30b9\u30b1\u30b8\u30e5\u30fc\u30eb\u5165\u529b\uff09']);});
    out.push(['INFO',label(p),fmt(e.at,'yyyy-MM-dd HH:mm'),'\u4ee5\u4e0b\u306f\u78ba\u8a8d\u7528\u3067\u3059\u3002Chatwork\u3078\u306f\u9001\u4fe1\u3057\u3066\u3044\u307e\u305b\u3093\u3002']);
    if(a.missing.length){out.push(['INPUT_ALERT','\u90e8\u9577',fmt(plan.dueAt,'yyyy-MM-dd HH:mm'),warningBody(plan,false)]);out.push(['FIX_TASK','\u90e8\u9577',fmt(plan.dueAt,'yyyy-MM-dd HH:mm'),'\u4e0a\u8a18\u306e\u672a\u5165\u529b\u3092\u307e\u3068\u3081\u305f\u4fee\u6b63\u78ba\u8a8d\u30bf\u30b9\u30af1\u4ef6\u3002\u5185\u5bb9\u3092\u78ba\u8a8d\u3057\u305f\u90e8\u9577\u304c\u624b\u52d5\u3067\u5b8c\u4e86\u306b\u3057\u307e\u3059\u3002']);}else out.push(['CHECK','\u5fc5\u9808\u9805\u76ee','','\u78ba\u8a8d\u6642\u70b9\u306e\u672a\u5165\u529b\u306a\u3057']);
    if(a.technical.length)out.push(['TECH_ALERT','\u90e8\u9577','',warningBody(plan,true)]);
    if(a.approvalPending)out.push(['CHECK',p.sheet,letter(p.col)+'5','\u65e2\u5b58\u901a\u77e5\u306f\u5165\u529b\u78ba\u8a8d\u5f85\u3061\u3067\u3059\u3002\u8ffd\u52a0\u6a5f\u80fd\u306f\u81ea\u52d5\u3067\u30c1\u30a7\u30c3\u30af\u3057\u307e\u305b\u3093\u3002']);
    var we=events(p,c).find(function(e){return e.type==='WED'&&e.at>=Date.now();});
    if(we)c.staff.forEach(function(person){var dest=destination(person,false,c),m={week:p.week,date:we.date,prompt:'1234567890123456789',promptAt:we.at,room:dest.room,name:person.name,accountId:person.id,dueAt:deadline(we.at,c.holidays)};out.push(['REPLY_TASK',person.name,fmt(m.dueAt,'yyyy-MM-dd HH:mm'),replyBody(m).split('1234567890123456789').join('<\u9001\u4fe1\u6642\u306e\u901a\u77e5ID>')]);});
    var sh=c.book.getSheetByName(N.preview),headers=['\u7a2e\u5225','\u5bfe\u8c61','\u65e5\u6642\u30fb\u671f\u9650','\u5185\u5bb9\uff08\u30d7\u30ec\u30d3\u30e5\u30fc\u306e\u307f\uff09'];if(!sh)sh=c.book.insertSheet(N.preview);else if(sh.getLastRow())ensureHeader(sh,headers);
    if(sh.getMaxRows()<out.length+1)sh.insertRowsAfter(sh.getMaxRows(),out.length+1-sh.getMaxRows());if(sh.getLastRow()>1)sh.getRange(2,1,sh.getLastRow()-1,4).clearContent();
    sh.getRange(1,1,1,4).setValues([headers]);if(out.length)sh.getRange(2,1,out.length,4).setValues(out.map(function(r){return r.map(safe);}));
    sh.setFrozenRows(1);sh.setHiddenGridlines(true);sh.getRange(1,1,out.length+1,4).setFontFamily('Arial').setFontSize(10).setWrap(true).setVerticalAlignment('top');sh.getRange(1,1,1,4).setBackground('#1f4e78').setFontColor('#ffffff').setFontWeight('bold');[145,230,175,760].forEach(function(w,i){sh.setColumnWidth(i+1,w);});sh.autoResizeRows(1,out.length+1);
    console.log(N.preview+'\u306b\u4f5c\u6210\u3057\u307e\u3057\u305f\u3002Chatwork\u6295\u7a3f\u306a\u3057\u3002');return out;
  }); }
  function status() { return withLock(function(){var c=load(),s={version:VERSION,parent:parentReady(c),enabled:prop().getProperty(PREFIX+'ENABLED')==='1',cutover:prop().getProperty(PREFIX+'CUTOVER'),lastTick:prop().getProperty(PREFIX+'LAST_TICK'),triggers:ScriptApp.getProjectTriggers().filter(function(t){return t.getHandlerFunction()==='WKM_tasksTick';}).length};console.log(JSON.stringify(s));return s;}); }
  return {preview:preview,start:start,stop:stop,tick:tick,status:status,_test:{N:N,epoch:epoch,iso:iso,plus:plus,monday:monday,deadline:deadline,blank:blank,numeric:numeric,formulaError:formulaError,events:events,audit:audit,eventKey:eventKey,replyMeta:replyMeta,validReply:validReply,replyBody:replyBody,warningBody:warningBody,load:load,latest:latest,sendOnce:sendOnce,makeReplyTasks:makeReplyTasks,completeReplies:completeReplies,auditEvents:auditEvents,route:route,withLock:withLock,repairKnownControls:repairKnownControls}};
})();