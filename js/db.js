// 手机本地数据库（IndexedDB）的薄封装。
//   kv      零散设置：数据密钥、目录、字号等
//   meta    文章的列表信息（标题、摘要、来源、是否已读、是否收藏）
//   body    文章全文（精读卡、正文、译文）
//   imgs    解密后的图片
//   favs    收藏
//   qa      "问 AI"的记录和粘贴回来的回答
//   rounds  已经取过哪些轮次

const NAME = "reader";
const VER = 1;
let opening;

export function open() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore("kv");
        const meta = db.createObjectStore("meta", { keyPath: "id" });
        meta.createIndex("tab_ord", ["tab", "ord"]);
        meta.createIndex("added", "added");
        db.createObjectStore("body", { keyPath: "id" });
        db.createObjectStore("imgs");
        const favs = db.createObjectStore("favs", { keyPath: "id" });
        favs.createIndex("at", "at");
        const qa = db.createObjectStore("qa", { keyPath: "qid", autoIncrement: true });
        qa.createIndex("id", "id");
        db.createObjectStore("rounds", { keyPath: "id" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error("数据库被别的窗口占用"));
    });
  }
  return opening;
}

export function wait(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// 在一个事务里做一组操作。fn(取表的函数) 里只发请求、不要等别的异步操作。
export async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let out;
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("数据库操作被中止"));
    try {
      out = fn((name) => t.objectStore(name));
    } catch (e) {
      t.abort();
      reject(e);
    }
  });
}

export async function get(store, key) {
  const db = await open();
  return wait(db.transaction(store).objectStore(store).get(key));
}

export async function put(store, value, key) {
  return tx([store], "readwrite", (s) => {
    key === undefined ? s(store).put(value) : s(store).put(value, key);
  });
}

export async function del(store, key) {
  return tx([store], "readwrite", (s) => {
    s(store).delete(key);
  });
}

export async function all(store, index, query) {
  const db = await open();
  const os = db.transaction(store).objectStore(store);
  return wait((index ? os.index(index) : os).getAll(query));
}

export async function keys(store) {
  const db = await open();
  return wait(db.transaction(store).objectStore(store).getAllKeys());
}

export async function count(store) {
  const db = await open();
  return wait(db.transaction(store).objectStore(store).count());
}

// 按索引倒序翻页：返回最多 limit 条，以及下一页从哪里接着读。
export async function page(store, index, range, limit, filter) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const rows = [];
    const src = db.transaction(store).objectStore(store).index(index);
    const r = src.openCursor(range, "prev");
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return resolve({ rows, next: null });
      if (!filter || filter(c.value)) rows.push(c.value);
      if (rows.length >= limit) return resolve({ rows, next: c.key });
      c.continue();
    };
  });
}

export async function wipe() {
  const db = await open();
  const names = Array.from(db.objectStoreNames);
  return tx(names, "readwrite", (s) => names.forEach((n) => s(n).clear()));
}
