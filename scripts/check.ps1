# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    foreach ($file in @('src/adventure.js', 'src/adventure-ui.js', 'src/site-evaluation-source.js', 'src/site-evaluation-ratings.js', 'src/site-evaluation-ui.js', 'src/tag-discovery.js', 'src/common.js', 'src/author-search.js', 'src/articles.js', 'src/article-store.js', 'src/chat-actions.js', 'src/platform/browser-api.js', 'src/content.js', 'src/user-block.js', 'src/note-ui.js', 'src/embed-likes.js', 'src/routing.js', 'src/background.js', 'src/home.js', 'src/chat-state.js', 'src/ollama.js', 'src/chat-tags.js', 'src/chat-ui.js')) {
        & node --check $file
        if ($LASTEXITCODE -ne 0) { throw "構文検証失敗: $file" }
    }
    & node --check scripts/package.mjs
    if ($LASTEXITCODE -ne 0) { throw '配布生成スクリプトの構文検証失敗' }
    # dist内のソース提出検証用コピーまで再帰探索しない。
    & node --test tests/extension.test.cjs tests/package.test.cjs tests/v0.2.test.cjs tests/author-display.test.cjs tests/author-search.test.cjs tests/likes.test.cjs tests/chat.test.cjs tests/articles.test.cjs tests/article-favorites.test.cjs tests/favorite-groups.test.cjs tests/group-drop.test.cjs tests/following-drop.test.cjs tests/transfer.test.cjs tests/chat-ui.test.cjs tests/tag-discovery.test.cjs tests/site-evaluation.test.cjs tests/adventure.test.cjs tests/user-block.test.cjs
    if ($LASTEXITCODE -ne 0) { throw 'テスト失敗' }
} finally {
    Pop-Location
}
