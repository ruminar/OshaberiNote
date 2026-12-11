const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { documentFromHtml } = require("./helpers/dom.cjs");

const origin = "https://note.com";
const profile = `${origin}/creator`;
const article = `${profile}/n/n123`;
const follower = `${origin}/follower`;
const display = value => JSON.parse(JSON.stringify(value));
const load = (context, file) => vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context);

function runtime(globals = {}) {
  const context = vm.createContext({ URL, AbortController, AbortSignal, setTimeout, clearTimeout, ...globals });
  for (const file of ["src/common.js", "src/articles.js", "src/site-evaluation-source.js", "src/adventure.js"]) load(context, file);
  return context;
}

test("戦闘はHP順のダメージ・新規加入者のみ生存・初戦と0スキを処理する", () => {
  const { battle } = runtime().OshaberiNoteAdventure;
  const member = (id, hp, joinedStage = 1) => ({ id, hp, joinedStage, attack: 2500 });
  const first = battle([member("a", 762), member("b", 21), member("c", 10)], 1, "a");
  assert.deepEqual(display(first.rows.map(row => row.hp)), [762, 21, 10]);
  assert.equal(first.defeated, 75);
  assert.equal(battle([member("a", 2)], 1, "a").rows[0].hp, 2);
  const zero = battle([member("a", 0)], 1, "a");
  assert.equal(zero.defeated, 25);
  assert.equal(zero.rows[0].alive, true);
  const late = battle([member("old", 9), member("new", 22, 10)], 10, "new");
  assert.equal(late.defeated, 140);
  assert.deepEqual(display(late.rows.map(row => [row.member.id, row.hp, row.extra])), [["new", 0, 11], ["old", 0, 0]]);
  assert.equal(battle([member("old", 20), member("new", 9, 10)], 10, "new").rows[0].extra, 0);
});

test("撃破数の倍率は1.0倍から0.2ずつ増え、ステージ6で基準の2倍になり、最後に切り捨てる", () => {
  const { battle } = runtime().OshaberiNoteAdventure;
  const party = [{ id: "a", hp: 100, joinedStage: 1, attack: 375 }];
  assert.deepEqual([1, 2, 3, 4, 5, 6, 10].map(stage => battle(party, stage, "a").defeated), [3, 4, 5, 6, 6, 7, 10]);
  assert.equal(battle([{ ...party[0], attack: 1000 }], 6, "a").defeated, 20);
});

test("ハードでは通常ダメージと追加ダメージが2倍になり、初戦のダメージは0", () => {
  const { battle } = runtime().OshaberiNoteAdventure;
  const member = (id, hp, joinedStage) => ({ id, hp, joinedStage, attack: 1000 });
  const first = battle([member("opening", 0, 1)], 1, "opening", true);
  assert.equal(first.rows[0].damage, 0);
  assert.equal(first.rows[0].alive, true);
  const hard = battle([member("opening", 4, 1), member("newcomer", 20, 2)], 2, "newcomer", true);
  const normal = battle([member("opening", 4, 1), member("newcomer", 20, 2)], 2, "newcomer");
  assert.equal(hard.defeated, normal.defeated * 2.5);
  assert.deepEqual(display(hard.rows.map(row => [row.damage, row.extra, row.hp])), [[6, 6, 8], [4, 0, 0]]);
});

test("無料記事へ飛ばさず、日時で最新の有料記事を特定する", () => {
  const { latest } = runtime().OshaberiNoteAdventure;
  const paid = { paid: true, publishedAt: "2026-12-11" };
  assert.equal(latest({ candidates: [{ pinned: true, publishedAt: "2026-12-01" }, paid] }), paid);
  assert.equal(latest({ candidates: [], empty: true }), null);
  assert.throws(() => latest({ candidates: [], empty: false }), /記事一覧を取得できません/);
});

test("公開日時が欠けているときは一覧の2番目を優先し、1件ならその記事を使う", () => {
  const { latest } = runtime().OshaberiNoteAdventure;
  const first = { pinned: true, publishedAt: null };
  const second = { publishedAt: "2026-12-05" };
  const third = { publishedAt: "2026-12-11" };
  assert.equal(latest({ candidates: [first, second, third] }), second);
  assert.equal(latest({ candidates: [first] }), first);
  assert.equal(latest({ candidates: [third, first] }), first);
});

