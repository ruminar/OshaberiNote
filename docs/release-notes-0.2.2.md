# おしゃべりnote 0.2.2

## 更新説明

- noteのランキングに「フォロー中のTL」とお気に入りへの導線を追加しました。
- 「有料記事を非表示」が、ランキング・特集ページ（「つくってみた・やってみた」「キャリア」など）・関連記事一覧にも適用されます。
- 拡張機能のアイコンを更新しました。

## 審査文言

~~~text
Added Following timeline and favorites navigation to note.com ranking pages.
Extended the existing Hide paid articles setting to ranking, topic, and related-article listings.
Updated the extension icons.
Browser permissions are unchanged.

To verify, enable 「有料記事を非表示」 in the extension settings and open https://note.com/topic/career. Paid cards are hidden while free cards remain available. Turn the setting off to restore the paid cards.
~~~

## 提出ファイル

| 用途 | ファイル |
| --- | --- |
| Chrome・Edge | `OshaberiNote-0.2.2-chromium.zip` |
| Firefox | `OshaberiNote-0.2.2-firefox.zip` |
| Firefox審査用ソース | `OshaberiNote-0.2.2-firefox-source.zip` |

審査用ソースの展開先で Node.js 22 以上と PowerShell を使い、`./scripts/package.ps1 -Browser firefox` を実行するとFirefox用ZIPを再生成できます。
