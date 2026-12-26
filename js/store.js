// 数据层：密钥、设置、文章、收藏、已读、问答、图片。界面只和这里打交道。
import * as db from "./db.js";
import { importKey, parseKey, unseal, unsealJSON } from "./box.js";

export const FORMAT = 1;                 // 这个版本的阅读器看得懂的数据格式
export const cfg = {
  fs: 1,               // 字号档位 0-3
  font: "sans",        // sans 黑体 / serif 宋体
  theme: "auto",       // auto 跟随系统 / light / dark
  mode: "zh",          // 外文文章默认显示：zh 中文 / both 对照 / orig 原文
  autoRefresh: true,   // 打开时自动检查更新（只在打开着的时候做，不在后台做）
  autoImages: true,    // 刷新后顺手把新文章的图片存到本机，断网也能看
  moreApps: false,     // "问 AI"里是否显示"系统分享"（可以发给手机上任何应用）
  openGemini: "app",   // app 调起应用 / web 打开网页
  openChatGPT: "app",
};

export async function loadCfg() {
  Object.assign(cfg, (await db.get("kv", "cfg")) || {});
  return cfg;
}

export async function saveCfg(patch) {
  Object.assign(cfg, patch);
  await db.put("kv", { ...cfg }, "cfg");
}

// ── 数据密钥 ──
let cryptoKey = null;

export async function hasKey() {
  return !!(await db.get("kv", "key"));
}

export async function key() {
  if (!cryptoKey) {
    const t = await db.get("kv", "key");
    if (!t) throw new Error("还没有导入数据密钥");
    cryptoKey = await importKey(t);
  }
  return cryptoKey;
}

export async function keyText() {
  return db.get("kv", "key");
}