test("選択済みの作者も候補に含め、空の抽選と最大3件を扱う", () => {
  const { sample } = runtime().OshaberiNoteAdventure;
  assert.deepEqual(display(sample([1, 2, 3, 4], () => 0)), [1, 2, 3]);
  assert.deepEqual(display(sample([1, 2], () => 0.99)), [2, 1]);
  assert.deepEqual(display(sample([])), []);
});

test("課金記事の要約資料は可視の公式購入境界より前の本文だけを含む", () => {
  const context = runtime();
  const { readArticle } = context.OshaberiNoteAdventure;
  const create = (body, footer) => documentFromHtml(
    `<article id="note-article"><div data-note-key="n123"><h1></h1><div><a href="${profile}"></a><time></time></div>${body}${footer}</div></article>`
  );
  const win = { getComputedStyle: () => ({ visibility: "visible" }) };
  const count = number => `<button aria-label="${number}スキ この記事にスキをつけたユーザーを見る"></button>`;
  const paid = create("", '<div id="note-paywall"></div>');
  assert.deepEqual(display(readArticle(paid, win, article, null)), { paid: true });
  const doc = create('<div id="note-body" data-name="body"><p id="preview"></p><p id="secret" hidden></p></div>',
    '<div id="note-paywall" class="note-paywall"><h2></h2></div><p id="after"></p>');
  const body = doc.getElementById("note-body");
  const boundary = doc.getElementById("note-paywall");
  const heading = boundary.querySelector("h2");
  heading.textContent = "ここから先は";
  heading.getClientRects = () => [{}];
  body.compareDocumentPosition = node => node === boundary ? 4 : 0;
  doc.getElementById("preview").textContent = "あらすじ";
  doc.getElementById("secret").textContent = "不可視の本文";
  doc.getElementById("after").textContent = "境界の後ろの本文";
  doc.querySelector("h1").textContent = "有料の記事";
  doc.querySelector("a").textContent = "作者";
  assert.deepEqual(display(readArticle(doc, win, article, null)), { paid: true, title: "有料の記事", preview: "あらすじ" });
  body.compareDocumentPosition = () => 2;
  assert.deepEqual(display(readArticle(doc, win, article, null)), { paid: true });
  boundary.remove();
  assert.deepEqual(display(readArticle(doc, win, article, null, true)), { paid: true });
  const unknown = create(`<div id="note-body" data-name="body">${count(99)}</div>`, "");
  assert.throws(() => readArticle(unknown, win, article, null), /スキ数を確認できません/);
  assert.throws(() => readArticle(unknown, win, `${profile}/n/n987`, 10), /記事の表示/);
});

test("公式ヘッダーの表示前は読まず、表示後に遅れて入るスキ数を優先する", () => {
  const doc = documentFromHtml(`<header><a href="${origin}/"></a></header>
    <article id="note-article"><div data-note-key="n123"><h1></h1><div><a href="${profile}"></a><time></time></div>
    <div id="note-body" data-name="body"></div></div></article>`);
  const headerLink = doc.querySelector("header").querySelector("a");
  const query = doc.querySelectorAll.bind(doc);
  doc.querySelectorAll = selector => selector === "header a[href]" ? [headerLink] : query(selector);
  doc.readyState = "complete";
  doc.querySelector("h1").textContent = "記事";
  doc.querySelectorAll("a")[1].textContent = "作者";
  doc.getElementById("note-body").textContent = "本文";
  const window = { getComputedStyle: () => ({ visibility: "visible" }) };
  window.top = window;
  let headerVisible = false;
  headerLink.getClientRects = () => headerVisible ? [{}] : [];
  const listeners = [];
  const homeUrl = "chrome-extension://test/home.html";
  runtime({
    window, document: doc, location: new URL(article),
    chrome: { runtime: { id: "test", getURL: () => homeUrl, onMessage: { addListener: fn => listeners.push(fn) } } },
    OshaberiNoteUi: { isOfficialHeaderLogo: anchor => anchor === headerLink, hasPaidArticleOffer: () => false }
  });
  const read = allowLikeFallback => {
    let response;
    listeners.at(-1)({ type: "adventure-read", kind: "article", url: article, likeCount: 4, allowLikeFallback },
      { id: "test", url: homeUrl }, reply => { response = reply; });
    return response;
  };
  assert.match(read(true).error, /ヘッダーの表示/);
  headerVisible = true;
  assert.equal(read(false).likeCountPending, true);
  assert.equal(read(true).value.count, 4);
  const count = doc.createElement("button");
  count.setAttribute("aria-label", "8スキ この記事にスキをつけたユーザーを見る");
  doc.querySelector("article").append(count);
  assert.equal(read(false).value.count, 8);
  assert.equal(read(true).value.count, 8);
});

