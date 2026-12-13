import * as service from './service.ts';

// 任务 #96：按需求定位条目（目录树自递归 + Jev 决策模型）。
//
// 只读能力：不写 store、不改条目。`--dry-run` 打印真实出站 payload、不发请求。
// 路由注意：`GET /api/entries/route` 与 `GET /api/entries/:ref` 同段数同前缀，
// 能正确命中只依赖 runtime/spec.ts 的 compareRoutes「字面量段优先」——别改成声明顺序。
export default {
  id: 'route',
  title: '定位',
  order: 620,
  actions: [
    {
      id: 'entry.route',
      cli: ['entry', 'route'],
      http: ['GET', '/api/entries/route'],
      summary: '按一句需求在目录树里逐层定位条目（desc 为主要判别依据）；默认关，routeBackend=jev 用 Jev 决策模型，失败或 heuristic 时本机关键词打分',
      // 需求可以写成位置参数（`entry route "找部署配置"`）或 --q；两者等价（flag 覆盖位置参数）。
      // 不把 flag 声明成 required：那样「只给位置参数」会被参数层先判缺 --q。
      args: [{ name: 'q', required: false }],
      flags: {
        q: { type: 'string', hint: '要找什么（一句自然语言）；也可直接写成位置参数' },
        from: { type: 'string', hint: '从哪个条目开始下钻（缺省 = 根）' },
        backend: { type: 'string', enum: ['off', 'heuristic', 'jev'], hint: '覆盖设置里的 routeBackend' },
        'max-depth': { type: 'number', default: 8, hint: '最多下钻几层（1–32）' },
        beam: { type: 'number', default: 3, hint: '每层保留几条分支（1–8，也是单次请求的 question 数上限）' },
        'min-prob': { type: 'number', default: 0.6, hint: 'jev 后端：概率达到多少就认定「这一支很可能」并标出来（文件夹仍会继续下钻；0–1）' },
        margin: { type: 'number', default: 0.25, hint: 'heuristic 后端：top1 − top2 达到多少才判定命中（0–1）' },
        'max-calls': { type: 'number', default: 8, hint: '单次定位的请求数上限（1–32）' },
        'desc-max': { type: 'number', default: 120, hint: '写进候选说明的 desc 截断长度（20–2000 字符）' },
        'dry-run': { type: 'boolean', hint: '只打印出站 payload，不发请求' },
      },
      run: (ctx: Parameters<typeof service.routeEntry>[0]) => service.routeEntry(ctx),
      render: (d: Parameters<typeof service.renderRoute>[0]) => service.renderRoute(d),
    },
    // ── Jev API key：密文进本机库**设置表**这一行（settings.routeApiKey）──────
    // 值可以写成位置参数（`route key set sk-...`）或 --value；写 `-` 从 stdin 读
    // （多行 / 含特殊字符时可靠——命令行通道在 Windows 上会被 shim 截断，见 A04）。
    {
      id: 'route.key.set',
      cli: ['route', 'key', 'set'],
      http: ['PUT', '/api/route/key'],
      summary: '保存 Jev 的 API key（AES-256-GCM 密文存本机库设置表 settings.routeApiKey；环境变量 JEVMODEL_API_KEY 优先于它）',
      args: [{ name: 'value', required: false }],
      flags: {
        value: { type: 'string', hint: 'key 的另一种给法（值以 - 开头时用 --value=<值>）；写 - 从 stdin 读' },
        'dry-run': { type: 'boolean', hint: '只校验参数，不落盘' },
      },
      run: (ctx: Parameters<typeof service.routeKeySet>[0]) => service.routeKeySet(ctx),
      render: (d: Parameters<typeof service.renderRouteKeySet>[0]) => service.renderRouteKeySet(d),
    },
    {
      id: 'route.key.clear',
      cli: ['route', 'key', 'clear'],
      http: ['DELETE', '/api/route/key'],
      summary: '删除设置表里保存的 Jev API key（不影响环境变量）',
      flags: { 'dry-run': { type: 'boolean' } },
      run: (ctx: Parameters<typeof service.routeKeyClear>[0]) => service.routeKeyClear(ctx),
      render: (d: Parameters<typeof service.renderRouteKeyClear>[0]) => service.renderRouteKeyClear(d),
    },
    {
      id: 'route.key.status',
      cli: ['route', 'key', 'status'],
      http: ['GET', '/api/route/key'],
      summary: '查看 Jev API key 配没配、存在哪、实际生效的是设置表里的还是环境变量（不显示明文）',
      flags: {},
      run: () => service.routeKeyStatus(),
      render: (d: Parameters<typeof service.renderRouteKeyStatus>[0]) => service.renderRouteKeyStatus(d),
    },
    {
      // 明文只有一个出口：CLI。HTTP 侧（面板 / 代理）只给打码值——明文不通过网络回传。
      id: 'route.key.get',
      cli: ['route', 'key', 'get'],
      http: ['GET', '/api/route/key/value'],
      summary: '回显 Jev 的 API key（默认原文；投屏/截图时加 --mask 打码；面板侧只给打码值）',
      flags: {
        mask: { type: 'boolean', hint: '打码显示（默认给明文）' },
      },
      run: (ctx: Parameters<typeof service.routeKeyGet>[0], meta: { transport: 'cli' | 'http' }) => service.routeKeyGet({ ...ctx, transport: meta?.transport }),
      render: (d: Parameters<typeof service.renderRouteKeyGet>[0]) => service.renderRouteKeyGet(d),
    },
  ],
};
