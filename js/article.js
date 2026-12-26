// 文章页：精读卡（7 块）＋图解＋正文（中文 / 对照 / 原文）＋问答记录。快讯和视频也用这一页。
import { put, FLAG, TIER_FULL, bjFull, clear, ext, h, sheet, toast } from "./dom.js";
import * as S from "./store.js";
import { openAsk, pasteAnswer, whoList } from "./ask.js";
import { sections, touch } from "./home.js";

let root, current = null, io = null, selBtn = null;

export function mount(el) {
  root = el;
  document.addEventListener("selectionchange", onSelect);
}

export function leave() {
  current = null;
  if (io) io.disconnect();
  if (selBtn) selBtn.hidden = true;
}

function tag(text, cls) {
  return h("span", { class: "tag " + (cls || ""), text });
}

function section(title, tagEl, ...kids) {
  return h("section", { class: "sec" }, h("h2", { class: "sec-h" }, title, tagEl || null), kids);
}

function jump(n) {
  const el = document.getElementById("p-" + n);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 2200);
}

function paraLink(n) {
  return n ? h("button", { class: "linkish small", onclick: () => jump(n) }, "↧ 原文第 " + n + " 段") : null;
}

function ytUrl(id, at) {
  return "https://www.youtube.com/watch?v=" + encodeURIComponent(id) + (at ? "&t=" + at + "s" : "");
}

