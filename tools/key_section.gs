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
