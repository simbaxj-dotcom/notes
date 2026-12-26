// 入口：启动、页面切换、应用更新。
import * as S from "./store.js";
import * as home from "./home.js";
import * as article from "./article.js";
import { applyLook, settings, status, welcome } from "./pages.js";
import { toast } from "./dom.js";

const SHELL = "932db3c582";
window.__shell = SHELL;
const built = SHELL.indexOf("__") !== 0;          // 经过发布流程处理的正式版本

const vHome = document.getElementById("v-home");
const vArt = document.getElementById("v-art");
const vPage = document.getElementById("v-page");
let homeY = 0, started = false;

function showOnly(el) {
  for (const v of [vHome, vArt, vPage]) v.hidden = v !== el;
}

async function route() {
  const hash = location.hash || "#/";
  if (!(await S.hasKey())) {
    showOnly(vPage);
    welcome(vPage, boot);
    return;
  }
  if (!started) {
    started = true;
    await home.start();
  }
  const wasHome = !vHome.hidden;
  if (wasHome) homeY = window.scrollY;
  const m = hash.match(/^#\/a\/([0-9a-f]{6,40})$/);
  if (m) {
    showOnly(vArt);
    await article.show(m[1]);
  } else if (hash === "#/set") {
    article.leave();
    showOnly(vPage);
    await settings(vPage);
    window.scrollTo(0, 0);
  } else if (hash === "#/status") {
    article.leave();
    showOnly(vPage);
    await status(vPage);
    window.scrollTo(0, 0);
  } else {
    article.leave();
    showOnly(vHome);
    window.scrollTo(0, homeY);
  }
}

async function boot() {
  await S.loadCfg();
  applyLook();
  // 只在本机开发调试时用：从网址里带密钥进来。正式站点（不是本机地址）上这一段不会生效。
  if (["127.0.0.1", "localhost"].includes(location.hostname)) {
    const dev = new URLSearchParams(location.search).get("devkey");
    if (dev && !(await S.hasKey())) await S.adoptKey(dev);
  }
  await route();
}

window.__updateApp = async () => {
  try {
    if ("serviceWorker" in navigator) {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    }
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
  } catch (e) {
    /* 清不掉也照样重新加载 */
  }
  location.reload();
};

window.addEventListener("hashchange", route);
window.addEventListener("online", () => toast("网络恢复了"));
window.addEventListener("error", (e) => console.error(e.message));

if (built && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

home.mount(vHome);
article.mount(vArt);
boot().catch((e) => {
  document.getElementById("v-page").hidden = false;
  document.getElementById("v-page").textContent = "启动出错：" + e.message;
});
