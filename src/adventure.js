// SPDX-License-Identifier: GPL-3.0-only
(() => {
  "use strict";
  const core = globalThis.OshaberiNote;
  const source = globalThis.OshaberiNoteEvaluationSource;
  const articles = globalThis.OshaberiNoteArticles;
  const api = globalThis.browser ?? globalThis.chrome;
  const profileUrl = value => `https://note.com/${core.authorId(value).toLowerCase()}`;
  const visible = (node, win) => Boolean(node?.getClientRects().length &&
    win.getComputedStyle(node).visibility === "visible" &&
    !node.closest('[hidden], [aria-hidden="true"], [data-oshaberi-note-owned]'));

  function avatar(value) {
    try {
      const url = new URL(value);
      if (!url.username && !url.password && ["https://assets.st-note.com", "https://d2l930y2yx77uc.cloudfront.net"].includes(url.origin)) return url.href;
    } catch { /* アイコンがない場合は文字で表示する。 */ }
    return "";
  }

  function latest(profile) {
    const entries = profile.candidates;
    if (!entries.length) {
      if (profile.empty) return null;
      throw new Error("クリエイターページの記事一覧を取得できませんでした。");
    }
    if (entries.some(entry => !Number.isFinite(Date.parse(entry.publishedAt)))) return entries[1] ?? entries[0];
    return [...entries].sort((first, second) => Date.parse(second.publishedAt) - Date.parse(first.publishedAt))[0];
  }

  function followers(doc, win, url) {
    const canonical = doc.querySelector('link[rel="canonical"]');
    if (canonical?.href !== url) throw new Error("表示中のフォロワー一覧を確認できません。");
    const sections = [...doc.querySelectorAll("#main-content section")].filter(section =>
      [...section.querySelectorAll("header h2")].some(title => visible(title, win) && title.textContent.trim() === "フォロワー"));
    if (sections.length !== 1) throw new Error("公開フォロワー一覧を確認できません。");
    const section = sections[0];
    const list = section.querySelector('ul[data-creator-list="true"]');
    const records = new Map();
    for (const row of list?.children ?? []) {
      if (row.tagName !== "LI" || !row.hasAttribute("data-creator-key") || !visible(row, win)) continue;
      const link = [...row.children].find(item => item.tagName === "A" && item.hasAttribute("title"));
      const name = link?.getAttribute("title")?.trim();
      if (!name) continue;
      try {
        const url = profileUrl(link.href);
        if (url !== link.href.replace(/\/$/, "")) continue;
        const id = core.authorId(url);
        records.set(id, { id, url, name, avatar: avatar(row.querySelector('[data-name="avatar"] img')?.src) });
      } catch { /* 公式プロフィールに一致する行だけを使う。 */ }
    }
    if (records.size) return [...records.values()];
    if ([...section.querySelectorAll("header p")].some(count => visible(count, win) && /^0\s*人$/.test(count.textContent.trim()))) return [];
    throw new Error("フォロワーの件数または一覧を確認できません。");
  }

  function sample(records, random = Math.random) {
    const pool = [...records], choices = [];
    while (pool.length && choices.length < 3) {
      choices.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    }
    return choices;
  }

  function battle(party, stage, joinedId, hard = false) {
    const firstBattle = stage === 1;
    const damageMultiplier = hard ? 2 : 1;
    const alive = party.filter(member => firstBattle || member.hp > 0);
    const totalAttack = alive.reduce((sum, member) => sum + member.attack, 0);
    // 基準は攻撃力100につき1体。初戦の1倍からステージごとに0.2ずつ増え、ステージ6で2倍。
    const baseDefeated = Math.floor(totalAttack * (stage + 4) / 500);
    const defeated = hard ? Math.floor(baseDefeated * 2.5) : baseDefeated;
    const ordered = [...party].sort((first, second) => second.hp - first.hp || first.joinedStage - second.joinedStage);
    const rows = ordered.map((member, index) => {
      const damage = !firstBattle && member.hp > 0
        ? Math.min(member.hp, (2 ** (alive.length - index - 1) + stage - 1) * damageMultiplier)
        : 0;
      return { member, before: member.hp, hp: member.hp - damage, damage, extra: 0 };
    });
    const survivors = rows.filter(row => row.hp > 0);
    if (stage > 1 && survivors.length === 1 && survivors[0].member.id === joinedId) {
      const row = survivors[0];
      row.extra = Math.min(row.hp, row.damage);
      row.hp -= row.extra;
    }
    for (const row of rows) row.alive = firstBattle || row.hp > 0;
    return { defeated, rows };
  }

  function readPaidPreview(doc, win, url, body, paywall) {
    // 購入済みの表示や未知のDOMから、有料部分の混入を推定で許可しない。
    const officialBoundary = paywall?.tagName === "DIV" && paywall.classList.contains("note-paywall") &&
      [...paywall.querySelectorAll("h2")].some(heading => heading.textContent.trim() === "ここから先は" && visible(heading, win));
    if (!officialBoundary || !body || body.contains(paywall) || !(body.compareDocumentPosition(paywall) & 4)) return { paid: true };
    try {
      const { title, body: preview } = articles.extract(doc, win, url);
      return { paid: true, title, preview };
    } catch { return { paid: true }; }
  }

  function readArticle(doc, win, url, knownLikeCount, knownPaid = false) {
    const id = articles.page(url).articleId;
    const article = doc.querySelector('article[id="note-article"]');
    const body = article?.querySelector('[id="note-body"]');
    const region = body?.closest("[data-note-key]") ?? article?.querySelector("[data-note-key]");
    if (!region || !article.contains(region) || region.getAttribute("data-note-key") !== id) throw new Error("記事の表示を確認できません。");
    const paywalls = [...article.querySelectorAll('[id="note-paywall"]')].filter(wall => !body?.contains(wall));
    if (knownPaid || paywalls.length ||
        [...region.querySelectorAll("header, h1")].some(node => !body?.contains(node) && globalThis.OshaberiNoteUi?.hasPaidArticleOffer(node))) {
      return readPaidPreview(doc, win, url, body, paywalls.length === 1 ? paywalls[0] : null);
    }
    if (!body) throw new Error("記事本文の表示を確認できません。");
    const counts = new Set();
    let liked = null;
    for (const button of article.querySelectorAll("button")) {
      if (body.contains(button) || button.closest('[data-oshaberi-note-owned]')) continue;
      const match = /^(\d+|\d{1,3}(?:,\d{3})+)スキ この記事にスキをつけたユーザーを見る$/.exec(button.getAttribute("aria-label") ?? "");
      if (match) {
        const count = Number(match[1].replaceAll(",", ""));
        if (Number.isSafeInteger(count)) counts.add(count);
      }
      const icon = button.querySelector('svg[data-id="Icon"][role="img"][aria-label="スキ"], svg[data-id="Icon"][role="img"][aria-label="スキを取り消す"]');
      if (icon && ["true", "false"].includes(button.getAttribute("aria-pressed"))) liked = button.getAttribute("aria-pressed") === "true";
    }
    const count = counts.size === 1 ? [...counts][0] : counts.size ? null : knownLikeCount;
    if (!Number.isSafeInteger(count) || count < 0) {
      throw Object.assign(new Error("記事のスキ数を確認できませんでした。"), { code: "LIKE_COUNT_PENDING" });
    }
    return { ...articles.extract(doc, win, url, true), count, liked };
  }

  if (api?.runtime?.id && globalThis.location?.origin === "https://note.com" && window === window.top) {
    api.runtime.onMessage.addListener((message, sender, respond) => {
      if (message?.type !== "adventure-read" || sender.id !== api.runtime.id || sender.url?.split(/[?#]/)[0] !== api.runtime.getURL("home.html")) return false;
      if (document.readyState !== "complete" || location.href.replace(/\/$/, "") !== message.url) {
        respond({ waiting: true });
        return false;
      }
      if ((message.kind === "profile" || message.kind === "article") &&
          ![...document.querySelectorAll("header a[href]")].some(anchor =>
            globalThis.OshaberiNoteUi?.isOfficialHeaderLogo(anchor, message.url) && visible(anchor, window))) {
        const page = message.kind === "profile" ? "公開プロフィール" : "記事ページ";
        respond({ waiting: true, error: `${page}のヘッダーの表示を確認できませんでした。` });
        return false;
      }
      try {
        let value;
        if (message.kind === "profile") {
          value = source.readProfile(document, window, message.url, true);
          const entry = latest(value);
          if (entry && !entry.paid && entry.likeCount === null && !message.allowLikeFallback) {
            respond({ likeCountPending: true, error: "記事一覧でスキ数の表示を待っています。" });
            return false;
          }
        } else if (message.kind === "followers") {
          value = followers(document, window, message.url);
        } else if (message.kind === "article") {
          const fallbackCount = message.allowLikeFallback ? message.likeCount : null;
          value = readArticle(document, window, message.url, fallbackCount, message.paid === true);
        } else {
          return false;
        }
        respond({ value });
      } catch (error) {
        respond({ error: error.message, likeCountPending: error.code === "LIKE_COUNT_PENDING" });
      }
      return false;
    });
  }
  globalThis.OshaberiNoteAdventure = Object.freeze({ profileUrl, avatar, latest, followers, sample, battle, readArticle });
})();