for (const [paidEncounter, hard] of [[true, false], [false, false], [false, true]]) test(paidEncounter
  ? "画面操作の際だけ専用タブを遷移させ、候補の先読みと二重加入を防ぐ"
  : hard ? "ハードを開始時に選び、2.5倍の撃破数を切り捨てて各戦闘の表示と累計に使う"
    : "設定した自分のユーザーで始め、初期HPが0でも仲間を加えて冒険を続けられる", async () => {
  const html = fs.readFileSync(path.join(__dirname, "../home.html"), "utf8");
  const document = documentFromHtml(html);
  const by = id => document.getElementById(`adventure-${id}`);
  const pages = new Map([
    [profile, { authorUrl: profile, name: "作者", candidates: [{ url: article, likeCount: 0, publishedAt: "2026-12-11" }] }],
    [article, { title: "最新記事", url: article, body: "本文", bodyLength: 2500, count: 0, liked: true }],
    [`${profile}/followers`, [{ id: "creator", url: profile, name: "起点" }, { id: "follower", url: follower, name: "候補" }]],
    [`${follower}/followers`, [{ id: "creator", url: profile, name: "現在の作者名" }]],
    [follower, { authorUrl: follower, name: "候補", candidates: [
      { title: "固定記事", url: `${follower}/n/n111`, pinned: true, publishedAt: null },
      { title: "仲間の記事", url: `${follower}/n/n234`, paid: paidEncounter, publishedAt: "2026-12-11" }
    ] }],
    [`${follower}/n/n234`, paidEncounter ? { paid: true, title: "課金タイトル", preview: "無料の冒頭だけ" }
      : { title: "仲間の記事", url: `${follower}/n/n234`, body: "仲間の本文", bodyLength: 600, count: 12, liked: false }]
  ]);
  const navigations = [];
  const reads = [];
  let now = 0;
  let profileReads = 0, articleReads = 0, followerArticleReads = 0;
  let tab;
  const chrome = {
    runtime: { getManifest: () => ({}), sendMessage: async () => ({ ok: true, settings: { approvedUrl: "http://127.0.0.1:11434" } }) },
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({}) } },
    tabs: {
      getCurrent: async () => ({ windowId: 2, index: 4 }),
      create: async options => { navigations.push(["create", options.url, options.active]); return (tab = { id: 5, status: "complete", url: options.url }); },
      get: async () => tab,
      update: async (id, { url }) => { navigations.push(["update", url]); tab.url = url; },
      reload: async () => { navigations.push(["reload", tab.url]); },
      sendMessage: async (id, { url, paid, allowLikeFallback }) => {
        reads.push(url);
        if (url === article) assert.equal(by("status").textContent, "作者の最新記事を取得しています…");
        if (url === `${follower}/n/n234`) assert.equal(paid, paidEncounter);
        if (!paidEncounter && url === profile && profileReads++ === 0) return { likeCountPending: true };
        if (!paidEncounter && url === article && articleReads++ === 0) {
          assert.equal(allowLikeFallback, false);
          return { likeCountPending: true };
        }
        if (!paidEncounter && url === `${follower}/n/n234`) {
          followerArticleReads++;
          if (!allowLikeFallback) return { likeCountPending: true };
        }
        return { value: pages.get(url) };
      }
    }
  };
  const outputs = [];
  const storyPrompts = [];
  const context = runtime({
    document, chrome, addEventListener() {},
    Date: class extends Date { static now() { return now; } },
    setTimeout: (callback, duration) => { now += duration; queueMicrotask(callback); },
    OshaberiNotePlatform: { subscribe() {}, load: async () => ({ enabled: true, ollamaModel: "sample", noteUserId: paidEncounter ? "" : "creator" }) },
    OshaberiNoteOllama: { withGeneration: task => task(async (url, model, messages, signal, onText, options) => {
      outputs.push(JSON.parse(messages[1].content));
      if (options.format) storyPrompts.push(messages[0].content);
      return options.format ? '{"intro":"参上","narration":"戦闘","lines":["健在"]}' : "要約1\n要約2\n要約3";
    }) }
  });
  vm.runInContext('Math.random = () => 0', context);
  load(context, "src/adventure-ui.js");
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  by("story-prompt").value = "簡潔に実況してください。";
  assert.equal(by("hard").checked, false);
  by("hard").checked = hard;
  assert.deepEqual(navigations, []);
  assert.ok(by("status").parentElement.parentElement.children.indexOf(by("status").parentElement)
    > by("main").parentElement.children.indexOf(by("main")));
  if (paidEncounter) {
    by("start-self").fire("click");
    assert.match(by("status").textContent, /自分のnoteユーザーIDを登録/);
    assert.deepEqual(navigations, []);
    by("user").value = "creator";
    by("start-form").fire("submit");
  } else {
    by("user").value = "other";
    by("start-self").fire("click");
    assert.equal(by("user").value, "creator");
  }
  by("start-form").fire("submit");
  await flush();
  assert.deepEqual(navigations, [["create", profile, false], ["update", article]]);
  assert.match(by("battle").textContent, /要約1要約2要約3/);
  assert.match(html, /<form id="adventure-start-form">(?:(?!<\/form>)[\s\S])*LLMの生成によるゲーム内の演出メッセージ/);
  assert.doesNotMatch(by("battle").textContent, /以下はゲーム内の架空の演出です/);
  assert.match(by("battle").textContent, /帝国兵「反乱軍がいたぞー！ 皆のもの、かかれー！」作者「参上」戦闘/);
  assert.equal(outputs.length, 2);
  assert.equal(outputs[0].body, "本文");
  assert.equal(outputs[1].body, undefined);
  assert.equal(outputs[1].defeated, hard ? 62 : 25);
  assert.equal(outputs[1].leadName, outputs[1].rows[0].name);
  assert.match(storyPrompts[0], /^簡潔に実況してください。/);
  assert.match(storyPrompts[0], /戦闘表の先頭にいる作者（leadName）とその仲間たちは、同じ反乱軍の味方で、協力して帝国兵と戦います。/);
  assert.match(storyPrompts[0], /その表示名を文中に出し/);
  assert.match(storyPrompts[0], /その作者が単騎で戦う場面/);
  assert.match(storyPrompts[0], /味方同士の対戦、勝ち負け、優劣は描写しない/);
  assert.match(storyPrompts[0], /帝国兵を何人倒したかは、今回の確定撃破数（defeated）どおりに/);
  assert.match(by("battle").textContent, new RegExp(`ステージ 1 · 累計撃破数 ${hard ? 62 : 25} · 生存 1人`));
  assert.doesNotMatch(by("battle").textContent, /スコア/);
  if (hard) {
    assert.match(by("battle").textContent, /生存 1人 \(HARD\)/);
    by("hard").checked = false;
  } else {
    assert.doesNotMatch(by("battle").textContent, /\(HARD\)/);
  }
  assert.doesNotMatch(by("battle").textContent, /戦死/);
  assert.equal(outputs[1].rows[0].alive, true);
  by("tab-records").fire("click");
  assert.match(by("records").textContent, /最新記事\(スキ済み\)/);
  const articleLinks = by("records").querySelectorAll("a").filter(link => link.href === article);
  assert.equal(articleLinks.length, 1);
  assert.equal(articleLinks[0].textContent, "最新記事");
  assert.doesNotMatch(by("records").textContent, /加入時のスキ|元記事でスキを確認/);
  by("tab-main").fire("click");
  by("explore").fire("click");
  await flush();
  assert.deepEqual(navigations.at(-1), ["update", `${profile}/followers`]);
  assert.equal(navigations.length, 3);
  by("candidates").querySelectorAll("input")[1].fire("change");
  by("join").fire("click");
  by("join").fire("click");
  await flush();
  assert.deepEqual(navigations.slice(-2), [["update", follower], ["update", `${follower}/n/n234`]]);
  assert.equal(navigations.length, 5);
  if (!paidEncounter) {
    assert.equal(profileReads, 2);
    assert.equal(articleReads, 2);
    assert.equal(followerArticleReads, 6);
    assert.match(by("battle").textContent, new RegExp(`ステージ 2 · 累計撃破数 ${hard ? 79 : 32} · 生存 1人`));
    assert.match(by("battle").textContent, new RegExp(`この戦闘の撃破数 ${hard ? 17 : 7}`));
    assert.equal(outputs.at(-1).defeated, hard ? 17 : 7);
    assert.match(by("battle").textContent, /0 → 0（戦死）/);
    const newcomerHp = hard ? 4 : 8;
    assert.match(by("battle").textContent, new RegExp(`12 → ${newcomerHp}`));
    if (hard) assert.match(by("battle").textContent, /生存 1人 \(HARD\)/);
    assert.match(by("records").textContent, /耐久力 0 → 0 → 0（戦死）/);
    assert.match(by("records").textContent, new RegExp(`耐久力 12 → ${newcomerHp}`));
    assert.doesNotMatch(by("records").textContent, /仲間の記事\(スキ済み\)/);
    assert.doesNotMatch(by("battle").textContent, /冒険終了/);
    assert.equal(by("explore").hidden, false);
    by("explore").fire("click");
    await flush();
    assert.equal(reads.at(-1), `${follower}/followers`);
    const before = [reads.length, outputs.length];
    by("candidates").querySelector("input").fire("change");
    by("join").fire("click");
    await flush();
    assert.deepEqual([reads.length, outputs.length], before);
    assert.match(by("battle").textContent, /現在の作者名（多重加入）最新記事\(スキ済み\)要約1要約2要約3/);
    assert.doesNotMatch(by("battle").textContent, /仲間の記事|助太刀いたす/);
    assert.match(by("battle").textContent, /ここまでか……/);
    assert.match(by("battle").textContent, /くっ、また同じ道に戻ってしまった！/);
    return;
  }
  assert.equal(outputs.length, 3);
  assert.deepEqual(outputs[2], { title: "課金タイトル", body: "無料の冒頭だけ" });
  for (const view of [by("battle"), by("records")]) {
    assert.match(view.textContent, /課金タイトル（課金記事）/);
    assert.match(view.textContent, /無料公開部分の要約/);
    assert.equal(view.querySelectorAll('[class="adventure-paid"]').length, 2);
    assert.ok(!view.querySelectorAll("a").some(link => link.href === `${follower}/n/n234`));
  }
  assert.match(by("battle").textContent, /くっ、課金記事だ/);
  assert.doesNotMatch(by("battle").textContent, /健在/);
  assert.match(by("battle").textContent, /最新記事が課金記事/);

  const latestFollower = `${follower}/n/n234`;
  const summaries = title => outputs.filter(value => value.title === title && value.body).length;
  by("start-form").fire("submit");
  await flush();
  assert.equal(reads.filter(url => url === article).length, 1);
  assert.equal(summaries("最新記事"), 1);
  assert.match(by("battle").textContent, /要約1要約2要約3/);
  assert.equal(outputs.length, 4); // 起点の記事は再要約せず、戦闘演出だけを生成する。
  by("explore").fire("click");
  await flush();
  by("candidates").querySelectorAll("input")[0].fire("change");
  by("join").fire("click");
  await flush();
  assert.match(by("battle").textContent, /同じ道/);

  by("user").value = "follower";
  by("start-form").fire("submit");
  await flush();
  assert.equal(reads.filter(url => url === latestFollower).length, 2);
  assert.equal(summaries("課金タイトル"), 2); // 仲間として遭遇した記事は次回用キャッシュに入れない。
  by("start-form").fire("submit");
  await flush();
  assert.equal(reads.filter(url => url === latestFollower).length, 2);
  assert.equal(summaries("課金タイトル"), 2);

  by("summary-prompt").value = "変更した要約指示";
  by("start-form").fire("submit");
  await flush();
  assert.deepEqual(navigations.at(-1), ["reload", follower]);
  assert.equal(reads.filter(url => url === latestFollower).length, 2);
  assert.equal(summaries("課金タイトル"), 3);

  by("user").value = "creator";
  by("start-form").fire("submit");
  await flush();
  assert.equal(reads.filter(url => url === article).length, 2);
  assert.equal(summaries("最新記事"), 2);
});

