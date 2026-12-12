// 探针 helper：在子进程里种一条条目、跑一次 routeEntry，把结果写进 outFile。
//
// 为什么写文件而不是 stdout：node:test 的子进程 stdout 捕获行为不稳定，
// 而本探针要验的是「SDK 有没有被加载」（hook 打在 stderr 上的标记），不是输出通道。
//
// process.argv 与 runner 共享：
//   [node, runner.mjs, hook.mjs, helper.mjs, routeUrl, entriesUrl, backend, outFile]
const routeUrl = process.argv[4];
const entriesUrl = process.argv[5];
const backend = process.argv[6];
const outFile = process.argv[7];

const result = await (async () => {
  try {
    // 目录为空时 router 根本不会调 judge——先种一条根条目，否则
    // 「jev 路径会动态 import SDK」永远验不到。
    const { addEntry } = await import(entriesUrl);
    // 标题带上 backend + 时间戳：同一 NX_SK_HOME 里跑两遍（heuristic / jev），
    // 同名会撞 CONFLICT。
    await addEntry({ title: `探针条目-${backend}-${Date.now()}`, desc: '部署相关' });
    const { routeEntry } = await import(routeUrl);
    const r = await routeEntry({ q: '部署', backend, 'max-calls': 1 });
    return { backend: r.backend, fallback: r.fallback ? r.fallback.reason : null, hits: r.hits.length };
  } catch (e) {
    return { error: e?.message || String(e) };
  }
})();

const { writeFileSync } = await import('node:fs');
writeFileSync(outFile, JSON.stringify(result));
