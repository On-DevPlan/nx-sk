import * as service from './service.ts';
import * as sourceCommands from './source-commands.ts';
import { taskActions } from './task-actions.ts';

export default {
  id: 'entries',
  title: '条目',
  order: 600,
  // 一组同级实体，每条有标识，用户会想改其中一条或删其中一条 → 集合资源
  resource: 'entry',
  actions: [
    {
      id: 'entry.keys',
      cli: ['entry', 'keys'],
      http: ['GET', '/api/entries/keys'],
      summary: '关键 key 台账（跨条目聚合 链接/账号/密码/镜像 类字段；值默认打码，--reveal 看原文）',
      flags: {
        q: { type: 'string', hint: '关键字过滤（条目/字段/值）' },
        reveal: { type: 'boolean', hint: '显示明文（密文字段会解密）' },
      },
      run: (ctx: { q?: string; reveal?: boolean } = {}) => service.keysLedger(ctx),
      render: (d: Parameters<typeof service.renderKeysLedger>[0]) => service.renderKeysLedger(d),
    },
    {
      id: 'entry.list',
      cli: ['entry', 'list'],
      http: ['GET', '/api/entries'],
      summary: '列条目（可按父级 / tag / 关键字过滤）；返回完整度与未填清单',
      flags: {
        parent: { type: 'string', hint: '只看某个父条目的直接子条目（root = 根）' },
        q: { type: 'string', hint: '关键字' },
        tag: { type: 'array', hint: '按 tag 精确过滤，可重复；默认任一命中' },
        'tag-mode': { type: 'string', default: 'any', hint: 'any（默认）或 all' },
        'missing-desc': { type: 'boolean', hint: '只列还没写 desc（一句话说明）的条目' },
      },
      run: (ctx: { parent?: string; q?: string; tag?: string[]; 'tag-mode'?: string; 'missing-desc'?: boolean } = {}) => service.listEntries(ctx),
      render: (d: Parameters<typeof service.renderEntryList>[0]) => service.renderEntryList(d),
    },
    {
      id: 'entry.search',
      cli: ['entry', 'search'],
      http: ['GET', '/api/entries/search'],
      summary: '轻量搜索条目：标题 / tag / 字段标签 / 非敏感字段值，返回定位用 hit（id、tag）',
      flags: {
        q: { type: 'string', hint: '关键字；不给 q 时按 tag/parent 过滤' },
        tag: { type: 'array', hint: '按 tag 精确过滤，可重复；多个 tag 默认任一命中' },
        'tag-mode': { type: 'string', default: 'any', hint: 'any（默认）或 all（多个 tag 全部命中）' },
        parent: { type: 'string', hint: '父条目 id 或标题；root = 根' },
        limit: { type: 'number', default: 50, hint: '最多返回多少条（1–200，默认 50）' },
      },
      run: (ctx: { q?: string; tag?: string[]; 'tag-mode'?: string; parent?: string; limit?: number } = {}) => service.searchEntries(ctx),
      render: (d: Parameters<typeof service.renderEntrySearch>[0]) => service.renderEntrySearch(d),
    },
    {
      id: 'entry.fields',
      cli: ['entry', 'fields'],
      http: ['GET', '/api/entries/fields'],
      summary: '已知字段台账：列条目的实际字段结构（写入不受它限制，没见过的键会自动登记）',
      flags: { entry: { type: 'string', hint: '只看某一条（id 或标题）；缺省列全部条目' } },
      run: (ctx: { entry?: string } = {}) => service.fieldDictionary(ctx),
      render: (d: Parameters<typeof service.renderFields>[0]) => service.renderFields(d),
    },
    {
      id: 'entry.get',
      cli: ['entry', 'get'],
      http: ['GET', '/api/entries/:ref'],
      summary: '读单条（id 或条目名都接受；省略 = 默认条目）；密文字段默认原文，--mask 才打码',
      args: [{ name: 'ref', required: false }],
      flags: {
        mask: { type: 'boolean', hint: '密文字段打码显示（投屏/截图时用）' },
      },
      run: (ctx: { ref?: string; mask?: boolean } = {}) => service.getEntry(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderEntryGet>[0]) => service.renderEntryGet(d),
    },
    {
      id: 'entry.add',
      cli: ['entry', 'add'],
      http: ['POST', '/api/entries'],
      summary: '新增条目。空白条目，或 --from 复制现有条目的结构（不复制值）；同库同名报 CONFLICT。字段值用 --set 字段=值 或 --data @file.json，没见过的键会自动登记',
      flags: {
        from: { type: 'string', hint: '从现有条目复制结构（只复制结构，不复制值）' },
        parent: { type: 'string', hint: '父条目 id（建成它的子条目；缺省 = 根）' },
        title: { type: 'string', hint: '条目名（必填，或由第一个文本字段推断）' },
        desc: { type: 'string', hint: '一句话说明（给 agent / 人认条目用，不是字段）' },
        set: { type: 'kv', hint: '字段=值，可重复；键可用 key 或中文标签' },
        data: { type: 'json', hint: '整份 JSON，或 @文件路径' },
        tags: { type: 'array' },
        'view-mode': { type: 'string', hint: '呈现方式：card（卡片块，默认）或 doc（整页文档）' },
        draft: { type: 'boolean', hint: '草稿：允许空标题、跳过重名检查（面板新建用）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.addEntry>[0] = {}) => service.addEntry(ctx),
      render: (d: Parameters<typeof service.renderEntryChange>[0]) => service.renderEntryChange(d),
    },
    {
      id: 'entry.update',
      cli: ['entry', 'update'],
      http: ['PATCH', '/api/entries/:ref'],
      summary: '改条目（PATCH 语义：只改传入字段；省略 ref = 默认条目）。字典里没有的字段会自动登记，直接写就行',
      args: [{ name: 'ref', required: false }],
      flags: {
        set: { type: 'kv', hint: '字段=值，可重复；键可以用 key 或中文标签，没见过的键会自动登记' },
        data: { type: 'json', hint: '整份 JSON，或 @文件路径' },
        unset: { type: 'array', hint: '要清空的字段 key，逗号分隔' },
        title: { type: 'string' },
        desc: { type: 'string', hint: '一句话说明（空串 = 清空）' },
        tags: { type: 'array' },
        'view-mode': { type: 'string', hint: '呈现方式：card（卡片块）/ doc（整页文档）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: Parameters<typeof service.updateEntry>[1] = {}) => service.updateEntry(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderEntryChange>[0]) => service.renderEntryChange(d),
    },
    {
      id: 'entry.add-field',
      cli: ['entry', 'add-field'],
      http: ['POST', '/api/entries/:ref/fields'],
      summary: '在条目内添加扩展字段（指定名称/类型/容器）；字段 id 由系统生成（哈希），--value 顺手给初值',
      args: [{ name: 'ref', required: false }],
      flags: {
        name: { type: 'string', required: true, hint: '字段名称（这一格是什么意思）' },
        type: { type: 'string', default: 'text', hint: '字段类型（nx-sk entry fields 可看清单）' },
        group: { type: 'string', hint: '放进哪个容器（容器 key；缺省根）' },
        value: { type: 'string', hint: '初值（可留空；凭据样字段落盘即密文）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; name?: unknown; type?: unknown; group?: unknown;
        value?: unknown; 'dry-run'?: boolean;
      } = {}) => service.addEntryField(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderEntryAddField>[0]) => service.renderEntryAddField(d),
    },
    {
      id: 'entry.field-update',
      cli: ['entry', 'field-update'],
      http: ['PATCH', '/api/entries/:ref/fields/:key'],
      summary: '改条目内一个字段的名称，或追加一条评论（原描述退役为评论）；只写本条目的结构行，与值无关',
      args: [{ name: 'ref', required: false }],
      flags: {
        key: { type: 'string', required: true, hint: '字段 id（哈希）或名称' },
        name: { type: 'string', hint: '新的名称' },
        comment: { type: 'string', hint: '追加一条评论（不覆盖历史；与 --name 可同时给）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; key?: unknown; name?: unknown; comment?: unknown; 'dry-run'?: boolean;
      } = {}) => service.updateEntryFieldDef(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderEntryUpdateField>[0]) => service.renderEntryUpdateField(d),
    },
    {
      id: 'entry.block-move',
      cli: ['entry', 'block-move'],
      http: ['POST', '/api/entries/:ref/blocks/move'],
      summary: '把一个块（字段或容器）移到别处：换序 / 移入容器 / 回到根 / 并排（--side）。写结构树，不碰值',
      args: [{ name: 'ref', required: false }],
      flags: {
        key: { type: 'string', required: true, hint: '要移动的块 key（字段或容器）' },
        to: { type: 'string', hint: '目标容器 key；root 或空串 = 正文（根）' },
        before: { type: 'string', hint: '插到这个兄弟之前（缺省接尾）；--side 并排时它是锚点块' },
        side: { type: 'string', hint: 'left / right：落到锚点块的左侧/右侧并排（必要时自动包一层并列容器）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; key?: unknown; to?: unknown; before?: unknown; side?: unknown; 'dry-run'?: boolean;
      } = {}) => service.moveEntryBlock(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderBlockMove>[0]) => service.renderBlockMove(d),
    },
    {
      id: 'entry.block-add',
      cli: ['entry', 'block-add'],
      http: ['POST', '/api/entries/:ref/blocks'],
      summary: '加一个结构块：--kind field（字段，可带 --value 初值）或 --kind container（容器，带 --layout stack/row）',
      args: [{ name: 'ref', required: false }],
      flags: {
        name: { type: 'string', hint: '块名称（字段必填；容器可留空，缺省自动生成）' },
        // 旧写法兼容：字段的 --key 现在只当**名称**用（真正的 key 由系统生成哈希）；
        // 容器的 --key 是结构标识（可沿用，缺省自动生成）。
        key: { type: 'string', hint: '旧写法：字段当名称、容器当结构标识（字段 key 由系统生成）' },
        kind: { type: 'string', default: 'field', hint: 'field（默认）或 container' },
        type: { type: 'string', default: 'text', hint: '字段类型（entry fields 可看清单；容器不填）' },
        title: { type: 'string', hint: '容器标题' },
        layout: { type: 'string', hint: '容器的排布：stack（默认，纵向）/ row（并列成列）' },
        parent: { type: 'string', hint: '放进哪个容器（缺省 = 正文/根）' },
        before: { type: 'string', hint: '插到这个兄弟之前（缺省接尾）' },
        value: { type: 'string', hint: '字段初值（凭据样字段落盘即密文）' },
        options: { type: 'json', hint: 'select 的候选值数组' },
        columns: { type: 'json', hint: 'table 的列定义数组' },
        fields: { type: 'json', hint: 'entrylist 的子列定义数组' },
        maxRows: { type: 'number', hint: 'entrylist 最大行数' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; name?: unknown; kind?: unknown; type?: unknown;
        title?: unknown; layout?: unknown; parent?: unknown; before?: unknown; value?: unknown;
        'dry-run'?: boolean;
      } = {}) => service.addEntryBlock(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderBlockAdd>[0]) => service.renderBlockAdd(d),
    },
    {
      id: 'entry.block-set',
      cli: ['entry', 'block-set'],
      http: ['PATCH', '/api/entries/:ref/blocks/:key'],
      summary: '改一个块的属性：容器改 --title / --collapsed / --layout / --ratios，字段改 --name',
      args: [{ name: 'ref', required: false }],
      flags: {
        key: { type: 'string', required: true, hint: '块 key（字段 id 哈希，或名称）' },
        title: { type: 'string', hint: '容器标题' },
        collapsed: { type: 'boolean', hint: '容器是否折叠（--collapsed=false 展开）' },
        layout: { type: 'string', hint: '容器排布：stack / row' },
        ratios: { type: 'string', hint: '并列各列的比例，逗号分隔（如 0.3,0.7）' },
        name: { type: 'string', hint: '字段名称' },
        type: { type: 'string', hint: '把空字段转成另一种字段类型（text / md / table / …）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; key?: unknown; title?: unknown; collapsed?: unknown; layout?: unknown; ratios?: unknown;
        name?: unknown; type?: unknown; 'dry-run'?: boolean;
      } = {}) => service.setEntryBlock(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderBlockSet>[0]) => service.renderBlockSet(d),
    },
    {
      id: 'entry.block-remove',
      cli: ['entry', 'block-remove'],
      http: ['DELETE', '/api/entries/:ref/blocks/:key'],
      summary: '删一个块：容器 → 子块提升一层；字段 → 归档（值保留，entry block-restore 找回）',
      args: [{ name: 'ref', required: false }],
      flags: {
        key: { type: 'string', required: true, hint: '块 key' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { ref?: string; key?: unknown; 'dry-run'?: boolean } = {}) => service.removeEntryBlock(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderBlockRemove>[0]) => service.renderBlockRemove(d),
    },
    {
      id: 'entry.block-restore',
      cli: ['entry', 'block-restore'],
      http: ['POST', '/api/entries/:ref/blocks/:key/restore'],
      summary: '把一个归档的块放回原处（值原样回来）',
      args: [{ name: 'ref', required: false }],
      flags: {
        key: { type: 'string', required: true, hint: '块 key' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { ref?: string; key?: unknown; 'dry-run'?: boolean } = {}) => service.restoreEntryBlock(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderBlockRestore>[0]) => service.renderBlockRestore(d),
    },
    {
      id: 'entry.history',
      cli: ['entry', 'history'],
      http: ['GET', '/api/entries/:ref/history'],
      summary: '一个条目的全字段变化时间线（按时间倒序，含旧值 → 新值与版本号）',
      args: [{ name: 'ref', required: false }],
      flags: {
        limit: { type: 'number', hint: '最多列多少条（默认 100，上限 500）' },
      },
      run: (ctx: { ref?: string; limit?: unknown } = {}) => service.getEntryHistory(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderEntryHistory>[0]) => service.renderEntryHistory(d),
    },
    {
      id: 'entry.field-history',
      cli: ['entry', 'field-history'],
      http: ['GET', '/api/entries/:ref/fields/:key/history'],
      summary: '单个字段的历史版本（rev 倒序）与当前值；版本号用于 field-restore',
      args: [{ name: 'ref', required: false }],
      flags: {
        key: { type: 'string', required: true, hint: '字段 key（或中文标签）' },
        limit: { type: 'number', hint: '最多列多少版（默认 50，上限 500）' },
      },
      run: (ctx: { ref?: string; key?: unknown; limit?: unknown } = {}) => service.getFieldHistory(ctx.ref, ctx.key, ctx),
      render: (d: Parameters<typeof service.renderFieldHistory>[0]) => service.renderFieldHistory(d),
    },
    {
      id: 'entry.field-restore',
      cli: ['entry', 'field-restore'],
      http: ['POST', '/api/entries/:ref/fields/:key/restore'],
      summary: '把字段恢复到某个历史版本：写回旧值并记一条 restore 历史（恢复也能再撤销）',
      args: ['ref'],
      flags: {
        key: { type: 'string', required: true, hint: '字段 key（或中文标签）' },
        rev: { type: 'number', required: true, hint: '目标版本号（entry field-history 里看）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; key?: unknown; rev?: unknown; 'dry-run'?: boolean;
      } = {}) => service.restoreFieldVersion(ctx.ref, ctx.key, ctx),
      render: (d: Parameters<typeof service.renderFieldRestore>[0]) => service.renderFieldRestore(d),
    },
    {
      id: 'entry.remove-field',
      cli: ['entry', 'remove-field'],
      http: ['DELETE', '/api/entries/:ref/fields/:key'],
      summary: '从单条条目移除字段：结构字段=脱离（值保留，--restore 找回，不影响其他条目）；扩展字段=硬删（值一并删，不可恢复）；内置「原始资料」不给删',
      args: ['ref'],
      flags: {
        key: { type: 'string', required: true, hint: '字段 key（或中文标签）' },
        restore: { type: 'boolean', hint: '把已脱离的结构字段恢复到本条目（值原样回来）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; key?: unknown; restore?: boolean; 'dry-run'?: boolean;
      } = {}) => service.removeEntryField(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderEntryRemoveField>[0]) => service.renderEntryRemoveField(d),
    },
    {
      id: 'entry.table',
      cli: ['entry', 'table'],
      http: ['GET', '/api/tables/:ref'],
      summary: '看一个表格字段的现值：表头、数据、计算列与统计行（合计/平均/计数）。只读，公式现算',
      args: [{ name: 'ref', required: false }],
      flags: {
        field: { type: 'string', hint: '表格字段（key 或中文标签）；条目里只有一个表格时可不填' },
        mask: { type: 'boolean', hint: '密文列打码显示' },
      },
      run: (ctx: { ref?: string; field?: string; mask?: boolean } = {}) => service.getTable(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderTable>[0]) => service.renderTable(d),
    },
    {
      id: 'entry.remove-many',
      cli: ['entry', 'remove-many'],
      http: ['POST', '/api/entries/remove-many'],
      summary: '批量删条目（ids 用逗号分隔）。找不到的跳过并报告；一个都找不到才报 NOT_FOUND',
      args: ['ids'],
      flags: {
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { ids?: unknown; 'dry-run'?: boolean } = {}) => service.removeMany(ctx.ids, ctx),
      render: (d: Parameters<typeof service.renderEntryRemoveMany>[0]) => service.renderEntryRemoveMany(d),
    },
    {
      id: 'entry.remove',
      cli: ['entry', 'remove'],
      http: ['DELETE', '/api/entries/:ref'],
      summary: '删条目。目标不存在报 NOT_FOUND（不静默成功）；不会自动留快照，回滚只能靠自己做的整体备份',
      args: ['ref'],
      flags: {
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { ref?: string; 'dry-run'?: boolean } = {}) => service.removeEntry(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderEntryChange>[0]) => service.renderEntryChange(d),
    },

    // —— source 里的命令条目（任务 #114）——
    // 外部 AI 用这两个命令「领取」条目自带的原始资料里的建条目/建字段命令并回写状态；
    // 面板的「领取并执行」只是同一条链的快捷入口。
    {
      id: 'entry.source',
      cli: ['entry', 'source'],
      http: ['GET', '/api/entries/:ref/source-commands'],
      summary: '列原始资料里的命令条目（id / 状态 / 命令原文 / 上次结果）；默认全部状态，--status pending 只看待领取',
      args: ['ref'],
      flags: {
        status: { type: 'string', hint: 'draft / pending / done / failed / deleted / all（缺省 all）' },
      },
      run: (ctx: { ref?: string; status?: string } = {}) => sourceCommands.listSourceCommands(ctx),
      render: (d: Parameters<typeof sourceCommands.renderSourceCommands>[0]) => sourceCommands.renderSourceCommands(d),
    },
    {
      id: 'entry.source-mark',
      cli: [['entry', 'source-mark'], ['task', 'mark']],
      http: ['POST', '/api/entries/:ref/source-commands/:item/mark'],
      summary: '把某条命令条目的执行状态写回（原文不改；结果单独记）。别名 task mark',
      args: ['ref', 'item'],
      flags: {
        status: { type: 'string', required: true, hint: 'draft / pending / done / failed / deleted' },
        result: { type: 'string', hint: '执行结果（可写错误原因）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { ref?: string; item?: string; status?: string; result?: string; 'dry-run'?: boolean } = {}) => sourceCommands.markSourceCommand(ctx),
      render: (d: Parameters<typeof sourceCommands.renderSourceMark>[0]) => sourceCommands.renderSourceMark(d),
    },

    // —— 命令任务队列（任务 #117）——
    // 输入有 ack、全局可查（--prompt 给提示词）、历史带完成进度。
    ...taskActions,

    // —— 密钥直通命令 ——
    // 作用在普通模板的 `keys` 结构清单字段上（密钥模板自带：名称 + 密文值）。
    // 它们是同一套 service 函数的语法糖，不是第二份业务逻辑。
    {
      id: 'key.list',
      cli: ['key', 'list'],
      http: ['GET', '/api/keys'],
      summary: '列出全部密钥（值默认原文，要打码加 --mask）',
      flags: {
        mask: { type: 'boolean' },
        entry: { type: 'string', hint: '指定承载密钥列表的条目（id 或标题），缺省自动选' },
      },
      run: (ctx: { mask?: boolean; entry?: string } = {}) => service.keyList(ctx),
      render: (d: Parameters<typeof service.renderKeyList>[0]) => service.renderKeyList(d),
    },
    {
      id: 'key.get',
      cli: ['key', 'get'],
      http: ['GET', '/api/keys/:name'],
      summary: '取一个密钥的值（默认原文；投屏/截图时加 --mask 打码）',
      args: ['name'],
      flags: {
        mask: { type: 'boolean' },
        entry: { type: 'string' },
      },
      run: (ctx: { name?: string; mask?: boolean; entry?: string } = {}) => service.keyGet(ctx.name, ctx),
      render: (d: Parameters<typeof service.renderKeyGet>[0]) => service.renderKeyGet(d),
    },
    {
      id: 'key.set',
      cli: ['key', 'set'],
      http: ['PUT', '/api/keys/:name'],
      summary: '写入密钥：不存在则新建，存在则覆盖（返回值里带 created）。值以密文落盘',
      args: ['name', 'value'],
      flags: {
        value: { type: 'string', hint: '值的另一种给法（值以 - 开头时用 --value=<值>）' },
        // 多行值经命令行会被 Windows 启动器 shim 截断成首行且不报错（见 A04（密钥）），
        // 文件与 stdin 是可靠通道。取 value 键；没有则取对象里唯一那个键。
        data: { type: 'string', hint: '@文件.json（含 value 键），或 -（从 stdin 读原文）' },
        entry: { type: 'string' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { name?: string; value?: string; data?: string; entry?: string; 'dry-run'?: boolean } = {}) => service.keySet(ctx.name, ctx.value, ctx),
      render: (d: Parameters<typeof service.renderKeySet>[0]) => service.renderKeySet(d),
    },
    {
      id: 'key.remove',
      cli: ['key', 'remove'],
      http: ['DELETE', '/api/keys/:name'],
      summary: '删一个密钥（只删清单里的一行，不删承载它的条目）',
      args: ['name'],
      flags: {
        entry: { type: 'string' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { name?: string; entry?: string; 'dry-run'?: boolean } = {}) => service.keyRemove(ctx.name, ctx),
      render: (d: Parameters<typeof service.renderKeyRemove>[0]) => service.renderKeyRemove(d),
    },
    {
      id: 'key.consolidate',
      cli: ['key', 'consolidate'],
      http: ['POST', '/api/keys/consolidate'],
      summary: '把旧的「一个密钥一个条目」合并进一个 keys 清单条目（幂等；先备份再跑）',
      flags: {
        entry: { type: 'string', hint: '显式指定承载条目（id 或标题），缺省自动选公共容器' },
        'dry-run': { type: 'boolean', hint: '只算不落盘，显示将要合并的数量' },
      },
      run: (ctx: { entry?: string; 'dry-run'?: boolean } = {}) => service.keyConsolidate(ctx),
      render: (d: Parameters<typeof service.renderKeyConsolidate>[0]) => service.renderKeyConsolidate(d),
    },

    // —— 原始资料袋（source 字段）——
    // 袋是**乱入区**：杂乱资料先原样收下，之后由 agent 或人按条目模板字段字典整理成结构化字段。
    {
      id: 'source.list',
      cli: ['source', 'list'],
      http: ['GET', '/api/sources'],
      summary: '各条目的原始资料袋概况：多少条目有袋、袋里多少条资料',
      flags: {},
      run: () => service.listSource(),
      render: (d: Parameters<typeof service.renderSourceList>[0]) => service.renderSourceList(d),
    },
    {
      id: 'source.get',
      cli: ['source', 'get'],
      http: ['GET', '/api/sources/:ref'],
      summary: '看某条目的资料袋明细（原始资料长什么样、附件在哪）',
      args: [{ name: 'ref', required: false }],
      flags: {},
      run: (ctx: { ref?: string } = {}) => service.getSource(ctx.ref),
      render: (d: Parameters<typeof service.renderSourceGet>[0]) => service.renderSourceGet(d),
    },
    {
      id: 'source.add',
      cli: ['source', 'add'],
      http: ['POST', '/api/sources/:ref'],
      summary: '往资料袋里加一条：--text 文字 | --file 本机文件 | --url 网址（原样存，不改写）',
      args: [{ name: 'ref', required: false }],
      flags: {
        text: { type: 'string', hint: '粘贴进来的文字（原样落袋）' },
        file: { type: 'string', hint: '本机文件路径：先进附件库再入袋（原件保留，不搬走）' },
        url: { type: 'string', hint: '一个网址' },
        name: { type: 'string', hint: '这条资料的名字（缺省按内容推断）' },
        note: { type: 'string', hint: '备注（如「整理到哪个字段」）' },
        mapped: { type: 'array', hint: '这条资料已被同步到哪些字段 key（逗号分隔）' },
        at: { type: 'string', hint: '资料自身的时间（如邮件时间，ISO 或 2026-10-19）；缺省用入袋时间' },
        supersedes: { type: 'string', hint: '这条取代了哪条（资料 id）——旧的那条留痕并标为已取代' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; text?: string; file?: string; url?: string;
        name?: string; note?: string; mapped?: unknown; at?: string; supersedes?: string;
        'dry-run'?: boolean;
      } = {}) => service.addSourceItem(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderSourceChange>[0]) => service.renderSourceChange(d),
    },
    {
      id: 'source.update',
      cli: ['source', 'update'],
      http: ['PATCH', '/api/sources/:ref'],
      summary: '改袋里某一条的元信息（--name / --note / --mapped 整理去向）。正文不改写——改内容 = 删掉重加',
      args: [{ name: 'ref', required: false }],
      flags: {
        id: { type: 'string', required: true, hint: '要改的那条资料的 id' },
        name: { type: 'string', hint: '新名字' },
        note: { type: 'string', hint: '备注' },
        mapped: { type: 'array', hint: '这条资料已被同步到哪些字段 key（逗号分隔）' },
        at: { type: 'string', hint: '资料自身的时间（改这个会改变「以新的为准」的判定）' },
        superseded: { type: 'boolean', hint: '标记为已被取代（留痕，不删）' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: {
        ref?: string; id?: string; name?: string; note?: string;
        mapped?: unknown; at?: string; superseded?: boolean; 'dry-run'?: boolean;
      } = {}) => service.updateSourceItem(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderSourceChange>[0]) => service.renderSourceChange(d),
    },
    {
      id: 'source.remove',
      cli: ['source', 'remove'],
      http: ['DELETE', '/api/sources/:ref'],
      summary: '从资料袋里删掉一条（--id）。要删的 id 用 source get 看',
      args: ['ref'],
      flags: {
        id: { type: 'string', required: true, hint: '要删的那条资料的 id' },
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { ref?: string; id?: string; 'dry-run'?: boolean } = {}) => service.removeSourceItem(ctx.ref, ctx),
      render: (d: Parameters<typeof service.renderSourceChange>[0]) => service.renderSourceChange(d),
    },
    {
      id: 'source.ensure',
      cli: ['source', 'ensure'],
      http: ['POST', '/api/sources/ensure'],
      summary: '给所有缺「原始资料」字段的条目补上——每个条目都该有乱入的地方',
      flags: {
        'dry-run': { type: 'boolean' },
      },
      run: (ctx: { 'dry-run'?: boolean } = {}) => service.ensureSourceFields(ctx),
      render: (d: Parameters<typeof service.renderSourceChange>[0]) => service.renderSourceChange(d),
    },
  ],
};


