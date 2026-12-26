// 首页：顶栏、栏目页签、文章列表。
import { put, FLAG, TIER, ago, bjFull, clear, dayLabel, h, toast } from "./dom.js";
import * as S from "./store.js";
import { headInfo, prefetchImages, refresh } from "./sync.js";

const DEFAULT_SECTIONS = [
  { id: "industry", name: "本行业" },
  { id: "ai", name: "AI" },
  { id: "policy", name: "政策" },
];
const st = { tab: null, next: null, loading: false, done: false, lastDay: "", secFilter: "", sections: DEFAULT_SECTIONS, busy: false };
let root, tabsEl, listEl, statusEl, refreshBtn, sentinel, filterEl, titleEl;

export function mount(el) {
  root = el;
  titleEl = h("div", { class: "app-title", text: "崇界" });
  refreshBtn = h("button", { class: "icon-btn", "aria-label": "刷新", title: "刷新", onclick: () => doRefresh(true) },
    h("span", { class: "ico-refresh", text: "↻" }));
  put(root, 
    h("header", { class: "top" },
      titleEl,
      h("div", { class: "top-actions" }, refreshBtn,
        h("a", { class: "icon-btn", href: "#/set", "aria-label": "设置", title: "设置" }, "⚙"))),
    (statusEl = h("div", { class: "status-line" })),
    (tabsEl = h("nav", { class: "tabs", role: "tablist" })),
    (filterEl = h("div", { class: "chips" })),
    (listEl = h("main", { class: "list" })),
    (sentinel = h("div", { class: "sentinel" }))
  );
  new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && more(), { rootMargin: "600px" }).observe(sentinel);
}

export async function start() {
  const info = await headInfo();
  applyHead(info.head);
  st.tab = (await S.cfg.lastTab) || st.sections[0].id;
  if (![...st.sections.map((s) => s.id), "brief", "fav"].includes(st.tab)) st.tab = st.sections[0].id;
  await drawTabs();
  await reload();
  drawStatus(info.head, info.synced);
  const stale = !info.synced || Date.now() - info.synced > 30 * 60000;
  if (S.cfg.autoRefresh && navigator.onLine && stale) doRefresh(false);
}

function applyHead(head) {
  if (head && head.app) {
    if (Array.isArray(head.app.sections) && head.app.sections.length) st.sections = head.app.sections;
    if (head.app.title) {
      titleEl.textContent = head.app.title;
      document.title = head.app.title;
    }
  }
}

async function drawTabs() {
  const counts = await S.unreadCounts();
  const tabs = [...st.sections.map((s) => [s.id, s.name]), ["brief", "快讯"], ["fav", "收藏"]];
  clear(tabsEl);
  for (const [id, name] of tabs) {
    const n = id === "fav" ? 0 : counts[id] || 0;
    put(tabsEl, 
      h("button", { class: "tab" + (id === st.tab ? " on" : ""), role: "tab", "aria-selected": id === st.tab ? "true" : "false",
          onclick: () => pick(id) },
        name, n ? h("span", { class: "tab-n", text: n > 99 ? "99+" : String(n) }) : null)
    );
  }
  clear(filterEl);
  filterEl.hidden = st.tab !== "brief";
  if (st.tab === "brief") {
    for (const [id, name] of [["", "全部"], ...st.sections.map((s) => [s.id, s.name])]) {
      put(filterEl, h("button", { class: "chip" + (st.secFilter === id ? " on" : ""), onclick: () => ((st.secFilter = id), drawTabs(), reload()) }, name));
    }
  }
}

async function pick(id) {
  if (st.tab === id) return window.scrollTo({ top: 0, behavior: "smooth" });
  st.tab = id;
  S.saveCfg({ lastTab: id });
  await drawTabs();
  await reload();
  window.scrollTo(0, 0);
}

export async function reload() {
  st.next = null;
  st.done = false;
  st.lastDay = "";
  clear(listEl);
  await more();
}

async function more() {
  if (st.loading || st.done || !st.tab) return;
  st.loading = true;
  try {
    const tab = st.tab;
    let rows;
    if (tab === "fav") {
      rows = await S.favs();
      st.done = true;
    } else {
      const f = tab === "brief" && st.secFilter ? (m) => m.sec === st.secFilter : null;
      const res = await S.list(tab, st.next, 30, f);
      rows = res.rows;
      st.next = res.next;
      if (!res.next) st.done = true;
    }
    if (tab !== st.tab) return;
    if (!rows.length && !listEl.firstChild) {
      put(listEl, h("div", { class: "empty" },
        tab === "fav" ? "还没有收藏。读到好文章，点右上角的 ☆ 就会收在这里。" : "这里还没有内容。点右上角的 ↻ 刷新。"));
    }
    for (const m of rows) {
      const day = tab === "fav" ? "" : dayLabel(m.added);
      if (day && day !== st.lastDay) {
        st.lastDay = day;
        put(listEl, h("div", { class: "day", text: day }));
      }
      put(listEl, card(m, tab));
    }
  } finally {
    st.loading = false;
  }
}