// 导入密钥：先拿云端的目录试解一次，解得开才保存。
export async function adoptKey(text) {
  const clean = String(text || "").replace(/\s+/g, "");
  parseKey(clean);
  const k = await importKey(clean);
  const buf = await fetchBin("d/h.bin", true);
  await unsealJSON(k, buf);
  cryptoKey = k;
  await db.put("kv", clean, "key");
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

export async function fetchBin(path, fresh) {
  const r = await fetch(fresh ? `${path}?t=${Date.now()}` : path, {
    cache: fresh ? "no-store" : "default",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!r.ok) {
    const e = new Error("取文件失败（" + r.status + "）");
    e.status = r.status;
    throw e;
  }
  return r.arrayBuffer();
}

// ── 文章 ──
function ordOf(it) {
  const s = String(1000 + Math.round((Number(it.score) || 0) * 10)).padStart(5, "0");
  return `${it.added}:${s}:${it.id}`;
}

function metaOf(it, old) {
  const sameKind = old && old.kind === it.kind;
  return {
    id: it.id, rev: it.rev, kind: it.kind, sec: it.sec,
    tab: it.kind === "brief" ? "brief" : it.sec,
    ord: ordOf(it),
    title: it.title, title_orig: it.title_orig || "", gist: it.gist || "", why: it.why || "",
    src: it.src, published: it.published, added: it.added, flags: it.flags || [],
    thumb: it.thumb || "", read_min: it.read_min || 0, score: it.score || 0, lang: it.lang || "",
    also: (it.also || []).length,
    read: sameKind ? !!old.read : false,     // 快讯升级成精读后，重新算未读
    fav: old ? !!old.fav : false,
  };
}

export async function upsert(items) {
  if (!items.length) return 0;
  const olds = await Promise.all(items.map((it) => db.get("meta", it.id)));
  let n = 0;
  await db.tx(["meta", "body"], "readwrite", (s) => {
    items.forEach((it, i) => {
      const old = olds[i];
      if (old && old.rev > it.rev) return;
      s("meta").put(metaOf(it, old));
      s("body").put(it);
      n++;
    });
  });
  return n;
}

export async function list(tab, before, limit = 30, filter) {
  const lo = [tab, ""];
  const hi = [tab, before || "\uffff"];
  const range = IDBKeyRange.bound(lo, hi, false, !!before);
  const res = await db.page("meta", "tab_ord", range, limit, filter);
  return { rows: res.rows, next: res.next ? res.next[1] : null };
}

export const meta = (id) => db.get("meta", id);
export const body = (id) => db.get("body", id);

export async function markRead(id, read = true) {
  const m = await db.get("meta", id);
  if (m && m.read !== read) {
    m.read = read;
    await db.put("meta", m);
  }
  return m;
}

export async function unreadCounts() {
  const out = {};
  const rows = await db.all("meta");
  for (const m of rows) if (!m.read) out[m.tab] = (out[m.tab] || 0) + 1;
  return out;
}

// ── 收藏 ──
export async function setFav(id, on) {
  const m = await db.get("meta", id);
  if (!m) return false;
  m.fav = !!on;
  await db.tx(["meta", "favs"], "readwrite", (s) => {
    s("meta").put(m);
    on ? s("favs").put({ id, at: new Date().toISOString() }) : s("favs").delete(id);
  });
  return m.fav;
}

export async function favs() {
  const rows = (await db.all("favs")).sort((a, b) => (a.at < b.at ? 1 : -1));
  const metas = await Promise.all(rows.map((r) => db.get("meta", r.id)));
  return metas.filter(Boolean).map((m, i) => ({ ...m, fav_at: rows[i].at }));
}

// ── 问 AI 的记录 ──
export async function addQA(rec) {
  let qid;
  await db.tx(["qa"], "readwrite", (s) => {
    const r = s("qa").add({ ...rec, at: new Date().toISOString(), answers: {} });
    r.onsuccess = () => (qid = r.result);
  });
  return qid;
}

export async function saveAnswer(qid, who, text) {
  const rec = await db.get("qa", qid);
  if (!rec) return null;
  if (text) rec.answers[who] = { text, at: new Date().toISOString() };
  else delete rec.answers[who];
  await db.put("qa", rec);
  return rec;
}

export const delQA = (qid) => db.del("qa", qid);
export const listQA = (id) => db.all("qa", "id", IDBKeyRange.only(id));

// ── 图片：先看本机有没有，没有再从站点取密文、解密、存本机 ──
const urls = new Map();

export async function imageBlob(name, owner) {
  const hit = await db.get("imgs", name);
  if (hit) return hit.b;
  const plain = await unseal(await key(), await fetchBin("d/i/" + name));
  const b = new Blob([plain], { type: "image/webp" });
  await db.put("imgs", { b, at: new Date().toISOString(), own: owner || "" }, name);
  return b;
}

export async function imageURL(name, owner) {
  if (urls.has(name)) return urls.get(name);
  const u = URL.createObjectURL(await imageBlob(name, owner));
  urls.set(name, u);
  return u;
}

export function imagesOf(item) {
  const out = [];
  for (const b of item.blocks || []) if (b.t === "img" && b.f) out.push(b.f);
  for (const e of item.embeds || []) if (e.cover) out.push(e.cover.f);
  if (item.video && item.video.cover) out.push(item.video.cover.f);
  return out;
}

// ── 本机清理：没收藏的旧文章和旧图片 ──
export async function pruneLocal(itemDays = 120, imgDays = 60) {
  const itemCut = new Date(Date.now() - itemDays * 864e5).toISOString();
  const imgCut = new Date(Date.now() - imgDays * 864e5).toISOString();
  const metas = await db.all("meta");
  const favSet = new Set(metas.filter((m) => m.fav).map((m) => m.id));
  const oldIds = metas.filter((m) => !m.fav && m.added < itemCut).map((m) => m.id);
  const imgs = await db.keys("imgs");
  const dropImgs = [];
  for (const name of imgs) {
    const rec = await db.get("imgs", name);
    if (rec && rec.at < imgCut && !favSet.has(rec.own)) dropImgs.push(name);
  }
  await db.tx(["meta", "body", "imgs"], "readwrite", (s) => {
    oldIds.forEach((id) => {
      s("meta").delete(id);
      s("body").delete(id);
    });
    dropImgs.forEach((n) => s("imgs").delete(n));
  });
  return { items: oldIds.length, imgs: dropImgs.length };
}

// 云端撤回了某几轮（比如上线前的演示数据、发错的一轮）：本机也把那几轮带来的文章清掉。收藏的不动。
export async function dropRounds(rounds) {
  const revs = new Set(rounds.map((r) => Math.floor(Date.parse(r.at) / 1000)));
  const metas = await db.all("meta");
  const ids = metas.filter((m) => !m.fav && revs.has(m.rev)).map((m) => m.id);
  await db.tx(["meta", "body", "rounds"], "readwrite", (s) => {
    ids.forEach((id) => {
      s("meta").delete(id);
      s("body").delete(id);
    });
    rounds.forEach((r) => s("rounds").delete(r.id));
  });
  return ids.length;
}

// ── 导出收藏（连同精读卡、正文、问答；不含图片） ──
export async function exportFavs() {
  const list_ = await favs();
  const out = [];
  for (const m of list_) {
    const b = await db.get("body", m.id);
    if (!b) continue;
    const { thumb, ...rest } = b;
    out.push({ ...rest, fav_at: m.fav_at, qa: await listQA(m.id) });
  }
  return { format: "reader-favs-1", exported: new Date().toISOString(), items: out };
}

export async function importFavs(data) {
  if (!data || data.format !== "reader-favs-1" || !Array.isArray(data.items)) throw new Error("不是本应用导出的收藏文件");
  let n = 0;
  for (const it of data.items) {
    const { qa, fav_at, ...item } = it;
    if (!item.id || !item.kind) continue;
    await upsert([item]);
    await setFav(item.id, true);
    const have = await listQA(item.id);
    for (const q of qa || []) {
      if (have.some((x) => x.at === q.at && x.q === q.q)) continue;
      const { qid, ...rec } = q;
      await db.tx(["qa"], "readwrite", (s) => s("qa").add(rec));
    }
    n++;
  }
  return n;
}

export async function usage() {
  const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : {};
  return {
    used: est.usage || 0, quota: est.quota || 0,
    items: await db.count("meta"), imgs: await db.count("imgs"), favs: await db.count("favs"),
    persisted: navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false,
  };
}

export async function forgetAll() {
  cryptoKey = null;
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls.clear();
  await db.wipe();
}
