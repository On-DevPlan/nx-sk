// 探针 runner：注册 hook → 跑 helper 的 run()。
// 单独成文件（而不是在测试里 writeFile 拼字符串）是为了避开 Windows 上
// 多层转义把 `\n` 写坏成真实换行的坑——那个坑让子进程在解析期就 SyntaxError。
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register(pathToFileURL(process.argv[2]).href);
const mod = await import(pathToFileURL(process.argv[3]).href);
await mod.run();
