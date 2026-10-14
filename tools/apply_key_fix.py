#!/usr/bin/env python3
"""稼働人数管理の Apps Script に、鍵の直しを当てる道具。
使い方: python3 tools/apply_key_fix.py <元のコード.gs> <元のTaskAssist.gs> <出力フォルダ>
元のコードが変わっても、同じ直しを当てられる（直す場所が1つずつ見つからなければ止まる）。"""
import sys, os
here = os.path.dirname(os.path.abspath(__file__))
code_in, ta_in, out = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(code_in, encoding='utf-8').read()
def rep(text, old, new):
    n = text.count(old)
    if n != 1:
        sys.exit('直す場所が %d か所見つかった（1か所のはず）: %s' % (n, old[:70]))
    return text.replace(old, new, 1)
s = rep(s, "function apiToken(){var p=props();var token=p.getProperty('WKM_CHATWORK_TOKEN')||p.getProperty('CHATWORK_TOKEN');if(!token)throw Error('WKM_CHATWORK_TOKENをスクリプトプロパティに設定してください');return token;}",
        "function apiToken(){var token=WKM_chatworkToken_();if(!token)throw Error('Chatworkの鍵がありません（WKM_keyStatusで確認）');return token;}")
s = rep(s, "if(!(props().getProperty('WKM_CHATWORK_TOKEN')||props().getProperty('CHATWORK_TOKEN')))out.push('WKM_CHATWORK_TOKEN: スクリプトプロパティに設定が必要です。');",
        "if(!WKM_chatworkToken_())out.push('Chatworkの鍵: 予約の持ち主のアカウントにありません（WKM_keyStatusで確認）。');")
s = rep(s, "  const token =\n    props.getProperty('CHATWORK_TOKEN');\n", "  const token =\n    WKM_chatworkToken_();\n")
s = rep(s, "      'CHATWORK_TOKEN が設定されていません。'", "      'Chatworkの鍵がありません（WKM_keyStatusで確認）。'")
if 'function WKM_keyStore(' in s:
    sys.exit('もう鍵の節が入っている')
s = s.rstrip('\n') + '\n\n\n' + open(os.path.join(here, 'key_section.gs'), encoding='utf-8').read()
t = open(ta_in, encoding='utf-8').read()
t = rep(t, "function token() { var t=prop().getProperty('WKM_CHATWORK_TOKEN')||prop().getProperty('CHATWORK_TOKEN');",
        "function token() { var t=PropertiesService.getUserProperties().getProperty('WKM_CHATWORK_TOKEN')||prop().getProperty('WKM_CHATWORK_TOKEN')||prop().getProperty('CHATWORK_TOKEN');")
os.makedirs(out, exist_ok=True)
open(os.path.join(out, 'code.gs'), 'w', encoding='utf-8').write(s)
open(os.path.join(out, 'taskassist.gs'), 'w', encoding='utf-8').write(t)
print('当てた:', os.path.join(out, 'code.gs'), os.path.join(out, 'taskassist.gs'))
