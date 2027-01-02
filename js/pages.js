// 三个辅助页面：第一次打开时导入密钥、设置、云端状态。
import { put, ago, bjFull, bytes, clear, confirmBox, h, sheet, toast } from "./dom.js";
import * as S from "./store.js";
import { headInfo, prefetchImages, refresh } from "./sync.js";

function top(title) {
  return h("header", { class: "top" },
    h("button", { class: "icon-btn", "aria-label": "返回", onclick: () => (history.length > 1 ? history.back() : (location.hash = "#/")) }, "←"),
    h("div", { class: "app-title", text: title }), h("div", { class: "top-actions" }));
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: type || "text/plain" }));
  const a = h("a", { href: url, download: name });
  put(document.body, a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ── 第一次打开：导入数据密钥 ──
export function welcome(root, onDone) {
  clear(root);
  const ta = h("textarea", { class: "key-in", rows: 3, placeholder: "把数据密钥粘贴到这里（43 个字符）", autocomplete: "off", spellcheck: "false" });
  const msg = h("div", { class: "small", role: "status" });
  const go = async () => {
    msg.className = "small";
    msg.textContent = "正在验证…";
    try {
      await S.adoptKey(ta.value);
      ta.value = "";
      msg.textContent = "";
      onDone();
    } catch (e) {
      msg.className = "small bad-text";
      msg.textContent = e instanceof TypeError ? "没连上网络。第一次导入需要联网验证密钥。" : e.message;
    }
  };
  const file = h("input", { type: "file", class: "offscreen", accept: ".key,.txt,text/plain" });
  file.addEventListener("change", async () => {
    if (file.files && file.files[0]) {
      ta.value = (await file.files[0].text()).trim();
      go();
    }
  });
  put(root, h("div", { class: "welcome" },
    h("h1", { text: "先导入数据密钥" }),
    h("p", { class: "muted", text: "这个应用里的内容都是加密存放的，要用你自己的数据密钥才能打开。密钥只保存在这台手机上，不会上传到任何地方。" }),
    ta,
    h("div", { class: "row wrap" },
      h("button", { class: "btn primary", onclick: go }, "导入"),
      h("button", { class: "btn", onclick: async () => {
        try {
          ta.value = (await navigator.clipboard.readText()).trim();
        } catch (e) {
          toast("读不到剪贴板，请长按输入框手动粘贴");
        }
      } }, "从剪贴板粘贴"),
      h("button", { class: "btn", onclick: () => file.click() }, "从文件导入")),
    file, msg));
}

// ── 设置 ──
function row(title, desc, control) {
  return h("div", { class: "set-row" }, h("div", { class: "set-text" }, h("div", { class: "set-t", text: title }), desc ? h("div", { class: "small muted", text: desc }) : null), control);
}

function toggle(key, after) {
  const b = h("button", { class: "switch" + (S.cfg[key] ? " on" : ""), role: "switch", "aria-checked": S.cfg[key] ? "true" : "false" });
  b.addEventListener("click", async () => {
    await S.saveCfg({ [key]: !S.cfg[key] });
    b.classList.toggle("on", S.cfg[key]);
    b.setAttribute("aria-checked", S.cfg[key] ? "true" : "false");
    if (after) after();
  });
  return b;
}

function seg(key, options, after) {
  return h("div", { class: "seg" }, options.map(([k, name]) =>
    h("button", { class: S.cfg[key] === k ? "on" : "", onclick: async (e) => {
      await S.saveCfg({ [key]: k });
      e.target.parentNode.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target));
      if (after) after();
    } }, name)));
}

export function applyLook() {
  const d = document.documentElement.dataset;
  d.fs = String(S.cfg.fs);
  d.font = S.cfg.font;
  d.theme = S.cfg.theme;
}