function badges(m) {
  const out = [];
  for (const f of m.flags || []) {
    const d = FLAG[f];
    if (d && !["partial_translation", "no_translation", "truncated", "undated"].includes(f))
      out.push(h("span", { class: "badge " + d[1], text: d[0], title: d[2] }));
  }
  return out;
}

function card(m, tab) {
  const deep = m.kind !== "brief";
  const secName = (st.sections.find((s) => s.id === m.sec) || {}).name || "";
  const metaLine = h("div", { class: "card-meta" },
    h("span", { class: "badge t" + m.src.tier, text: TIER[m.src.tier] || "" }),
    h("span", { class: "src", text: m.src.name }),
    h("span", { class: "dot", text: "·" }),
    h("span", { text: m.published ? ago(m.published) : "未写日期" }),
    deep && m.read_min ? [h("span", { class: "dot", text: "·" }), h("span", { text: m.read_min + " 分钟" })] : null,
    (tab === "brief" || tab === "fav") && secName ? [h("span", { class: "dot", text: "·" }), h("span", { text: secName })] : null,
    m.kind === "video" ? h("span", { class: "badge accent", text: "视频" }) : null,
    badges(m)
  );
  return h("a", { class: "card " + (deep ? "deep" : "brief") + (m.read ? " read" : ""), href: "#/a/" + m.id, data: { id: m.id } },
    h("div", { class: "card-main" },
      h("div", { class: "card-title", text: m.title }),
      m.gist ? h("div", { class: "card-gist", text: m.gist }) : null,
      metaLine),
    deep && m.thumb ? h("img", { class: "thumb", src: m.thumb, alt: "", loading: "lazy" }) : null,
    m.fav && tab !== "fav" ? h("span", { class: "fav-mark", text: "★", "aria-label": "已收藏" }) : null
  );
}

// 从文章页回来时，把那张卡片改成"已读"的样子，不重画整个列表
export function touch(id, patch) {
  const el = listEl && listEl.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  if (el && patch.read) el.classList.add("read");
  if (st.tab === "fav" && patch.fav !== undefined) reload();
  drawTabs();
}

function drawStatus(head, synced) {
  clear(statusEl);
  statusEl.className = "status-line";
  if (!head) {
    put(statusEl, "还没有同步过。点右上角的 ↻ 开始。");
    return;
  }
  const run = (head.status && head.status.run) || {};
  const hours = (Date.now() - new Date(head.generated).getTime()) / 36e5;
  const staleHours = (head.app && head.app.stale_hours) || 15;
  const bits = ["云端更新 " + bjFull(head.generated)];
  if (synced) bits.push("本机同步 " + ago(new Date(synced).toISOString()));
  put(statusEl, h("a", { href: "#/status", class: "status-link", text: bits.join(" · ") }));
  if (run.ok === false) {
    statusEl.classList.add("bad");
    put(statusEl, h("div", { class: "status-note", text: "云端需要处理：" + (run.note || "运行出错") }));
  } else if (hours > staleHours) {
    statusEl.classList.add("warn");
    put(statusEl, h("div", { class: "status-note", text: `云端已经 ${Math.round(hours)} 小时没有更新了，可能是定时任务延迟或中断。已下载的内容不受影响。` }));
  } else if (run.stopped) {
    put(statusEl, h("div", { class: "status-note", text: run.note || "" }));
  }
}

export async function doRefresh(manual) {
  if (st.busy) return;
  st.busy = true;
  refreshBtn.classList.add("spin");
  try {
    const res = await refresh((i, n) => {
      if (n > 1) statusEl.textContent = `正在取第 ${i + 1}/${n} 轮…`;
    });
    applyHead(res.head);
    await drawTabs();
    if (res.items || res.removed) await reload();
    drawStatus(res.head, Date.now());
    if (manual || res.items) {
      toast(res.items ? `新增 ${res.deep} 篇精读，${res.items - res.deep} 条快讯` : "已是最新");
    }
    if (window.__shell && res.head.shell && res.head.shell !== window.__shell && window.__shell.indexOf("__") !== 0) {
      put(statusEl, h("button", { class: "linkish", onclick: () => window.__updateApp && window.__updateApp() }, "应用有新版本，点这里更新"));
    }
    prefetchImages(3).catch(() => {});
  } catch (e) {
    const info = await headInfo();
    drawStatus(info.head, info.synced);
    const offline = !navigator.onLine || e instanceof TypeError;
    if (manual || !offline) toast(offline ? "没连上网络，显示的是本机已保存的内容" : "刷新失败：" + e.message, 4000);
  } finally {
    st.busy = false;
    refreshBtn.classList.remove("spin");
  }
}

export function sections() {
  return st.sections;
}
