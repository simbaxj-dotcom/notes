// 画界面用的小工具。所有文字都用 textContent 放进页面，外来内容不会被当成网页代码执行。

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "data") Object.assign(el.dataset, v);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "href" || k === "src" || k === "type" || k === "id" || k === "role" || k === "title" ||
               k === "placeholder" || k === "rows" || k === "target" || k === "rel" || k === "alt" ||
               k === "accept" || k === "value" || k === "name" || k === "for" || k === "inputmode" ||
               k === "autocomplete" || k === "spellcheck" || k.startsWith("aria-"))
        el.setAttribute(k, v === true ? "" : String(v));
      else el[k] = v;
    }
  }
  add(el, kids);
  return el;
}

export function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

// 打开外部链接：新窗口、不带来源信息。
export function ext(href, text, cls) {
  return h("a", { href, target: "_blank", rel: "noopener noreferrer", class: cls || "ext" }, text);
}

let toastTimer;
export function toast(msg, ms = 2600) {
  let el = document.getElementById("toast");
  if (!el) {
    el = h("div", { id: "toast", role: "status", "aria-live": "polite" });
    document.body.append(el);
  }
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), ms);
}

// 从底部升起的面板。返回关闭它的函数。
export function sheet(title, body, opts = {}) {
  const close = () => {
    wrap.classList.remove("on");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => wrap.remove(), 220);
    if (opts.onClose) opts.onClose();
  };
  const onKey = (e) => e.key === "Escape" && close();
  const panel = h(
    "div",
    { class: "sheet-panel" + (opts.tall ? " tall" : ""), role: "dialog", "aria-modal": "true" },
    h("div", { class: "sheet-head" }, h("div", { class: "sheet-title", text: title }),
      h("button", { class: "icon-btn", "aria-label": "关闭", onclick: close }, "✕")),
    h("div", { class: "sheet-body" }, body)
  );
  const wrap = h("div", { class: "sheet", onclick: (e) => e.target === wrap && close() }, panel);
  document.body.append(wrap);
  document.addEventListener("keydown", onKey);
  requestAnimationFrame(() => wrap.classList.add("on"));
  return close;
}

export function confirmBox(title, text, okText = "确定") {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      close();
      resolve(v);
    };
    const close = sheet(
      title,
      h("div", null, h("p", { class: "muted", text }),
        h("div", { class: "row end" },
          h("button", { class: "btn", onclick: () => finish(false) }, "取消"),
          h("button", { class: "btn primary", onclick: () => finish(true) }, okText))),
      { onClose: () => !done && ((done = true), resolve(false)) }
    );
  });
}

// ── 时间：一律按北京时间显示，不管手机设的是哪个时区 ──
const BJ = "Asia/Shanghai";
const fDate = new Intl.DateTimeFormat("zh-CN", { timeZone: BJ, year: "numeric", month: "2-digit", day: "2-digit" });
const fTime = new Intl.DateTimeFormat("zh-CN", { timeZone: BJ, hour: "2-digit", minute: "2-digit", hour12: false });
const fWeek = new Intl.DateTimeFormat("zh-CN", { timeZone: BJ, weekday: "short" });

function parts(d) {
  const o = {};
  for (const p of fDate.formatToParts(d)) o[p.type] = p.value;
  return o;
}

export function bjDay(iso) {
  if (!iso) return "";
  const p = parts(new Date(iso));
  return `${p.year}-${p.month}-${p.day}`;
}

export function bjTime(iso) {
  return iso ? fTime.format(new Date(iso)) : "";
}

// 完整写法：12月18日 20:15（跨年时带年份）
export function bjFull(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const p = parts(d);
  const now = parts(new Date());
  return (p.year !== now.year ? p.year + "年" : "") + `${+p.month}月${+p.day}日 ${fTime.format(d)}`;
}

// 列表分组用：今天 / 昨天 / 12月16日 周三
export function dayLabel(iso) {
  const day = bjDay(iso);
  const today = bjDay(new Date().toISOString());
  const yest = bjDay(new Date(Date.now() - 864e5).toISOString());
  if (day === today) return "今天";
  if (day === yest) return "昨天";
  const d = new Date(iso);
  const p = parts(d);
  return (p.year !== today.slice(0, 4) ? p.year + "年" : "") + `${+p.month}月${+p.day}日 ${fWeek.format(d)}`;
}

// 相对时间：3 小时前；超过两天就写日期
export function ago(iso) {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return min + " 分钟前";
  if (min < 48 * 60) return Math.round(min / 60) + " 小时前";
  return bjFull(iso);
}

export function bytes(n) {
  if (!n) return "0";
  if (n < 1e6) return Math.max(1, Math.round(n / 1e3)) + " KB";
  return (n / 1e6).toFixed(1) + " MB";
}

export const TIER = { 1: "官方", 2: "权威", 3: "行业", 4: "个人" };
export const TIER_FULL = { 1: "一手官方", 2: "权威媒体或智库", 3: "专业行业媒体", 4: "行业头部个人" };
export const FLAG = {
  unconfirmed: ["待印证", "warn", "重大消息，目前只有这一个来源"],
  surprise: ["意外发现", "violet", "不在常规关注范围内，但可能有启发"],
  queued: ["待精读", "muted", "评审认为值得精读，正在排队"],
  no_fulltext: ["只有摘要", "muted", "原文取不到全文"],
  video: ["视频", "accent", ""],
  partial_translation: ["译文不全", "warn", "部分段落没有译文，显示原文"],
  no_translation: ["暂无译文", "warn", "这篇暂时只有原文"],
  truncated: ["内容过长", "muted", "后面的部分没有收录"],
  undated: ["未写日期", "muted", "来源没有标注发布时间"],
};

// 往元素里追加内容。和浏览器自带的 append 不同：空值会跳过，数组会展开（自带的会把它们变成文字）。
export function put(el, ...kids) {
  return add(el, kids);
}
