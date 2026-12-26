// 问 AI：把"这段话 + 文章信息 + 我的问题"拼成一段提问，复制到剪贴板，再打开对应的应用去粘贴。
// 回答可以再粘贴回来，存在这篇文章下面，几家的回答并排对比。
import { put, h, sheet, toast } from "./dom.js";
import * as S from "./store.js";

const TEMPLATES = [
  "用大白话解释这段话，我不是这个领域的专家。",
  "这对电连接器、端子的产品设计意味着什么？",
  "这段话有没有夸大、站不住脚或者需要另外查证的地方？",
  "这个做法我在自己的工作里可以怎么照着试？第一步做什么？",
];

// 应用入口按 2026-12 在荣耀上实测的结果写：
//   Gemini 应用只认 gemini.google.com/gemini/download/mobile 这一个网址入口（装了应用就直接打开应用）；
//   ChatGPT 应用认 chatgpt.com 根路径。
// web 是"网页方式"用的地址。
const APPS = {
  gemini: { name: "Gemini", pkg: "com.google.android.apps.bard", app: "https://gemini.google.com/gemini/download/mobile", web: "https://gemini.google.com/app", q: false },
  chatgpt: { name: "ChatGPT", pkg: "com.openai.chatgpt", app: "https://chatgpt.com/", web: "https://chatgpt.com/", q: true },
};

export function whoList() {
  return S.cfg.moreApps ? ["Gemini", "ChatGPT", "Claude", "其他"] : ["Gemini", "ChatGPT", "其他"];
}

export function buildPrompt(item, excerpt, question) {
  const lines = [];
  lines.push(excerpt ? "我在读一篇文章，想请你帮我看懂其中一段。" : "我在读一篇文章，有个问题想请教。");
  lines.push("");
  lines.push("文章：《" + item.title + "》" + (item.title_orig ? "（原题：" + item.title_orig + "）" : ""));
  lines.push("来源：" + item.src.name + (item.published ? "，" + item.published.slice(0, 10) : ""));
  lines.push("链接：" + item.url);
  if (!excerpt && item.gist) lines.push("内容提要：" + item.gist);
  if (excerpt) {
    lines.push("");
    lines.push("这段话：");
    lines.push("「" + excerpt.trim() + "」");
  }
  lines.push("");
  lines.push("我的问题：" + question.trim());
  lines.push("");
  lines.push("请用简体中文回答。涉及事实的请说明依据；不确定的地方请直说，不要猜。");
  return lines.join("\n");
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = h("textarea", { class: "offscreen", value: text });
    ta.value = text;
    put(document.body, ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e2) {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

function openApp(id, prompt) {
  const app = APPS[id];
  const mode = id === "gemini" ? S.cfg.openGemini : S.cfg.openChatGPT;
  const withQ = (base) => {
    if (!app.q) return base;
    const q = encodeURIComponent(prompt);
    return q.length < 5000 ? base + "?q=" + q : base;      // 太长就不放进网址，靠粘贴
  };
  if (/Android/i.test(navigator.userAgent) && mode === "app") {
    // 不带"打不开就退回网页"的参数：那样会在当前页面里跳走，把阅读器顶掉。
    const u = new URL(withQ(app.app));
    location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=${app.pkg};end`;
    setTimeout(() => {
      if (document.visibilityState === "visible") toast("没能打开 " + app.name + " 应用。提问已复制，可以手动打开应用粘贴，或在设置里改成网页方式。", 5000);
    }, 1800);
  } else {
    const a = h("a", { href: withQ(app.web), target: "_blank", rel: "noopener noreferrer" });
    put(document.body, a);
    a.click();
    a.remove();
  }
}

export function openAsk(item, excerpt, question, onSaved) {
  const ex = h("textarea", { class: "ask-ex", rows: 4, placeholder: "（可以不填）想问的那段原文或译文" });
  ex.value = (excerpt || "").trim().slice(0, 3000);
  const q = h("textarea", { class: "ask-q", rows: 3, placeholder: "写下你的问题，或者点下面的常用问法" });
  q.value = question || "";
  const preview = h("pre", { class: "ask-preview" });
  const sync = () => (preview.textContent = buildPrompt(item, ex.value, q.value || "（还没写问题）"));
  ex.addEventListener("input", sync);
  q.addEventListener("input", sync);
  sync();

  const go = async (target) => {
    if (!q.value.trim()) return toast("先写下你的问题");
    const prompt = buildPrompt(item, ex.value, q.value);
    const ok = await copy(prompt);
    await S.addQA({ id: item.id, title: item.title, excerpt: ex.value.trim(), q: q.value.trim() });
    if (onSaved) onSaved();
    if (target === "share") {
      try {
        await navigator.share({ text: prompt });
      } catch (e) {
        /* 用户取消了分享 */
      }
    } else if (target) {
      toast(ok ? "提问已复制，正在打开 " + APPS[target].name + "，到那边粘贴发送" : "复制没成功，请在下面的预览里长按复制", 3500);
      setTimeout(() => openApp(target, prompt), 350);
    } else {
      toast(ok ? "提问已复制" : "复制没成功，请在下面的预览里长按复制");
    }
    close();
  };

  const bodyEl = h("div", { class: "ask" },
    h("label", { class: "lbl", text: "这段话" }), ex,
    h("label", { class: "lbl", text: "我的问题" }), q,
    h("div", { class: "chips wrap" }, TEMPLATES.map((t) => h("button", { class: "chip", onclick: () => ((q.value = t), sync()) }, t))),
    h("div", { class: "row wrap" },
      h("button", { class: "btn primary", onclick: () => go("gemini") }, "复制并打开 Gemini"),
      h("button", { class: "btn primary", onclick: () => go("chatgpt") }, "复制并打开 ChatGPT"),
      h("button", { class: "btn", onclick: () => go(null) }, "只复制"),
      S.cfg.moreApps && navigator.share ? h("button", { class: "btn", onclick: () => go("share") }, "系统分享…") : null),
    h("p", { class: "muted small", text: "提问会记在这篇文章最下面的「问答记录」里。从 AI 那边复制回答后，回来点「粘贴回答」，几家的回答可以并排对比。" }),
    h("details", { class: "fold" }, h("summary", { text: "看看会发出去什么" }), preview)
  );
  const close = sheet("问 AI", bodyEl, { tall: true });
}

// 粘贴回答：优先直接读剪贴板；读不了就弹一个框让用户自己粘贴
export async function pasteAnswer(qid, who, onDone) {
  let text = "";
  try {
    text = await navigator.clipboard.readText();
  } catch (e) {
    text = "";
  }
  const ta = h("textarea", { class: "ask-ex", rows: 12, placeholder: "把 " + who + " 的回答粘贴到这里" });
  ta.value = text || "";
  const close = sheet(who + " 的回答", h("div", null, ta,
    h("div", { class: "row end" },
      h("button", { class: "btn", onclick: () => close() }, "取消"),
      h("button", { class: "btn primary", onclick: async () => {
        if (!ta.value.trim()) return toast("还没有内容");
        await S.saveAnswer(qid, who, ta.value.trim());
        close();
        if (onDone) onDone();
      } }, "保存"))), { tall: true });
}
