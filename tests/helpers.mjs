// 测试公共设施：**每个测试文件都必须先把 NX_SK_HOME 指到临时目录**。
// 没有这一步，测试会写脏用户的真实数据（~/nx-sk/nxsk.db）——
// 而且问题不会当场暴露，是在用户发现自己的配置被改乱时才暴露。
//
// 0.36 起主存储是 SQLite：同时把 NX_SK_STORE_DB 指到临时目录里的 nxsk.db；
// NX_SK_STORE 保留给「首启导入旧 store.json」那条路径（测试里写 json 到那里）。
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * 让内核分配一个空闲端口：web 测试并行跑，写死随机区间会和别的实例/残留服务撞车，
 * 撞上旧进程时 API 会打到别人的库上（表现为「接口不存在」或 draft 参数不认）。
 */
export async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      srv.close(() => (port ? resolve(port) : reject(new Error('没能分配到空闲端口'))));
    });
  });
}

export async function useTempHome(prefix = 'nx-sk-test-') {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  process.env.NX_SK_HOME = dir;
  process.env.NX_SK_STORE = join(dir, 'store.json');
  process.env.NX_SK_STORE_DB = join(dir, 'nxsk.db');
  delete process.env.NX_SK_PASSPHRASE;
  return dir;
}

export function projectRoot() {
  return new URL('..', import.meta.url);
}

