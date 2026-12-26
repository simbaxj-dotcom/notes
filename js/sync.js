// 同步：从站点取目录和新增的轮次，解密后存进手机。只在应用开着、用户点刷新（或刚打开）时做，不在后台做。
import * as db from "./db.js";
import { unsealJSON } from "./box.js";
import { FORMAT, body, cfg, dropRounds, fetchBin, imageBlob, imagesOf, key, pruneLocal, upsert } from "./store.js";

const FIRST_DAYS = 14;        // 第一次同步只取最近多少天；更早的在设置里手动加载
const WITHDRAW_DAYS = 60;         // 比云端的保留期限（90 天）短，留出余量
let running = null;

export function refresh(onProgress, opts = {}) {
  if (!running) running = doRefresh(onProgress, opts).finally(() => (running = null));
  return running;
}

async function doRefresh(onProgress, opts) {
  const k = await key();
  const head = await unsealJSON(k, await fetchBin("d/h.bin", true));
  if (head.v > FORMAT) {
    const e = new Error("云端的数据格式比这个版本的应用新，请先更新应用（设置 → 更新应用）");
    e.needUpdate = true;
    throw e;
  }
  const have = new Set(await db.keys("rounds"));
  let floor = await db.get("kv", "floor");
  if (floor === undefined) floor = new Date(Date.now() - FIRST_DAYS * 864e5).toISOString();
  if (opts.all) floor = "";
  await db.put("kv", floor, "floor");
  const todo = head.rounds.filter((r) => !have.has(r.id) && r.at >= floor).sort((a, b) => (a.at < b.at ? -1 : 1));
  let items = 0, deep = 0;
  for (let i = 0; i < todo.length; i++) {
    const r = todo[i];
    if (onProgress) onProgress(i, todo.length);
    let data;
    try {
      data = await unsealJSON(k, await fetchBin("d/" + r.f));
    } catch (e) {
      if (e.status === 404) {            // 云端已经按保留期限删掉了
        await db.put("rounds", { id: r.id, at: r.at, gone: true });
        continue;
      }
      throw e;
    }
    await upsert(data.items || []);
    await db.put("rounds", { id: r.id, at: r.at });
    items += (data.items || []).length;
    deep += (data.items || []).filter((x) => x.kind !== "brief").length;
  }
  // 本机有、云端目录里却没有了的近期轮次 = 被撤回了（云端正常只删 90 天以前的），本机跟着清掉
  const listed = new Set(head.rounds.map((r) => r.id));
  const recent = new Date(Date.now() - WITHDRAW_DAYS * 864e5).toISOString();
  const withdrawn = (await db.all("rounds")).filter((r) => !r.gone && !listed.has(r.id) && r.at >= recent);
  const removed = withdrawn.length ? await dropRounds(withdrawn) : 0;
  await db.put("kv", head, "head");
  await db.put("kv", Date.now(), "synced");
  const older = head.rounds.filter((r) => r.at < floor && !have.has(r.id)).length;
  pruneLocal(120, (head.app && head.app.images_days) || 60).catch(() => {});
  return { items, deep, rounds: todo.length, head, older, removed };
}

// 把最近几天精读文章的图片存到本机，断网也能看。一张一张慢慢取。
let fetching = false;
export async function prefetchImages(days = 3, onProgress) {
  if (fetching || !cfg.autoImages) return 0;
  fetching = true;
  let n = 0;
  try {
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const metas = (await db.all("meta", "added", IDBKeyRange.lowerBound(since))).filter((m) => m.kind !== "brief");
    const have = new Set(await db.keys("imgs"));
    const jobs = [];
    for (const m of metas) {
      const b = await body(m.id);
      if (!b) continue;
      for (const name of imagesOf(b)) if (!have.has(name)) jobs.push([name, m.id]), have.add(name);
    }
    for (let i = 0; i < jobs.length; i++) {
      if (!navigator.onLine) break;
      try {
        await imageBlob(jobs[i][0], jobs[i][1]);
        n++;
      } catch (e) {
        /* 单张失败不要紧，看文章时还会再取 */
      }
      if (onProgress) onProgress(i + 1, jobs.length);
    }
  } finally {
    fetching = false;
  }
  return n;
}

export async function headInfo() {
  return { head: await db.get("kv", "head"), synced: await db.get("kv", "synced") };
}