export async function settings(root) {
  clear(root);
  const u = await S.usage();
  const info = await headInfo();
  const fileIn = h("input", { type: "file", class: "offscreen", accept: ".json,application/json" });
  fileIn.addEventListener("change", async () => {
    if (!fileIn.files || !fileIn.files[0]) return;
    try {
      const n = await S.importFavs(JSON.parse(await fileIn.files[0].text()));
      toast("已导入 " + n + " 篇收藏");
    } catch (e) {
      toast("导入失败：" + e.message, 4000);
    }
  });
  const showKey = async () => {
    const k = await S.keyText();
    sheet("数据密钥", h("div", null,
      h("p", { class: "muted", text: "换手机、重装应用或清空数据后，要用它重新导入。请存到只有你自己能看到的地方，不要发到群里。" }),
      h("pre", { class: "key-show", text: k }),
      h("div", { class: "row wrap" },
        h("button", { class: "btn primary", onclick: async () => {
          await navigator.clipboard.writeText(k);
          toast("已复制。用完建议再复制点别的东西，把剪贴板盖掉");
        } }, "复制"),
        h("button", { class: "btn", onclick: () => download("data.key", k) }, "存为文件"))));
  };
  put(root, top("设置"), h("div", { class: "page" },
    h("h2", { class: "set-h", text: "阅读" }),
    row("字号", null, seg("fs", [[0, "小"], [1, "中"], [2, "大"], [3, "特大"]], applyLook)),
    row("字体", null, seg("font", [["sans", "黑体"], ["serif", "宋体"]], applyLook)),
    row("主题", null, seg("theme", [["auto", "跟随系统"], ["light", "浅色"], ["dark", "深色"]], applyLook)),
    row("外文文章默认显示", "在文章页随时可以切换", seg("mode", [["zh", "中文"], ["both", "对照"], ["orig", "原文"]])),

    h("h2", { class: "set-h", text: "同步" }),
    row("打开时自动检查更新", "只在应用开着的时候做，不在后台运行", toggle("autoRefresh")),
    row("刷新后把图片存到本机", "这样断网时也能看图", toggle("autoImages")),
    row("加载更早的内容", "第一次同步只取最近 14 天，点这里把云端保留的全部取回来",
      h("button", { class: "btn small", onclick: async (e) => {
        e.target.disabled = true;
        try {
          const r = await refresh(null, { all: true });
          toast("取回 " + r.items + " 条");
        } catch (err) {
          toast("没取成：" + err.message, 4000);
        }
        e.target.disabled = false;
      } }, "加载")),
    row("本机存储", `文章 ${u.items} 条，图片 ${u.imgs} 张，收藏 ${u.favs} 篇；占用 ${bytes(u.used)}` + (u.persisted ? "；系统已承诺不自动清理" : "；系统空间紧张时可能自动清理，重要的请导出收藏"),
      h("button", { class: "btn small", onclick: async () => {
        const r = await S.pruneLocal(30, 7);
        toast(`清掉了 ${r.items} 条旧文章、${r.imgs} 张旧图片（收藏的不动）`);
      } }, "清理旧内容")),

    h("h2", { class: "set-h", text: "问 AI" }),
    row("打开 Gemini 的方式", "调不起应用时改成网页", seg("openGemini", [["app", "应用"], ["web", "网页"]])),
    row("打开 ChatGPT 的方式", null, seg("openChatGPT", [["app", "应用"], ["web", "网页"]])),
    row("更多 AI 应用", "打开后，“问 AI”里多一个“系统分享”，可以把提问发给手机上任何应用；粘贴回答时也多一个 Claude 栏。要不要开由你自己定。", toggle("moreApps")),

    h("h2", { class: "set-h", text: "收藏" }),
    row("导出收藏", "连同精读卡、正文、译文和问答记录存成一个文件（不含图片）。换手机前、或者想留底时用。",
      h("button", { class: "btn small", onclick: async () => {
        const data = await S.exportFavs();
        if (!data.items.length) return toast("还没有收藏");
        download("收藏-" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify(data), "application/json");
      } }, "导出")),
    row("导入收藏", "把以前导出的文件读回来", h("button", { class: "btn small", onclick: () => fileIn.click() }, "导入")),
    fileIn,

    h("h2", { class: "set-h", text: "数据密钥" }),
    row("查看 / 备份密钥", "换手机或重装时要用", h("button", { class: "btn small", onclick: showKey }, "查看")),

    h("h2", { class: "set-h", text: "应用" }),
    row("云端运行情况", info.head ? "云端更新 " + bjFull(info.head.generated) : "还没有同步过", h("a", { class: "btn small", href: "#/status" }, "查看")),
    row("更新应用", "版本 " + (window.__shell || "") + "。界面不对劲或提示有新版本时点这里",
      h("button", { class: "btn small", onclick: () => window.__updateApp() }, "更新")),
    row("清空本机数据", "删掉这台手机上的全部文章、图片、收藏、问答和密钥。清空后要重新导入密钥。",
      h("button", { class: "btn small danger", onclick: async () => {
        if (await confirmBox("清空本机数据", "收藏和问答记录也会删掉，而且找不回来。建议先导出收藏。确定要清空吗？", "清空")) {
          await S.forgetAll();
          location.hash = "#/";
          location.reload();
        }
      } }, "清空"))
  ));
}

