// 解密。文件格式与云端 reader/crypto.py 一致：
//   4 字节标记 "RD01" | 1 字节标志（第 0 位=先 gzip 压过）| 12 字节随机数 | AES-256-GCM 密文（末尾带 16 字节校验码）
// 前 5 字节同时是"附加校验数据"。

const MAGIC = [0x52, 0x44, 0x30, 0x31];

export function parseKey(text) {
  const t = String(text || "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(t)) throw new Error("密钥格式不对：应该是 43 个字符");
  const bin = atob(t.replace(/-/g, "+").replace(/_/g, "/") + "=");
  const raw = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i);
  if (raw.length !== 32) throw new Error("密钥长度不对");
  return raw;
}

export async function importKey(text) {
  return crypto.subtle.importKey("raw", parseKey(text), "AES-GCM", false, ["decrypt"]);
}

export async function unseal(key, buf) {
  const u = new Uint8Array(buf);
  if (u.length < 33 || MAGIC.some((b, i) => u[i] !== b)) throw new Error("文件格式不对");
  const head = u.slice(0, 5);
  let plain;
  try {
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: u.slice(5, 17), additionalData: head, tagLength: 128 },
      key,
      u.slice(17)
    );
  } catch (e) {
    throw new Error("解不开：密钥不对，或者文件损坏");
  }
  if (head[4] & 1) {
    const stream = new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"));
    plain = await new Response(stream).arrayBuffer();
  }
  return plain;
}

export async function unsealJSON(key, buf) {
  return JSON.parse(new TextDecoder("utf-8").decode(await unseal(key, buf)));
}