test("冒険は起点と抽選前・仲間確定時の完全ブロックを照合し、既存の戦績を維持する", async () => {
  const document = documentFromHtml(fs.readFileSync(path.join(__dirname, "../home.html"), "utf8"));
  const by = id => document.getElementById("adventure-" + id);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const visits = [];
  let tab, changed;
  const rules = ids => ids.map(userId => ({ userId, displayName: "", action: "hide" }));
  let current = { enabled: true, noteUserId: "me", strictUserBlockEnabled: true, authorDisplayRevision: 1, authorDisplayRules: rules(["friend", "creator"]) };
  const update = ids => { current = { ...current, authorDisplayRevision: current.authorDisplayRevision + 1, authorDisplayRules: rules(ids) }; changed(current); };
  const context = runtime({ document, addEventListener() {}, setTimeout: callback => queueMicrotask(callback),
    chrome: { runtime: { getManifest: () => ({}) }, permissions: {}, storage: { local: { get: async () => ({}) } }, tabs: {
      getCurrent: async () => ({ windowId: 2, index: 4 }),
      create: async ({ url }) => { visits.push(url); return tab = { id: 5, status: "complete", url }; },
      get: async () => tab, update: async (_, { url }) => { visits.push(url); tab.url = url; },
      sendMessage: async (_, { kind }) => ({ value: kind === "followers" ? [
        { id: "follower", url: follower, name: "候補" },
        { id: "friend", url: "https://note.com/friend", name: "抽選対象外" }
      ] : kind === "profile" ? { name: "起点の作者", authorUrl: profile, candidates: [{ url: article, publishedAt: "2026-12-11" }] } :
        { title: "起点の記事", url: article, body: "本文", bodyLength: 1500, count: 12 } })
    } },
    OshaberiNotePlatform: { load: async () => current, subscribe: listener => { changed = listener; } }
  });
  load(context, "src/adventure-ui.js");
  await flush();
  by("user").value = profile;
  by("start-form").fire("submit");
  await flush();
  assert.match(by("status").textContent, /完全ブロック/);
  assert.deepEqual(visits, []);
  update(["friend"]);
  by("start-form").fire("submit");
  await flush();
  assert.match(by("battle").textContent, /ステージ 1 · 累計撃破数 15/);
  by("explore").fire("click");
  await flush();
  assert.equal(by("candidates").querySelectorAll("input").length, 1);
  assert.doesNotMatch(by("candidates").textContent, /抽選対象外/);
  by("candidates").querySelector("input").fire("change");
  update(["friend", "follower", "creator"]);
  by("join").fire("click");
  await flush();
  assert.deepEqual(visits, [profile, article, profile + "/followers"]);
  assert.match(by("battle").textContent, /この先に道はなかった/);
  assert.match(by("battle").textContent, /ステージ 1 · 累計撃破数 15/);
  assert.doesNotMatch(by("records").textContent, /起点の作者|起点の記事/);
  update([]);
  assert.match(by("records").textContent, /起点の記事/);
});