// ── 云端状态 ──
const STOP = { limit: "被限流", cap: "到了自设上限", safety: "内容安全拒答", server: "模型服务器故障", account: "账号/密钥/地区问题", model: "型号不存在", request: "请求格式问题" };

export async function status(root) {
  clear(root);
  const { head, synced } = await headInfo();
  const page = h("div", { class: "page" });
  put(root, top("云端运行情况"), page);
  if (!head) {
    put(page, h("div", { class: "empty", text: "还没有同步过。" }));
    return;
  }
  const s = head.status || {};
  const run = s.run || {};
  put(page, 
    h("h2", { class: "set-h", text: "最近一轮" }),
    h("div", { class: "kv" },
      h("div", null, "运行时间", h("b", { text: bjFull(head.generated) + "（北京时间）" })),
      h("div", null, "结果", h("b", { class: run.ok === false ? "bad-text" : "", text: run.ok === false ? "需要处理" : run.stopped ? "提前结束（" + (STOP[run.stopped] || run.stopped) + "）" : "正常" })),
      h("div", null, "新增", h("b", { text: `精读 ${run.deep || 0} 篇，快讯 ${run.brief || 0} 条` })),
      h("div", null, "采集 / 评审", h("b", { text: `${run.collected || 0} 条 / ${run.judged || 0} 条` })),
      h("div", null, "排队待精读", h("b", { text: String(run.queue || 0) + " 篇" })),
      h("div", null, "本机上次同步", h("b", { text: synced ? ago(new Date(synced).toISOString()) : "—" }))),
    run.note ? h("p", { class: run.ok === false ? "bad-text" : "muted", text: run.note }) : null
  );
  if (s.usage) {
    put(page, h("h2", { class: "set-h", text: "模型调用（当天）" }),
      h("div", { class: "kv" }, Object.entries(s.usage).map(([m, u]) => h("div", null, m, h("b", { text: `${u.used} / ${u.cap} 次` })))));
  }
  if (s.sources) {
    put(page, h("h2", { class: "set-h", text: `来源（${s.sources.ok}/${s.sources.total} 正常）` }));
    if (s.sources.bad && s.sources.bad.length) {
      put(page, h("div", { class: "src-list" }, s.sources.bad.map((b) =>
        h("div", { class: "src-row" }, h("div", null, h("b", { text: b.name }), h("span", { class: "small muted", text: "  连续 " + b.fails + " 次没取到" })),
          h("div", { class: "small muted", text: (b.err || "") + (b.last_ok ? " · 上次正常 " + bjFull(b.last_ok) : " · 还没成功过") })))));
    } else put(page, h("p", { class: "muted", text: "全部正常。" }));
  }
  put(page, h("h2", { class: "set-h", text: "云端保留的内容" }),
    h("p", { class: "muted", text: `共 ${head.rounds.length} 轮，最早 ${head.rounds.length ? bjFull(head.rounds[0].at) : "—"}。更早的内容云端已按期限清理，已经在本机的不受影响。` }));
}