// 打开视频：安卓上直接交给 YouTube 应用（2026-12 在荣耀上核对过它认这种链接），其他设备开网页。
function ytLink(id, at, text, cls) {
  const url = ytUrl(id, at);
  if (!/Android/i.test(navigator.userAgent)) return ext(url, text, cls);
  return h("button", { class: cls, onclick: () => {
    const u = new URL(url);
    location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.google.android.youtube;end`;
    setTimeout(() => {
      if (document.visibilityState === "visible") toast("没能打开 YouTube 应用", 4000);
    }, 1800);
  } }, text);
}

function clock(sec) {
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  return (hh ? hh + ":" + String(mm).padStart(2, "0") : mm) + ":" + String(ss).padStart(2, "0");
}

// 图片：先占好位置，滚到附近再取密文、解密、显示
function lazyImg(info, alt, owner) {
  const box = h("figure", { class: "fig" });
  const img = h("img", { alt: alt || "", class: "fig-img pending" });
  if (info.w && info.h) img.style.aspectRatio = info.w + " / " + info.h;
  img.dataset.f = info.f;
  img.dataset.own = owner;
  img.addEventListener("click", () => img.src && viewer(img.src, alt));
  put(box, img);
  if (alt) put(box, h("figcaption", { text: alt }));
  if (io) io.observe(img);
  return box;
}

async function loadImg(img) {
  try {
    img.src = await S.imageURL(img.dataset.f, img.dataset.own);
    img.classList.remove("pending");
  } catch (e) {
    const note = h("div", { class: "fig-miss", text: navigator.onLine ? "这张图取不到（可能已过保留期限）" : "没联网，这张图还没存到本机" });
    img.replaceWith(note);
  }
}

function viewer(src, alt) {
  const wrap = h("div", { class: "viewer", onclick: () => wrap.remove() }, h("img", { src, alt: alt || "" }));
  put(document.body, wrap);
}

// ── 图解：由程序按 AI 整理出的结构化数据画出来 ──
function visuals(v) {
  const out = [];
  if (v.numbers) {
    out.push(h("div", { class: "viz" }, h("div", { class: "viz-h" }, "关键数字", tag("AI 整理 · 数字已与原文核对", "ok")),
      h("div", { class: "nums" }, v.numbers.map((n) =>
        h("div", { class: "num" }, h("div", { class: "num-v", text: n.value }), h("div", { class: "num-l", text: n.label }), paraLink(n.para))))));
  }
  if (v.timeline) {
    out.push(h("div", { class: "viz" }, h("div", { class: "viz-h" }, "时间线", tag("AI 整理 · 时间已与原文核对", "ok")),
      h("ol", { class: "tl" }, v.timeline.map((t) =>
        h("li", null, h("div", { class: "tl-when", text: t.when }), h("div", { class: "tl-what" }, t.what, " ", paraLink(t.para)))))));
  }
  if (v.compare) {
    const c = v.compare;
    out.push(h("div", { class: "viz" }, h("div", { class: "viz-h" }, c.title || "对比", tag("AI 整理")),
      h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
        h("thead", null, h("tr", null, c.columns.map((x) => h("th", { text: x })))),
        h("tbody", null, c.rows.map((r) => h("tr", null, r.map((x, i) => h(i ? "td" : "th", { text: x })))))))));
  }
  if (v.flow) {
    out.push(h("div", { class: "viz" }, h("div", { class: "viz-h" }, v.flow.title || "流程", tag("AI 整理")),
      h("ol", { class: "flow" }, v.flow.steps.map((s, i) =>
        h("li", null, h("span", { class: "flow-n", text: String(i + 1) }),
          h("div", null, h("div", { class: "flow-l", text: s.label }), s.note ? h("div", { class: "flow-note", text: s.note }) : null))))));
  }
  return out;
}

function cardView(item) {
  const c = item.card || {};
  const out = [];
  const ask = (q) => openAsk(item, "", q, drawQA);
  if (c.one_line) out.push(h("div", { class: "oneline" }, h("div", { class: "oneline-k", text: "一句话结论" }), h("div", { class: "oneline-v", text: c.one_line })));
  if (c.points && c.points.length) {
    out.push(section("要点", tag("AI 概括 · 原句已逐字核对", "ok"),
      h("ol", { class: "points" }, c.points.map((p) =>
        h("li", null, h("div", { class: "pt", text: p.text }),
          h("blockquote", { class: "quote" + (p.match === "near" ? " near" : "") },
            h("span", { class: "quote-k", text: "原文 " }), p.quote,
            p.match === "near" ? h("div", { class: "small muted", text: "模型引用时个别字词有出入，这里显示的是原文里的写法。" }) : null),
          paraLink(p.para))))));
  }
  const vz = c.visuals ? visuals(c.visuals) : [];
  if (vz.length) out.push(section("图解", null, vz));
  if (c.background && c.background.length) {
    out.push(section("来龙去脉", null,
      h("ul", { class: "bg" }, c.background.map((b) =>
        h("li", null, tag(b.basis === "原文" ? "原文" : "AI 补充", b.basis === "原文" ? "ok" : "ai"), " ", b.text)))));
  }
  if (c.insights && c.insights.length) {
    out.push(section(item.sec === "ai" ? "怎么照着用" : "对产品开发的启示", tag("AI 推测", "ai"),
      h("ul", { class: "ins" }, c.insights.map((b) =>
        h("li", null, b.text, " ", h("span", { class: "conf c-" + b.confidence, text: "把握：" + b.confidence }))))));
  }
  if (c.glossary && c.glossary.length) {
    out.push(section("术语小词典", tag("AI 解释", "ai"),
      h("dl", { class: "gloss" }, c.glossary.map((g) => [h("dt", { text: g.term }), h("dd", { text: g.explain })]))));
  }
  if (c.credibility) {
    const ck = c.check;
    out.push(section("可信度", tag("AI 判断", "ai"),
      h("div", { class: "cred" }, h("span", { class: "conf c-" + c.credibility.level, text: c.credibility.level }),
        h("ul", null, (c.credibility.notes || []).map((n) => h("li", { text: n })))),
      ck ? h("div", { class: "small muted", text: `程序核对：模型给了 ${ck.points_total} 个要点，${ck.points_kept} 个能在原文里逐字找到出处` +
        (ck.points_total > ck.points_kept ? `，另外 ${ck.points_total - ck.points_kept} 个对不上，已删除。` : "。") }) : null));
  }
  if (c.questions && c.questions.length) {
    out.push(section("值得追问", null,
      h("ul", { class: "qs" }, c.questions.map((q) =>
        h("li", null, h("span", { text: q }), h("button", { class: "btn small", onclick: () => ask(q) }, "问 AI"))))));
  }
  return out;
}

function textBlock(cls, b, extra) {
  const el = h("div", { class: "blk " + cls, id: b.n ? "p-" + b.n : null },
    h("div", { class: "x", text: b.x }),
    b.z ? h("div", { class: "z", text: b.z }) : null,
    b.warn ? h("div", { class: "warn-num small", text: "数字待核：译文里的数字和原文不一致，请以原文为准" }) : null,
    extra || null);
  if (!b.z) el.classList.add("noz");
  return el;
}

function blocksView(item) {
  const out = [];
  for (const b of item.blocks || []) {
    if (b.t === "h") out.push(textBlock("bh l" + (b.l || 2), b));
    else if (b.t === "p") out.push(textBlock("bp", b));
    else if (b.t === "quote") out.push(textBlock("bq", b));
    else if (b.t === "code") out.push(h("pre", { class: "blk code", id: "p-" + b.n, text: b.x }));
    else if (b.t === "list") out.push(h(b.ordered ? "ol" : "ul", { class: "blist" }, b.items.map((it) => h("li", null, textBlock("bli", it)))));
    else if (b.t === "table") {
      out.push(h("div", { class: "tbl-wrap", id: "p-" + b.n }, h("table", { class: "tbl" },
        h("tbody", null, b.rows.map((r) => h("tr", null, r.map((c) =>
          h(c.h ? "th" : "td", { class: c.z ? "" : "noz" }, h("div", { class: "x", text: c.x }), c.z ? h("div", { class: "z", text: c.z }) : null))))))));
    } else if (b.t === "img" && b.f) out.push(lazyImg(b, b.alt, item.id));
  }
  return out;
}

function videoCard(v, title, owner) {
  return h("div", { class: "vcard" },
    v.cover ? lazyImg(v.cover, "", owner) : h("div", { class: "vcard-blank", text: "视频" }),
    h("div", { class: "vcard-row" },
      h("div", { class: "small muted", text: (title || "文中的视频") + (v.dur ? " · " + clock(v.dur) : "") }),
      ytLink(v.yt, 0, "在 YouTube 打开 ▶", "btn small")));
}

function videoSections(item) {
  const v = item.video || {};
  if (!v.sections) return [];
  return [section("分段要点", tag("AI 看视频整理 · 时间点可能有偏差", "ai"),
    h("ol", { class: "vsecs" }, v.sections.map((s) =>
      h("li", null,
        h("div", { class: "vsec-h" },
          s.at !== null && s.at !== undefined ? ytLink(v.yt, s.at, clock(s.at) + " ▶", "chip time") : null,
          h("span", { class: "vsec-t", text: s.title })),
        h("ul", null, s.points.map((p) => h("li", { text: p })))))))];
}

let qaBox = null;
async function drawQA() {
  if (!current || !qaBox) return;
  const recs = (await S.listQA(current.id)).sort((a, b) => (a.at < b.at ? 1 : -1));
  clear(qaBox);
  if (!recs.length) return;
  const whos = whoList();
  put(qaBox, h("h2", { class: "sec-h", text: "问答记录" }));
  for (const r of recs) {
    const names = Array.from(new Set([...whos, ...Object.keys(r.answers || {})]));
    const filled = names.filter((w) => r.answers[w]);
    put(qaBox, h("div", { class: "qa" },
      h("div", { class: "qa-q", text: r.q }),
      r.excerpt ? h("details", { class: "fold" }, h("summary", { text: "针对的那段话" }), h("div", { class: "qa-ex", text: r.excerpt })) : null,
      h("div", { class: "qa-cols n" + Math.max(1, filled.length) }, filled.map((w) =>
        h("div", { class: "qa-a" }, h("div", { class: "qa-who" }, w,
            h("button", { class: "linkish small", onclick: async () => { await S.saveAnswer(r.qid, w, ""); drawQA(); } }, "删除")),
          h("div", { class: "qa-text", text: r.answers[w].text })))),
      h("div", { class: "row wrap" },
        names.filter((w) => !r.answers[w]).map((w) => h("button", { class: "btn small", onclick: () => pasteAnswer(r.qid, w, drawQA) }, "粘贴 " + w + " 的回答")),
        h("button", { class: "linkish small", onclick: async () => { await S.delQA(r.qid); drawQA(); } }, "删除这条记录"))));
  }
}

function onSelect() {
  if (!current || !root || root.hidden) return;
  const sel = document.getSelection();
  const text = sel ? String(sel).trim() : "";
  const inside = sel && sel.anchorNode && root.contains(sel.anchorNode);
  if (!selBtn) {
    selBtn = h("button", { class: "sel-ask", onclick: () => {
      const t = String(document.getSelection() || "").trim();
      if (t && current) openAsk(current, t, "", drawQA);
    } });
    put(document.body, selBtn);
  }
  selBtn.hidden = !(inside && text.length >= 2);
  if (!selBtn.hidden) selBtn.textContent = "问 AI（已选 " + text.length + " 字）";
}

async function share(item) {
  const c = item.card || {};
  const lines = ["《" + item.title + "》", item.src.name + (item.published ? " · " + bjFull(item.published) : "")];
  if (item.gist) lines.push("", item.gist);
  if (c.points) lines.push("", ...c.points.map((p, i) => i + 1 + ". " + p.text));
  lines.push("", "原文：" + item.url);
  const text = lines.join("\n");
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast("已复制，可以粘贴给别人");
    }
  } catch (e) {
    /* 用户取消 */
  }
}

export async function show(id) {
  leave();
  clear(root);
  window.scrollTo(0, 0);
  const item = await S.body(id);
  const m = await S.meta(id);
  if (!item || !m) {
    put(root, h("header", { class: "top" }, h("a", { class: "icon-btn", href: "#/", "aria-label": "返回" }, "←")),
      h("div", { class: "empty", text: "这篇文章不在本机了（可能已被清理）。" }));
    return;
  }
  current = item;
  io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); loadImg(e.target); }
  }, { rootMargin: "800px" });

  const favBtn = h("button", { class: "icon-btn" + (m.fav ? " on" : ""), "aria-label": "收藏", title: "收藏" }, m.fav ? "★" : "☆");
  favBtn.addEventListener("click", async () => {
    const on = await S.setFav(id, !favBtn.classList.contains("on"));
    favBtn.classList.toggle("on", on);
    favBtn.textContent = on ? "★" : "☆";
    toast(on ? "已收藏。收藏的文章会一直留在本机" : "已取消收藏");
    touch(id, { fav: on });
  });
  const foreign = item.kind === "deep" && item.lang && item.lang !== "zh";
  const art = h("article", { class: "art mode-" + (foreign ? S.cfg.mode : "orig") + (foreign ? "" : " native") });
  const setMode = (mode) => {
    art.classList.remove("mode-zh", "mode-both", "mode-orig");
    art.classList.add("mode-" + mode);
    S.saveCfg({ mode });
    modeBar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.m === mode));
  };
  const modeBar = h("div", { class: "seg" }, [["zh", "中文"], ["both", "对照"], ["orig", "原文"]].map(([k, name]) =>
    h("button", { class: S.cfg.mode === k ? "on" : "", data: { m: k }, onclick: () => setMode(k) }, name)));

  const secName = (sections().find((s) => s.id === item.sec) || {}).name || "";
  const flags = (item.flags || []).map((f) => FLAG[f]).filter(Boolean);
  const cn = item.src.region === "cn";
  put(art, 
    h("div", { class: "kicker", text: [secName, item.kind === "brief" ? "快讯" : item.kind === "video" ? "视频精读" : "精读"].filter(Boolean).join(" · ") }),
    h("h1", { class: "title", text: item.title }),
    item.title_orig ? h("div", { class: "title-orig", text: item.title_orig }) : null,
    h("div", { class: "byline" },
      h("span", { class: "badge t" + item.src.tier, text: TIER_FULL[item.src.tier] || "" }),
      h("span", { text: item.src.name + (item.src.via ? "（经 " + item.src.via + "）" : "") }),
      item.author ? h("span", { text: " · " + item.author }) : null,
      h("span", { text: " · " + (item.published ? bjFull(item.published) + "（北京时间）" : "未写日期") }),
      item.read_min ? h("span", { text: " · 约 " + item.read_min + " 分钟" }) : null),
    flags.length ? h("div", { class: "flags" }, flags.map((d) => h("div", { class: "flag " + d[1] }, h("b", { text: d[0] }), d[2] ? "：" + d[2] : ""))) : null
  );

  if (item.kind === "brief") {
    put(art, 
      h("div", { class: "oneline" }, h("div", { class: "oneline-k" }, "内容提要 ", tag("AI 根据标题和摘要概括", "ai")), h("div", { class: "oneline-v", text: item.gist || "（没有摘要）" })),
      item.why ? h("p", { class: "muted", text: "入选理由：" + item.why }) : null,
      item.video ? videoCard(item.video, "这是一个视频", id) : null
    );
  } else {
    if (item.kind === "video") put(art, videoCard(item.video, "原视频", id));
    put(art, cardView(item));
    if (item.kind === "video") put(art, videoSections(item));
    if (item.blocks && item.blocks.length) {
      put(art, h("div", { class: "body-head" },
        h("h2", { class: "sec-h" }, "正文", foreign ? tag("中文为 AI 翻译", "ai") : tag("原文", "ok")),
        foreign ? modeBar : null));
      put(art, h("div", { class: "body" }, blocksView(item)));
    }
    if (item.embeds && item.embeds.length) put(art, section("文中的视频", null, item.embeds.map((e) => videoCard(e, "", id))));
  }

  put(art, h("div", { class: "foot" },
    ext(item.url, "看原文 ↗" + (cn ? "（国内站点）" : ""), "btn"),
    h("button", { class: "btn", onclick: () => openAsk(item, "", "", drawQA) }, "问 AI"),
    h("button", { class: "btn", onclick: () => share(item) }, "分享要点"),
    item.also && item.also.length ? h("div", { class: "also" }, h("div", { class: "small muted", text: "其他来源也报了这件事：" }),
      item.also.map((a) => ext(a.url, a.name + " ↗", "linkish small"))) : null,
    h("p", { class: "small muted", text: "选中文中任意一段文字，可以直接就这段话问 AI。" })));
  qaBox = h("section", { class: "sec qa-box" });
  put(art, qaBox);

  put(root, 
    h("header", { class: "top art-top" },
      h("button", { class: "icon-btn", "aria-label": "返回", onclick: () => (history.length > 1 ? history.back() : (location.hash = "#/")) }, "←"),
      h("div", { class: "top-actions" },
        h("button", { class: "icon-btn", "aria-label": "字号", title: "字号", onclick: fontSheet }, "Aa"),
        favBtn)),
    art);
  await drawQA();
  if (!m.read) {
    await S.markRead(id);
    touch(id, { read: true });
  }
}

function fontSheet() {
  const apply = () => {
    document.documentElement.dataset.fs = String(S.cfg.fs);
    document.documentElement.dataset.font = S.cfg.font;
  };
  sheet("阅读显示", h("div", null,
    h("div", { class: "lbl", text: "字号" }),
    h("div", { class: "seg" }, ["小", "中", "大", "特大"].map((n, i) =>
      h("button", { class: S.cfg.fs === i ? "on" : "", onclick: async (e) => {
        await S.saveCfg({ fs: i });
        apply();
        e.target.parentNode.querySelectorAll("button").forEach((b, j) => b.classList.toggle("on", j === i));
      } }, n))),
    h("div", { class: "lbl", text: "字体" }),
    h("div", { class: "seg" }, [["sans", "黑体"], ["serif", "宋体"]].map(([k, n]) =>
      h("button", { class: S.cfg.font === k ? "on" : "", onclick: async (e) => {
        await S.saveCfg({ font: k });
        apply();
        e.target.parentNode.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target));
      } }, n)))));
}
