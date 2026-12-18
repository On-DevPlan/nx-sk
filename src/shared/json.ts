// 值的「同一份」判据 —— **唯一实现**（零依赖，前后端共用）。
//
// 为什么不能直接 JSON.stringify：它认键序。
// 服务端写入时每个字段类型都会过一遍自己的归一（coerce），归一会**重排对象的键**
// 并丢掉没填的键；面板手里那份是它自己写的形状。
// 于是「语义一样、键序不同」的两份 JSON 会被逐字比较判成「有改动」——
// 脏值永远清不掉，自动保存就成了一条 endless 的 PATCH 链（任务 #110：
// 右下角「已保存 N 处改动」源源不断冒出来）。
//
// 稳定序列化：对象的键按字典序排，数组保序，undefined 的键丢掉（同 JSON.stringify）。

/** 值 → 稳定字符串（对象键按字典序；数组保序；undefined 的键丢掉）。 */
export function stableStringify(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string' || t === 'boolean') return JSON.stringify(value);
  if (t === 'number') return Number.isFinite(value as number) ? JSON.stringify(value) : 'null';
  if (t === 'undefined' || t === 'function' || t === 'symbol') return 'undefined';
  if (Array.isArray(value)) {
    return `[${value.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined && typeof obj[k] !== 'function' && typeof obj[k] !== 'symbol')
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/**
 * 两个值是不是「同一份」（键序无关）。
 * null 与 undefined 视作同一份（都没填）。
 */
export function sameValue(a: unknown, b: unknown): boolean {
  const one = a === null || a === undefined ? '' : a;
  const two = b === null || b === undefined ? '' : b;
  return stableStringify(one) === stableStringify(two);
}
