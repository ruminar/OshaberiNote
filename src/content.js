// SPDX-License-Identifier: GPL-3.0-only
/* ホームと、利用者が無効化したダッシュボードへの導線を扱う。 */
(() => {
  "use strict";
  const core = globalThis.OshaberiNote;
  const platform = globalThis.OshaberiNotePlatform;
  function readView(value) {
    const state = core.readSettings(value);
    if (value?.tagWarning) state.tagWarning = value.tagWarning;
    if (value?.groupSelectionInvalid) state.groupSelectionInvalid = true;
    if (value?.authorWarning) state.authorWarning = value.authorWarning;
    return state;
  }
  const noteUi = globalThis.OshaberiNoteUi?.create(document, window, {
    settingsUrl: () => settingsDestination(),
    authorSearchDestination,
    stopPaidSearch,
    summarizeArticle: article => platform.importArticle(article),
    loadArticleAdjacent: url => globalThis.OshaberiNoteArticles.adjacent(url, fetch, AbortSignal.timeout(10000)),
    copyArticle: (article, publishedAt) => navigator.clipboard.writeText(`タイトル：${article.title}\n著者名：${article.author}\n投稿日：${publishedAt || "不明"}\nURL：${article.url}\n\n本文：\n${article.body}`),
    async bulkAddTags(groupId, tags, pageUrl, position) {
      const before = revision, result = await platform.bulkAddTags(groupId, tags, pageUrl, position);
      if (!stopped && revision === before) { settings = readView(result); checkHome(); }
      return { ...settings, bulkTagReport: result.bulkTagReport };
    },
    async refreshTagDiscovery() {
      const value = await platform.load();
      if (!stopped) { settings = readView(value); checkHome(); }
      return settings;
    },
    async addCurrentArticle(groupId, articleId, url, title, position) {
      const before = revision;
      const value = await platform.addCurrentArticle(groupId, articleId, url, title, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addCurrentMembership(groupId, userId, displayName, position) {
      const before = revision;
      const value = await platform.addCurrentMembership(groupId, userId, displayName, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addCurrentMagazine(groupId, userId, magazineId, displayName, position) {
      const before = revision;
      const value = await platform.addCurrentMagazine(groupId, userId, magazineId, displayName, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addCurrentUser(groupId, userId, displayName, position) {
      const before = revision;
      const value = await platform.addCurrentUser(groupId, userId, displayName, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addSearchedUser(groupId, selectionRevision, userId, displayName, position) {
      const before = revision;
      const value = await platform.addSearchedUser(groupId, selectionRevision, userId, displayName, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async completeFavoriteUserName(userId, displayName, pageUrl) {
      const before = revision, value = await platform.completeFavoriteUserName(userId, displayName, pageUrl);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async setAuthor(operation, source) {
      const before = revision;
      const value = await platform.currentAuthor(operation, source);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async addCurrentTag(groupId, selectionRevision, position) {
      const before = revision;
      const value = await platform.addCurrentTag(groupId, selectionRevision, position);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async selectGroup(groupId) {
      const before = revision;
      const value = await platform.selectGroup(groupId);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async menuFavoriteDrop(operation, selectionRevision, pageUrl) {
      const before = revision;
      const value = await platform.menuFavoriteDrop(operation, selectionRevision, pageUrl);
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    },
    async refresh() {
      const before = revision;
      const value = await platform.load();
      if (!stopped && revision === before) { settings = readView(value); checkHome(); }
    }
  });
  const userBlock = globalThis.OshaberiNoteUserBlock?.create(document, window, platform);
  let settings;
  let revision = 0;
  let stopped = false;
  let unsubscribe;
  let interval;
  let observer;
  let scheduled = false;
  let noteSyncPending = false;
  let syncedUrl;
  let blockedPage = false;
  let leavingSearchUrl;
  const hiddenLinks = new Set();
  const dashboardMarker = "data-oshaberi-note-dashboard-hidden";
  function restoreLinks() {
    for (const anchor of hiddenLinks) anchor.removeAttribute(dashboardMarker);
    hiddenLinks.clear();
  }
  function syncDashboardLinks() {
    if (!enabled()) { restoreLinks(); return; }
    const hide = settings.dashboardDisabled === true;
    for (const anchor of hiddenLinks) {
      if (!hide || !anchor.isConnected || !core.isDashboard(anchor.href)) {
        anchor.removeAttribute(dashboardMarker);
        hiddenLinks.delete(anchor);
      }
    }
    if (!hide) return;
    for (const anchor of document.querySelectorAll("a[href]")) {
      if (core.isDashboard(anchor.href) && !hiddenLinks.has(anchor)) {
        anchor.setAttribute(dashboardMarker, "");
        hiddenLinks.add(anchor);
      }
    }
  }
  function stop() {
    stopped = true;
    clearInterval(interval);
    observer?.disconnect();
    restoreLinks();
    userBlock?.stop();
    noteUi?.stop();
    try { unsubscribe?.(); } catch { /* 拡張の再読み込み */ }
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("auxclick", onClick, true);
    for (const type of ["keydown", "contextmenu"]) document.removeEventListener(type, onBlockAction, true);
    window.removeEventListener("popstate", checkHome);
    window.removeEventListener("pageshow", checkHome);
    window.removeEventListener("resize", checkHome);
    window.navigation?.removeEventListener("navigate", onNavigate);
    window.navigation?.removeEventListener("currententrychange", checkHome);
  }
  function enabled() {
    if (stopped) return false;
    try { if (!platform.isAvailable()) { stop(); return false; } }
    catch { stop(); return false; }
    return settings?.enabled === true;
  }
  function homeDestination() {
    return platform.homeUrl();
  }
  function settingsDestination() {
    const page = core.pageKind(location.href);
    if (core.usesTags(settings) && core.membershipPage(location.href)) return platform.homeUrl() + "#tags";
    if (page?.type === "profile") return platform.homeUrl() + "#authors";
    const favorites = core.usesTags(settings) && (core.isArticle(location.href) || core.hasFavoriteMenu(location.href) || page?.type === "magazine");
    return platform.homeUrl() + (favorites ? "#tags" : "#settings");
  }
  function authorSearchDestination(url, value = settings) {
    const author = core.hiddenAuthorSearch(url, value);
    if (!author) return null;
    const notice = new URL("author-search.html", platform.homeUrl());
    notice.hash = author.userId;
    return notice.href;
  }
  function paidSearchNotice(url, reason) {
    const query = new URL(url).searchParams, params = new URLSearchParams({ search: reason });
    for (const key of ["q", "sort", "mode"]) {
      if (query.has(key)) params.set(key, query.get(key));
    }
    const notice = new URL("author-search.html", platform.homeUrl());
    notice.hash = params.toString();
    return notice.href;
  }
  function restrictedSearchDestination(url) {
    if (settings?.enabled && settings.hidePaidArticles && core.articleSearchContext(url) === "note_for_sale") {
      return paidSearchNotice(url, "paid-only");
    }
    return authorSearchDestination(url);
  }
  function stopPaidSearch(url) {
    if (url !== location.href || !settings?.enabled || !settings.hidePaidArticles ||
        core.articleSearchContext(url) !== "note") return false;
    leavingSearchUrl = url;
    location.replace(paidSearchNotice(url, "all-hidden"));
    return true;
  }
  function checkHome() {
    if (leavingSearchUrl === location.href) return;
    leavingSearchUrl = undefined;
    if (enabled()) {
      const destination = restrictedSearchDestination(location.href);
      if (destination) {
        leavingSearchUrl = location.href;
        location.replace(destination);
        return;
      }
      if (core.shouldRedirect(location.href, settings)) location.replace(platform.homeUrl());
    }
    if (stopped) return;
    if (!settings) { noteUi?.prepareSidebar?.(location.href); return; }
    syncedUrl = location.href;
    const restricted = userBlock?.update(settings, syncedUrl);
    if (restricted) {
      if (!blockedPage) noteUi?.update({ ...settings, enabled: false }, syncedUrl);
    } else {
      noteUi?.update(settings, syncedUrl);
      userBlock?.flush();
    }
    blockedPage = restricted;
  }
  function scheduleSync(records) {
    if (stopped) return;
    const blockChanged = userBlock?.observe(records ?? []);
    const own = node => {
      const element = node.nodeType === 1 ? node : node.parentElement;
      return Boolean(element?.closest?.("[data-oshaberi-note-owned]"));
    };
    const ownOnly = records?.length && records.every(record => own(record.target) ||
        (record.type === "childList" && [...record.addedNodes, ...record.removedNodes].length &&
          [...record.addedNodes, ...record.removedNodes].every(own)));
    if (ownOnly && !blockChanged) return;
    if (!ownOnly) {
      noteUi?.invalidatePaidCards?.();
      noteSyncPending = true;
    }
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (stopped) return;
      const syncNote = noteSyncPending || syncedUrl !== location.href;
      noteSyncPending = false;
      if (syncNote) {
        syncDashboardLinks();
        checkHome();
      } else {
        // 拡張の追加リンクも処理するが、拡張自身のDOM更新で既存UIを再描画しない。
        userBlock?.flush();
      }
    });
  }
  function onBlockAction(event) {
    return !stopped && userBlock?.intercept(event);
  }
  function onClick(event) {
    if (onBlockAction(event) || !enabled() || event.defaultPrevented || event.altKey || ![0, 1].includes(event.button)) return;
    const anchor = event.composedPath().find(node => node?.tagName === "A");
    if (!anchor || anchor.hasAttribute("download")) return;
    if (event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey || (anchor.target && anchor.target !== "_self")) {
      // ブラウザ標準の別タブ・別ウィンドウ操作は残し、noteのSPA処理だけ止める。
      // 新しく開いた公式ホームは既存の転送ルールで専用ホームへ移る。
      if (core.shouldRedirect(anchor.href, settings)) event.stopImmediatePropagation();
      return;
    }
    // クリック時の委譲処理なので、SPAで後から追加された公式タブにも対応する。
    const articleTabUrl = core.usesFollowing(settings) && anchor.getAttribute?.("data-id") === "NavigationItem" &&
      anchor.textContent?.trim() === "記事" ? core.articleSearchTabUrl(location.href, anchor.href) : null;
    const searchDestination = restrictedSearchDestination(articleTabUrl || anchor.href) || articleTabUrl;
    if (searchDestination) {
      event.preventDefault(); event.stopImmediatePropagation(); location.assign(searchDestination); return;
    }
    if (!core.shouldRedirect(anchor.href, settings)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    location.assign(homeDestination());
  }
  function onNavigate(event) {
    if (!enabled() || !event.cancelable) return;
    const destination = restrictedSearchDestination(event.destination.url);
    if (!destination && !core.shouldRedirect(event.destination.url, settings)) return;
    event.preventDefault();
    location.assign(destination || homeDestination());
  }
  async function start() {
    try {
      document.addEventListener("click", onClick, true);
      document.addEventListener("auxclick", onClick, true);
      for (const type of ["keydown", "contextmenu"]) document.addEventListener(type, onBlockAction, true);
      window.addEventListener("popstate", checkHome);
      window.addEventListener("pageshow", checkHome);
      window.addEventListener("resize", checkHome);
      window.navigation?.addEventListener("navigate", onNavigate);
      window.navigation?.addEventListener("currententrychange", checkHome);
      observer = new MutationObserver(scheduleSync);
      observer.observe(document, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["href", "src", "alt", "class", "id", "data-name", "data-creator-key", "data-comment-id", "data-link-type", "hidden", "style", "aria-hidden", "data-header-state", "aria-label", "aria-pressed", "data-id", "role", "type", "tabindex", "onclick", "contenteditable"] });
      noteUi?.prepareSidebar?.(location.href);
      unsubscribe = platform.subscribe(value => {
        if (stopped) return;
        revision++;
        settings = core.readSettings(value);
        syncDashboardLinks();
        checkHome();
      });
      const before = revision;
      const stored = await platform.load();
      if (stopped) return;
      if (revision === before) settings = core.readSettings(stored);
      syncDashboardLinks();
      checkHome();
      interval = setInterval(checkHome, 250);
    } catch (error) { stop(); console.warn("おしゃべりnote：ホーム導線の切替を停止しました。", error); }
  }
  void start();
})();
