// SPDX-License-Identifier: GPL-3.0-only
/* ブラウザAPIにもnoteのDOM構造にも依存しない処理。 */
(() => {
  "use strict";
  const settingsKey = "oshaberiNote.settings.v2";
  const groupIds = Object.freeze(Array.from({ length: 8 }, (_, index) => `group${index + 1}`));
  const groupSymbols = Object.freeze(["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧"]);
  const profileReservedIds = new Set(["dashboard", "settings", "login", "signup", "api", "notes", "following", "tag", "hashtag", "search", "trend", "contests", "topic", "help", "terms", "notifications", "messages", "new"]);
  const hiddenAuthorReservedIds = new Set([...profileReservedIds, "preview", "user_verification", "embed", "logout", "magazines", "membership", "qa"]);
  function expandGroups(groups) { return groupIds.map(id => groups.find(group => group.id === id) || { id, name: "", tags: [] }); }
  function availableGroups(settings) { return usesTags(settings) ? settings.tagGroups.slice(0, settings.favoriteGroupDisplay === "double" ? 8 : 4) : []; }
  function defaultSettings() {
    return { enabled: true, favoriteGroupDisplay: "normal", theme: "system", noteUserId: "", dashboardDisabled: false, mode: "normal", ollamaUrl: "http://127.0.0.1:11434", ollamaModel: "", ollamaSystemPrompt: "",
      hideArticleRecommendations: false, hidePaidArticles: false, hideLikeCounts: false, keepNoteHeaderVisible: false, strictUserBlockEnabled: false, tagSchemaVersion: 2,
      tagGroups: groupIds.slice(0, 4).map(id => ({ id, name: "", tags: [] })), selectedTagGroupId: "group1",
      groupSelectionRevision: 0, tagGroupsRevision: 0, authorDisplayRules: [], authorDisplayRevision: 0 };
  }
  function groupName(group) { return group.name || `グループ${groupIds.indexOf(group.id) + 1}`; }
  function normalizeGroupName(value) {
    if (typeof value !== "string") throw new Error("グループ名を文字列で入力してください。");
    const name = value.trim();
    if ([...name].length > 40 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) throw new Error("グループ名は改行なしの40文字以内で入力してください。");
    try { encodeURIComponent(name); } catch { throw new Error("グループ名に使用できない文字があります。"); }
    return name;
  }
  function inspectGroups(value) {
    let warning = !value || typeof value !== "object" || Array.isArray(value) ? "設定の保存形式に異常があります。タグ編集を停止しました。" : "";
    const source = Array.isArray(value?.tagGroups) ? value.tagGroups : [];
    if (![2, 3, 4, 5, 6, 7].includes(value?.tagSchemaVersion) || source.length !== (value?.tagSchemaVersion === 7 ? 8 : 4)) warning = "お気に入りの保存形式に異常があります。元データを保持し、編集を停止しました。";
    const groups = groupIds.slice(0, value?.tagSchemaVersion === 7 ? 8 : 4).map((id, index) => {
      const matches = source.filter(group => group?.id === id), item = matches.length === 1 ? matches[0] : undefined;
      const tags = inspectTags(item?.tags, value?.tagSchemaVersion >= 3, value?.tagSchemaVersion >= 4, value?.tagSchemaVersion >= 5, value?.tagSchemaVersion >= 6); let name = "";
      try { name = normalizeGroupName(item?.name); if (name !== item.name) warning ||= "グループ名の保存値に異常があります。"; }
      catch { warning ||= "グループ名の保存値に異常があります。"; }
      if (!item || !Array.isArray(item.tags) || source[index]?.id !== id || tags.warning) warning ||= "タググループの保存データに異常があります。編集を停止しました。";
      return { id, name, tags: tags.tags };
    });
    const articleIds = new Set();
    for (const group of groups) for (const item of group.tags) if (item?.type === "article") {
      if (articleIds.has(item.articleId)) warning ||= "記事のお気に入りが重複しています。元データを保持し、編集を停止しました。";
      articleIds.add(item.articleId);
    }
    for (const key of ["groupSelectionRevision", "tagGroupsRevision"]) {
      if (!Number.isSafeInteger(value?.[key]) || value[key] < 0) warning ||= "グループの更新番号に異常があります。";
    }
    const selectionInvalid = !groups.some(group => group.id === value?.selectedTagGroupId);
    return { tagSchemaVersion: value?.tagSchemaVersion, tagGroups: groups,
      selectedTagGroupId: !selectionInvalid && (value?.favoriteGroupDisplay === "double" || groupIds.indexOf(value.selectedTagGroupId) < 4) ? value.selectedTagGroupId : "group1",
      groupSelectionRevision: value?.groupSelectionRevision,
      tagGroupsRevision: value?.tagGroupsRevision,
      ...(warning ? { tagWarning: warning } : {}), ...(selectionInvalid ? { groupSelectionInvalid: true } : {}) };
  }
  function selectedGroup(settings) { return availableGroups(settings).find(group => group.id === settings.selectedTagGroupId) || availableGroups(settings)[0]; }
  function isHome(url) {
    try {
      const parsed = new URL(url);
      return parsed.origin === "https://note.com" && parsed.pathname === "/";
    } catch { return false; }
  }
  function normalizeUserId(value) {
    let id = String(value ?? "").trim();
    if (!id) return "";
    if (id.startsWith("https://")) {
      let url;
      try { url = new URL(id); } catch { throw new Error("プロフィールURLを確認してください。"); }
      if (url.origin !== "https://note.com" || !/^\/[a-zA-Z0-9_]+\/?$/.test(url.pathname)) {
        throw new Error("noteの公開プロフィールURLを入力してください。");
      }
      id = url.pathname.split("/")[1];
    }
    if (!/^[a-zA-Z0-9_]+$/.test(id)) {
      throw new Error("ユーザー名は半角英数字とアンダースコアで入力してください。");
    }
    return id;
  }
  function isDashboard(url) {
    try {
      const parsed = new URL(url);
      return parsed.origin === "https://note.com" &&
        (parsed.pathname === "/dashboard" || parsed.pathname.startsWith("/dashboard/"));
    } catch { return false; }
  }
  function shouldRedirect(url, settings) {
    return settings?.enabled === true &&
      ((modeOf(settings) !== "social" && isHome(url)) || (settings.dashboardDisabled === true && isDashboard(url)));
  }
  function modeOf(settings) { return ["normal", "severe", "social"].includes(settings?.mode) ? settings.mode : "normal"; }
  function usesTags(settings) { return modeOf(settings) === "normal"; }
  function usesFollowing(settings) { return modeOf(settings) !== "severe"; }
  function readSettings(value = defaultSettings()) {
    let noteUserId = "";
    try { noteUserId = normalizeUserId(value?.noteUserId); } catch { /* 破損値は空欄へ */ }
    const groups = inspectGroups(value);
    return { enabled: value?.enabled !== false, favoriteGroupDisplay: value?.favoriteGroupDisplay === "double" ? "double" : "normal", theme: ["system", "light", "dark"].includes(value?.theme) ? value.theme : "system", noteUserId, dashboardDisabled: value?.dashboardDisabled === true,
      mode: "normal", ollamaUrl: value?.ollamaUrl ?? "http://127.0.0.1:11434", ollamaModel: value?.ollamaModel ?? "", ollamaSystemPrompt: value && Object.hasOwn(value, "ollamaSystemPrompt") ? value.ollamaSystemPrompt : "", hideArticleRecommendations: value?.hideArticleRecommendations === true, hidePaidArticles: value?.hidePaidArticles === true, hideLikeCounts: value?.hideLikeCounts === true,
      keepNoteHeaderVisible: value?.keepNoteHeaderVisible === true, strictUserBlockEnabled: value?.strictUserBlockEnabled === true, ...groups, ...inspectAuthors(value, noteUserId) };
  }
  function normalizeTag(value) {
    if (typeof value !== "string") throw new Error("タグ名は文字列で入力してください。");
    const tag = value.trim().replace(/^#+/, "").trim();
    if (!tag) throw new Error("タグ名を入力してください。");
    try { encodeURIComponent(tag); } catch { throw new Error("タグ名に使用できない文字が含まれています。"); }
    return tag;
  }
  function normalizeTagCandidates(values) {
    const tags = [], seen = new Set();
    for (const value of values) {
      try {
        const tag = normalizeTag(value);
        if (!seen.has(tag)) { seen.add(tag); tags.push(tag); }
      } catch { /* 候補として解釈できない値は登録しない。 */ }
    }
    return tags;
  }
  function favoriteUser(value) {
    if (!exactKeys(value, ["type", "userId", "displayName"]) || value.type !== "user") throw new Error("お気に入りユーザーの形式が正しくありません。");
    const userId = authorId(value.userId), displayName = authorName(value.displayName);
    if (userId !== value.userId || displayName !== value.displayName) throw new Error("お気に入りユーザーの保存値が正しくありません。");
    return { type: "user", userId, displayName };
  }
  function bulkFavorite(value) {
    if (typeof value === "string") return normalizeTag(value);
    if (value?.displayName !== "") throw new Error("一括登録にはタグ名またはユーザーIDを指定してください。");
    return favoriteUser(value);
  }
  function bulkFavoriteCandidates(values) {
    const items = new Map();
    for (const value of values) {
      try {
        const item = bulkFavorite(value), key = favoriteKey(item);
        if (!items.has(key)) items.set(key, item);
      } catch { /* 無効な候補は除外する。 */ }
    }
    return [...items.values()];
  }
  function favoriteMagazine(value) {
    if (!exactKeys(value, ["type", "userId", "magazineId", "displayName"]) || value.type !== "magazine") throw new Error("お気に入りマガジンの形式が正しくありません。");
    const userId = authorId(value.userId), displayName = authorName(value.displayName);
    if (userId !== value.userId || displayName !== value.displayName || typeof value.magazineId !== "string" || !/^m[a-zA-Z0-9]+$/.test(value.magazineId)) throw new Error("お気に入りマガジンの保存値が正しくありません。");
    return { type: "magazine", userId, magazineId: value.magazineId, displayName };
  }
  function favoriteMembership(value) {
    if (!exactKeys(value, ["type", "userId", "displayName"]) || value.type !== "membership") throw new Error("お気に入りメンバーシップの形式が正しくありません。");
    const userId = authorId(value.userId), displayName = authorName(value.displayName);
    if (userId !== value.userId || displayName !== value.displayName) throw new Error("お気に入りメンバーシップの保存値が正しくありません。");
    return { type: "membership", userId, displayName };
  }
  function articleAddress(value) {
    if (typeof value !== "string" || !isArticle(value)) throw new Error("noteの公開記事URLを指定してください。");
    const parsed = new URL(value);
    if (parsed.username || parsed.password) throw new Error("認証情報付きURLは登録できません。");
    const parts = parsed.pathname.split("/"), user = authorId(parts[1]), articleId = parts[3];
    return { articleId, url: `https://note.com/${user}/n/${articleId}` };
  }
  function favoriteArticle(value) {
    if (!exactKeys(value, ["type", "articleId", "url", "title"]) || value.type !== "article") throw new Error("お気に入り記事の形式が正しくありません。");
    const address = articleAddress(value.url);
    if (value.articleId !== address.articleId || value.url !== address.url || typeof value.title !== "string" || value.title !== value.title.trim() || !value.title || value.title.length > 500 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value.title)) throw new Error("記事ID・正規URL・タイトルを確認してください。");
    try { encodeURIComponent(value.title); } catch { throw new Error("記事タイトルに使用できない文字があります。"); }
    return { type: "article", ...address, title: value.title };
  }
  function favorite(value) {
    if (typeof value === "string") return normalizeTag(value);
    if (value?.type === "article") return favoriteArticle(value);
    if (value?.type === "membership") return favoriteMembership(value);
    return value?.type === "magazine" ? favoriteMagazine(value) : favoriteUser(value);
  }
  function favoriteKey(value) { return typeof value === "string" ? `tag:${value}` : value.type === "article" ? `article:${value.articleId}` : value.type === "magazine" ? `magazine:${value.userId.toLowerCase()}:${value.magazineId}` : `${value.type}:${value.userId.toLowerCase()}`; }
  function favoriteLabel(value) { return typeof value === "string" ? `# ${value}` : value.type === "article" ? `&${value.title}` : value.type === "membership" ? value.displayName || `${value.userId}のメンバーシップ` : value.type === "magazine" ? value.displayName || value.magazineId : `＠${value.displayName || value.userId}`; }
  function favoriteUrl(value) { return typeof value === "string" ? tagUrl(value) : value.type === "article" ? value.url : value.type === "membership" ? `${profileUrl(value.userId)}/membership` : value.type === "magazine" ? `${profileUrl(value.userId)}/m/${value.magazineId}` : profileUrl(value.userId); }
  function authorSearchUrl(userId) {
    const url = new URL("https://note.com/search");
    for (const [key, value] of [["q", `from:@${authorId(userId)} `], ["context", "note"], ["mode", "search"], ["sort", "new"]]) url.searchParams.set(key, value);
    return url.href;
  }
  function hiddenAuthorSearch(url, settings) {
    if (!settings?.enabled || !settings.noteUserId || settings.authorWarning) return null;
    try {
      const address = new URL(url);
      if (address.origin !== "https://note.com" || address.username || address.password ||
          !/^\/search\/?$/.test(address.pathname)) return null;
      const queries = address.searchParams.getAll("q");
      const contexts = address.searchParams.getAll("context");
      if (queries.length !== 1 || contexts.length > 1 || (contexts.length && contexts[0] !== "note")) return null;
      const match = /^from:@([a-zA-Z0-9_]+)$/.exec(queries[0].trim());
      if (!match || isSelf(settings, match[1])) return null;
      const author = authorRule(settings, match[1]);
      return author?.action === "hide" ? author : null;
    } catch { return null; }
  }
  function searchedAuthor(url) {
    try {
      const page = new URL(url), params = page.searchParams;
      if (page.origin !== "https://note.com" || !/^\/search\/?$/.test(page.pathname) || params.getAll("q").length !== 1 ||
          params.getAll("context").length > 1) return null;
      // noteは先頭のfrom指定を使い、引用符でも無効にならない。後続の語句は解釈しない。
      // contextを問わず戻り先を提供し、実際の挿入可否は既知の左メニュー領域で決める。
      const match = /^["']?from:@([a-zA-Z0-9_]+)["']?(?=\s|$)/.exec(params.get("q").trim());
      return match ? authorId(match[1]) : null;
    } catch { return null; }
  }
  function favoriteSchema(groups, minimum = 2) { return Math.max(minimum, groups.length === 8 ? 7 : groups.some(g => g.tags.some(t => t?.type === "article")) ? 6 : groups.some(g => g.tags.some(t => t?.type === "membership")) ? 5 : groups.some(g => g.tags.some(t => t?.type === "magazine")) ? 4 : groups.some(g => g.tags.some(t => t?.type === "user")) ? 3 : 2); }
  // 自前の輪郭SVG。絵文字の字体や外部アイコン配信には依存しない。
  const bookIconPath = "M12 5.5C9 3.5 5 3.5 2 4.5v14c3-1 7-1 10 1 3-2 7-2 10-1v-14c-3-1-7-1-10 1Zm0 0v14";
  const membershipIconPath = "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM17 4a4 4 0 0 1 0 8M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M18 15a4 4 0 0 1 4 4v2";
  function inspectTags(value, allowUsers = false, allowMagazines = false, allowMemberships = false, allowArticles = false) {
    if (value === undefined) return { tags: [], warning: "" };
    const tags = [], seen = new Set();
    let invalid = !Array.isArray(value);
    for (const item of Array.isArray(value) ? value : []) {
      try {
        const tag = typeof item === "string" ? normalizeTag(item) : allowArticles && item?.type === "article" ? favoriteArticle(item) : allowMemberships && item?.type === "membership" ? favoriteMembership(item) : allowMagazines && item?.type === "magazine" ? favoriteMagazine(item) : allowUsers ? favoriteUser(item) : normalizeTag(item);
        const key = favoriteKey(tag);
        if ((typeof item === "string" && tag !== item) || seen.has(key)) { invalid = true; continue; }
        seen.add(key); tags.push(tag);
      } catch { invalid = true; }
    }
    return { tags, warning: invalid ? "タグの保存データに異常があります。正常な項目だけ表示しています。タグ編集を停止しました。元のデータを保存してから、開発者へ修復をご相談ください。" : "" };
  }
  function tagUrl(tag) { return `https://note.com/search?q=${encodeURIComponent(`#${normalizeTag(tag)}`)}&context=note&mode=search&sort=new`; }
  function articleSearchContext(url) {
    if (pageKind(url)?.type !== "search") return null;
    const page = new URL(url), contexts = page.searchParams.getAll("context");
    if (page.username || page.password || contexts.length > 1) return null;
    const context = contexts[0] ?? "note";
    return context === "note" || context === "note_for_sale" ? context : null;
  }
  function articleSearchTabUrl(currentUrl, targetUrl) {
    try {
      const current = new URL(currentUrl), target = new URL(targetUrl, current);
      if (pageKind(current.href)?.type !== "search" || pageKind(target.href)?.type !== "search" ||
          !["user", "magazine", "circle"].includes(current.searchParams.get("context")) ||
          target.searchParams.get("context") !== "note" ||
          target.searchParams.get("q") !== current.searchParams.get("q")) return null;
      target.searchParams.set("mode", "search"); target.searchParams.set("sort", "new");
      return target.href;
    } catch { return null; }
  }
  function isArticle(url) {
    try {
      const parsed = new URL(url);
      return parsed.origin === "https://note.com" && /^\/[a-zA-Z0-9_]+\/n\/n[a-zA-Z0-9]+\/?$/.test(parsed.pathname);
    } catch { return false; }
  }
  function isPreviewArticle(url) {
    try {
      const parsed = new URL(url);
      return parsed.origin === "https://note.com" && /^\/preview\/n[a-zA-Z0-9]+\/?$/.test(parsed.pathname);
    } catch { return false; }
  }
  function pageKind(url) {
    try {
      const parsed = new URL(url);
      if (parsed.origin !== "https://note.com") return null;
      if (/^\/following\/?$/.test(parsed.pathname)) return { type: "following" };
      if (/^\/search\/?$/.test(parsed.pathname)) return { type: "search" };
      if (/^\/topic\/[^/]+(?:\/[^/]+)*\/?$/.test(parsed.pathname)) return { type: "topic" };
      if (/^\/ranking\/[^/]+(?:\/[^/]+)?\/\d{4}\/[^/]+\/?$/.test(parsed.pathname)) return { type: "ranking" };
      if (/^\/help(?:\/pg\/[^/]+(?:\/[^/]+)*)?\/?$/.test(parsed.pathname)) return { type: "help" };
      const match = /^\/(?:tag|hashtag)\/([^/]+)\/?$/.exec(parsed.pathname);
      if (match) return { type: "tag", tag: decodeURIComponent(match[1]) };
      const magazine = /^\/([a-zA-Z0-9_]+)\/m\/(m[a-zA-Z0-9]+)(?:\/(?:archive|hashtag))?\/?$/.exec(parsed.pathname);
      if (magazine && pageKind(`https://note.com/${magazine[1]}`)?.type === "profile") return { type: "magazine", user: magazine[1], magazineId: magazine[2] };
      const profile = /^\/([a-zA-Z0-9_]+)(?:\/(?:all|magazines|membership|likes|archives|followings|followers)(?:\/[^/]+)*)?\/?$/.exec(parsed.pathname) ?? /^\/([a-zA-Z0-9_]+)\/store\/?$/.exec(parsed.pathname);
      if (profile && !profileReservedIds.has(profile[1])) return { type: "profile", user: profile[1] };
    } catch { /* 壊れたURLは対象外 */ }
    return null;
  }
  function addableTag(url) {
    const page = pageKind(url);
    if (page?.type === "tag") return page.tag;
    if (page?.type !== "search") return null;
    const query = (new URL(url).searchParams.get("q") || "").trim();
    const tag = query.replace(/^#/, "");
    if (!tag || /^[+-]/.test(tag) || /[\s#:"'「」『』“”‘’]/u.test(tag)) return null;
    try { return normalizeTag(tag); } catch { return null; }
  }
  // お気に入りグループを描画する共通メニューの画面。記事等の専用ナビは含めない。
  function hasFavoriteMenu(url) {
    return ["following", "tag", "search", "topic", "help", "ranking"].includes(pageKind(url)?.type);
  }
  function membershipPage(url) {
    try {
      const parsed = new URL(url), match = /^\/([a-zA-Z0-9_]+)\/membership(?:\/join)?\/?$/.exec(parsed.pathname);
      if (parsed.origin === "https://note.com" && match) return { type: "membership", user: authorId(match[1]) };
    } catch { /* 未知の下位ページ・外部URLは登録対象にしない */ }
    return null;
  }
  function questionPage(url) {
    try {
      const parsed = new URL(url), match = /^\/qa\/([a-zA-Z0-9_]+)(?:\/q\/([a-zA-Z0-9]+))?\/?$/.exec(parsed.pathname);
      if (parsed.origin === "https://note.com" && match) return { user: authorId(match[1]), questionId: match[2] || null };
    } catch { /* 不明な質問箱URLは対象外 */ }
    return null;
  }
  function profileUrl(id) {
    const normalized = normalizeUserId(id);
    return normalized ? `https://note.com/${encodeURIComponent(normalized)}` : null;
  }
  function authorId(value) {
    const id = normalizeUserId(value);
    if (!id || pageKind(profileUrl(id.toLowerCase()))?.type !== "profile" || /^(?:preview|user_verification)$/i.test(id)) throw new Error("noteの公開プロフィールを指定してください。");
    return id;
  }
  function authorName(value) {
    if (typeof value !== "string" || [...value].length > 200 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)) throw new Error("表示名は改行なしの200文字以内で入力してください。");
    return value.trim();
  }
  function isSelf(settings, id) { return Boolean(settings.noteUserId && settings.noteUserId.toLowerCase() === id.toLowerCase()); }
  function excludedHiddenAuthor(userId, selfId) {
    const id = typeof userId === "string" ? userId.toLowerCase() : "";
    return Boolean(id && (hiddenAuthorReservedIds.has(id) || id === selfId?.toLowerCase()));
  }
  function normalizeHiddenAuthors(rules, selfId) {
    if (!Array.isArray(rules)) return rules;
    const valid = rules.filter(rule => rule?.action !== "hide" || !excludedHiddenAuthor(rule.userId, selfId));
    return valid.length === rules.length ? rules : valid;
  }
  function strictUserBlockActive(settings) {
    return settings?.enabled === true && settings.strictUserBlockEnabled === true && Boolean(settings.noteUserId) &&
      !settings.authorWarning && settings.authorDisplayRules.some(rule => rule.action === "hide");
  }
  function strictlyBlockedAuthor(settings, id) {
    return Boolean(strictUserBlockActive(settings) && id && authorRule(settings, id)?.action === "hide");
  }
  function strictlyBlockedArticle(settings, url) {
    return isArticle(url) && strictlyBlockedAuthor(settings, new URL(url).pathname.split("/")[1]);
  }
  // 保存用配列には触れず、配列の寿命に合わせた検索索引だけを保持する。
  // ルール更新時は配列を差し替える。同じ配列内でIDの変更・追加・削除は行わない。
  const authorIndexes = new WeakMap();
  function authorRule(settings, id) {
    const rules = settings.authorDisplayRules;
    let index = authorIndexes.get(rules);
    if (!index) {
      index = new Map();
      for (const rule of rules) {
        const key = rule.userId.toLowerCase();
        if (!index.has(key)) index.set(key, rule); // findと同じ先頭優先。通常は検証済みで重複なし。
      }
      authorIndexes.set(rules, index);
    }
    return index.get(id.toLowerCase());
  }
  function authorLabel(rule) { return rule.displayName ? `${rule.displayName}（${rule.userId}）` : rule.userId; }
  function sortAuthors(rules) {
    const collator = new Intl.Collator("ja");
    return [...rules].sort((a, b) => collator.compare(a.displayName || a.userId, b.displayName || b.userId) || (a.userId.toLowerCase() < b.userId.toLowerCase() ? -1 : a.userId.toLowerCase() > b.userId.toLowerCase() ? 1 : 0));
  }
  function validateAuthors(value) {
    if (!Array.isArray(value)) throw new Error("作者の表示設定が正しくありません。");
    const seen = new Set();
    return value.map(rule => {
      if (!exactKeys(rule, ["userId", "displayName", "action"]) || authorId(rule.userId) !== rule.userId || authorName(rule.displayName) !== rule.displayName || !["hide", "allow"].includes(rule.action) || seen.has(rule.userId.toLowerCase())) throw new Error("作者の表示設定に不正な値または重複があります。");
      seen.add(rule.userId.toLowerCase());
      return { userId: rule.userId, displayName: rule.displayName, action: rule.action };
    });
  }
  function inspectAuthors(value, selfId) {
    if (value?.authorDisplayRules === undefined && value?.authorDisplayRevision === undefined) return { authorDisplayRules: [], authorDisplayRevision: 0 };
    try {
      if (!Number.isSafeInteger(value?.authorDisplayRevision) || value.authorDisplayRevision < 0) throw new Error();
      return { authorDisplayRules: validateAuthors(normalizeHiddenAuthors(value.authorDisplayRules, selfId)), authorDisplayRevision: value.authorDisplayRevision };
    } catch { return { authorDisplayRules: [], authorDisplayRevision: 0, authorWarning: "作者の保存データに異常があります。作者の表示制御を停止しました。元データを保持して修復してください。" }; }
  }
  const transferFlags = ["enabled", "dashboardDisabled", "legacyMode", "hideArticleRecommendations", "hidePaidArticles"];
  function exactKeys(value, keys) {
    return value && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
  }
  function validateTransferSettings(value, version = 2) {
    const flags = version >= 3 ? [...transferFlags.filter(key => key !== "legacyMode"), ...(version >= 4 ? ["keepNoteHeaderVisible"] : []), ...(version >= 7 ? ["hideLikeCounts", "strictUserBlockEnabled"] : [])] : transferFlags;
    if (!exactKeys(value, [...flags, "noteUserId", "tagGroups", "selectedTagGroupId", ...(version >= 2 ? ["authorDisplayRules"] : []), ...(version >= 3 ? ["mode"] : [])])) throw new Error("設定の項目に不足または未対応の項目があります。");
    for (const key of flags) if (typeof value[key] !== "boolean") throw new Error(`${key}はtrueまたはfalseを指定してください。`);
    let mode = value.legacyMode === true ? "severe" : "normal";
    if (version >= 3) {
      if (!["normal", "severe", "social"].includes(value.mode)) throw new Error("modeはnormal・severe・socialのいずれかを指定してください。");
      mode = value.mode;
    }
    if (typeof value.noteUserId !== "string" || normalizeUserId(value.noteUserId) !== value.noteUserId) throw new Error("ユーザー名の保存値が正しくありません。");
    if (!Array.isArray(value.tagGroups) || ![4, ...(version >= 9 ? [8] : [])].includes(value.tagGroups.length) || !groupIds.slice(0, value.tagGroups.length).includes(value.selectedTagGroupId)) throw new Error("グループ数と選択グループを確認してください。");
    const groups = value.tagGroups.map((group, index) => {
      const items = version >= 5 ? group?.items : group?.tags;
      if (!exactKeys(group, ["id", "name", version >= 5 ? "items" : "tags"]) || group.id !== groupIds[index] ||
          normalizeGroupName(group.name) !== group.name || !Array.isArray(items)) {
        throw new Error(`グループ${index + 1}の名前・タグ・並び順が正しくありません。`);
      }
      const tags = version >= 5 ? items.map(item => {
        if (item?.type === "tag" && exactKeys(item, ["type", "tag"]) && normalizeTag(item.tag) === item.tag) return item.tag;
        if (version >= 8 && item?.type === "article") return favoriteArticle(item);
        if (version >= 6 && item?.type === "membership") return favoriteMembership(item);
        return item?.type === "magazine" ? favoriteMagazine(item) : favoriteUser(item);
      }) : items;
      if (inspectTags(tags, version >= 5, version >= 5, version >= 6, version >= 8).warning) throw new Error("お気に入りの内容または重複を確認してください。");
      return { id: group.id, name: group.name, tags: [...tags] };
    });
    const articleIds = new Set();
    for (const group of groups) for (const item of group.tags) if (item?.type === "article") {
      if (articleIds.has(item.articleId)) throw new Error("同じ記事を複数のグループへ登録できません。");
      articleIds.add(item.articleId);
    }
    return { ...Object.fromEntries(transferFlags.filter(key => key !== "legacyMode").map(key => [key, value[key]])), keepNoteHeaderVisible: version >= 4 ? value.keepNoteHeaderVisible : false, hideLikeCounts: version >= 7 ? value.hideLikeCounts : false,
      strictUserBlockEnabled: version >= 7 && value.strictUserBlockEnabled, mode, noteUserId: value.noteUserId,
      tagGroups: groups, selectedTagGroupId: value.selectedTagGroupId, authorDisplayRules: version >= 2 ? validateAuthors(value.authorDisplayRules) : [] };
  }
  function transferSettings(settings) {
    if (settings.tagWarning || settings.groupSelectionInvalid || settings.authorWarning) throw new Error("保存データに異常があります。状態を再確認してください。");
    const optionalFlags = ["keepNoteHeaderVisible", "hideLikeCounts", "strictUserBlockEnabled"];
    const value = Object.fromEntries([...transferFlags.filter(key => key !== "legacyMode"), ...optionalFlags, "mode", "noteUserId", "tagGroups", "selectedTagGroupId", "authorDisplayRules"].map(key => [key, key === "mode" ? modeOf(settings) : optionalFlags.includes(key) ? settings[key] === true : key === "authorDisplayRules" ? normalizeHiddenAuthors(settings[key] ?? [], settings.noteUserId) : settings[key]]));
    value.tagGroups = value.tagGroups.map(group => ({ id: group.id, name: group.name, items: group.tags.map(item => typeof item === "string" ? { type: "tag", tag: item } : item) }));
    return validateTransferSettings(value, 9);
  }
  function exportSettings(settings, { pretty = false } = {}) {
    const value = transferSettings(settings);
    value.tagGroups = value.tagGroups.map(group => ({ id: group.id, name: group.name, items: group.tags.map(item => typeof item === "string" ? { type: "tag", tag: item } : item) }));
    delete value.mode;
    value.favoriteGroupDisplay = settings.favoriteGroupDisplay === "double" ? "double" : "normal";
    value.theme = ["system", "light", "dark"].includes(settings.theme) ? settings.theme : "system";
    value.ollamaUrl = normalizeOllamaUrl(settings.ollamaUrl);
    value.ollamaModel = validateModel(settings.ollamaModel);
    value.ollamaSystemPrompt = validateSystemPrompt(settings.ollamaSystemPrompt === undefined ? "" : settings.ollamaSystemPrompt);
    const json = JSON.stringify({ format: "oshaberi-note-settings", schemaVersion: 1, settings: value }, null, pretty ? 2 : 0);
    if (json.length > 1048576) throw new Error("設定JSONは1,048,576文字以内で入力してください。");
    return json;
  }
  function normalizeOllamaUrl(value) {
    if (typeof value !== "string" || value.length > 2048 || /[\u0000-\u0020\u007f\\@]/.test(value) || !/^https?:\/\/[^/?#]+\/?$/.test(value)) throw new Error("接続URLを確認してください。");
    let url;
    try { url = new URL(value); } catch { throw new Error("HTTPまたはHTTPSの接続URLを入力してください。"); }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash || value.includes("?") || value.includes("#")) throw new Error("接続URLは認証情報・パス・クエリ・フラグメントなしで入力してください。");
    return url.origin;
  }
  function validateModel(value) {
    if (typeof value !== "string" || value.length > 256 || /[\u0000-\u0020\u007f]/.test(value)) throw new Error("モデル名が正しくありません。");
    return value;
  }
  function validateSystemPrompt(value) {
    if (typeof value !== "string" || value.length > 8000) throw new Error("システムプロンプトは8,000文字以内の文字列で入力してください。");
    return value;
  }
  function parseSettingsExport(text, current = defaultSettings()) {
    if (typeof text !== "string" || text.length > 1048576) throw new Error("設定JSONは1,048,576文字以内で入力してください。");
    let document;
    try { document = JSON.parse(text); } catch { throw new Error("JSONの書式が正しくありません。"); }
    const own = document?.format === "oshaberi-note-settings";
    if (!exactKeys(document, ["format", "schemaVersion", "settings"]) || !(own ? document.schemaVersion === 1 : document.format === "hikikomori-note-settings" && [1, 2, 3, 4, 5, 6, 7, 8, 9].includes(document.schemaVersion)) || !document.settings || typeof document.settings !== "object" || Array.isArray(document.settings)) {
      throw new Error("対応するおしゃべりnoteまたはひきこもりnoteの設定JSONを入力してください。");
    }
    const source = document.settings, version = own ? 9 : document.schemaVersion;
    const defaults = transferSettings(current);
    defaults.tagGroups = defaults.tagGroups.map(group => ({ id: group.id, name: group.name, items: group.tags.map(item => typeof item === "string" ? { type: "tag", tag: item } : item) }));
    const allowed = ["enabled", "noteUserId", "dashboardDisabled", "hideArticleRecommendations", "hidePaidArticles", "tagGroups", "selectedTagGroupId", ...(version >= 2 ? ["authorDisplayRules"] : []), ...(version >= 4 ? ["keepNoteHeaderVisible"] : []), ...(version >= 7 ? ["hideLikeCounts", "strictUserBlockEnabled"] : [])];
    const merged = { ...defaults, mode: "normal" };
    for (const key of allowed) if (Object.hasOwn(source, key)) merged[key] = source[key];
    if (Object.hasOwn(source, "tagGroups") && version < 5) {
      if (!Array.isArray(source.tagGroups)) throw new Error("お気に入りの形式が正しくありません。");
      merged.tagGroups = source.tagGroups.map(group => {
        if (!exactKeys(group, ["id", "name", "tags"])) throw new Error("お気に入りの形式が正しくありません。");
        if (!Array.isArray(group.tags)) throw new Error("タグ一覧が正しくありません。");
        return { id: group.id, name: group.name, items: group.tags.map(tag => ({ type: "tag", tag })) };
      });
    }
    if (Object.hasOwn(source, "tagGroups") && version >= 5 && version < 6 && source.tagGroups?.some(group => group?.items?.some(item => item?.type === "membership"))) throw new Error("この形式ではメンバーシップに対応していません。");
    if (Object.hasOwn(source, "tagGroups") && version < 8 && source.tagGroups?.some(group => group?.items?.some(item => item?.type === "article"))) throw new Error("この形式では記事に対応していません。");
    let display = current.favoriteGroupDisplay ?? "normal";
    if (Object.hasOwn(source, "favoriteGroupDisplay")) {
      if (!["normal", "double"].includes(source.favoriteGroupDisplay)) throw new Error("お気に入りグループの表示設定を確認してください。");
      display = source.favoriteGroupDisplay;
    } else if (!own && ["normal", "normal-double"].includes(source.mode)) display = source.mode === "normal-double" ? "double" : "normal";
    if (Object.hasOwn(source, "tagGroups")) {
      if (!Array.isArray(merged.tagGroups) || merged.tagGroups.length === 0) throw new Error("お気に入りの形式が正しくありません。");
      const seen = new Set();
      for (const group of merged.tagGroups) {
        if (!groupIds.includes(group?.id) || seen.has(group.id)) throw new Error("グループIDの不正または重複があります。");
        seen.add(group.id);
      }
      const count = current.tagGroups.length === 8 || display === "double" || merged.tagGroups.some(g => groupIds.indexOf(g.id) >= 4) ? 8 : 4;
      merged.tagGroups = groupIds.slice(0, count).map(id => merged.tagGroups.find(g => g.id === id) || defaults.tagGroups.find(g => g.id === id) || { id, name: "", items: [] });
    } else if (display === "double" && merged.tagGroups.length === 4) {
      merged.tagGroups = [...merged.tagGroups, ...groupIds.slice(4).map(id => ({ id, name: "", items: [] }))];
    }
    merged.authorDisplayRules = normalizeHiddenAuthors(merged.authorDisplayRules, merged.noteUserId);
    const result = validateTransferSettings(merged, 9);
    result.favoriteGroupDisplay = display;
    if (display === "normal" && groupIds.indexOf(result.selectedTagGroupId) >= 4) result.selectedTagGroupId = "group1";
    result.theme = ["system", "light", "dark"].includes(source.theme) ? source.theme : current.theme ?? "system";
    result.ollamaUrl = own && Object.hasOwn(source, "ollamaUrl") ? normalizeOllamaUrl(source.ollamaUrl) : current.ollamaUrl;
    result.ollamaModel = own && Object.hasOwn(source, "ollamaModel") ? validateModel(source.ollamaModel) : current.ollamaModel;
    result.ollamaSystemPrompt = own && Object.hasOwn(source, "ollamaSystemPrompt") ? validateSystemPrompt(source.ollamaSystemPrompt) : validateSystemPrompt(current.ollamaSystemPrompt ?? "");
    return result;
  }
  function settingsToken(settings) {
    return JSON.stringify([transferSettings(settings), settings.favoriteGroupDisplay ?? "normal", settings.theme ?? "system", settings.ollamaUrl, settings.ollamaModel, settings.ollamaSystemPrompt ?? "", settings.groupSelectionRevision, settings.tagGroupsRevision, settings.authorDisplayRevision ?? 0]);
  }
  function favoriteClickPosition(event) { return event?.ctrlKey || event?.shiftKey ? "start" : "end"; }
  globalThis.OshaberiNote = Object.freeze({ settingsKey, isHome, isDashboard, shouldRedirect, normalizeUserId, readSettings, profileUrl,
    modeOf, usesTags, usesFollowing, availableGroups, expandGroups, groupSymbols,
    exportSettings, parseSettingsExport, settingsToken, normalizeOllamaUrl, validateModel, validateSystemPrompt, authorId, authorName, isSelf, authorRule, authorLabel, sortAuthors,
    excludedHiddenAuthor, normalizeHiddenAuthors, strictUserBlockActive, strictlyBlockedAuthor, strictlyBlockedArticle,
    favorite, favoriteKey, favoriteLabel, favoriteUrl, favoriteClickPosition, authorSearchUrl, hiddenAuthorSearch, articleSearchContext, searchedAuthor, favoriteUser, favoriteMagazine, favoriteMembership, favoriteArticle, articleAddress, favoriteSchema, bookIconPath, membershipIconPath, membershipPage, questionPage,
    normalizeTag, normalizeTagCandidates, bulkFavorite, bulkFavoriteCandidates, addableTag, inspectTags, tagUrl, articleSearchTabUrl, pageKind, hasFavoriteMenu, isArticle, isPreviewArticle, groupIds, groupName, normalizeGroupName, selectedGroup, defaultSettings });
})();
