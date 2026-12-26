# 长数据区（field_data_long）与 `long-data:<id>` 定位

> v17（任务 #180，任务 #181 调整为卡片粒度）新增的系统内置键值对区域：大字段（目前是 html-hub 的
> 各风格 slots / 编辑历史）不再塞进字段值 JSON，而是拆成一条条 long-data 记录。html-hub 里
> **一张入口卡片（= 一个演示）对应一条 long-data**：装这张卡片下全部风格的内容，字段里只留
> `data: "long-data:<id>"` 链接。

## 定位与模型

- 像附件库（`files`）一样的**内置实体**，但数据住在 SQLite 的 `field_data_long` 表里（不走磁盘目录）。
- 一条记录：
  - `id`：`ld_...`
  - `field_data_id`：归属字段值行（`field_data.id`）；一个字段值可以对应多条（html-hub 一个演示一条，
    即画廊里一张入口卡片一条）；独立使用的记录可为空串。
  - `value`：长值（TEXT；JSON 或纯文本，由使用方解释）。
  - `ext`：类型专属附加元信息（JSON 对象，例如 html-hub 卡片的 `{ kind: "html-hub/demo", name, label, styleCount, historyCount, styles: [{ name, mode, historyCount, sizes }] }`）。
  - 时间戳 `created_at` / `updated_at`。
- **不做版本管理**：更新按 id 覆盖；需要历史的字段自己管（html-hub 每套风格的 `history` 存在卡片 payload 里，
  字段级版本由 `field_history` 保存完整快照并负责恢复）。
- 一张入口卡片 payload 的形状：`{ styles: [{ name, slots: { html, css, js }, history: [...] }] }` ——
  这张卡片的「业务语义」：它有哪些风格、每套风格的源码与编辑历史。

## 定位符

- 规范写法：`long-data:<id>`（如 `long-data:ld_abc123`）
- 兼容 `nx-sk://long-data/<id>` 与裸 `ld_...`；解析规则在 `src/shared/long-data.ts`（零依赖，前后端共用）。

## CLI / HTTP（`long-data` 模块）

```bash
nx-sk long-data get long-data:<id>            # value + ext + 归属字段值行 id
nx-sk long-data get long-data:<id> --meta-only # 只看 ext / 字节数（不取 value）
nx-sk long-data list --field-data-id <id> --limit 20 --offset 0  # 按归属分批 / 分页（默认不取 value）
nx-sk long-data list --field-data-id <id> --include-value
nx-sk long-data put --value @file --ext '{"kind":"demo"}' --field-data-id <id>
nx-sk long-data rm long-data:<id> --dry-run
```

HTTP 同源：`GET /api/long-data/:ref`、`GET /api/long-data`、`POST /api/long-data`、`DELETE /api/long-data/:ref`。

## html-hub 如何使用它

1. **写**：所有写入路径（`html-hub` 命令、面板保存、`entry update`）在 `writeStore` 落盘前调用
   `compactHtmlHubValue`：把每个演示下全部风格的 `{ name, slots, history }` 写成一张卡片的 payload
   到一条 long-data（已有 `data` 链接的演示复用 id）；字段 `field_data.value` 压成卡片 / 风格元数据 +
   演示级 `data: "long-data:<id>"` + `sig`（整张卡片 payload 的指纹）。合并纪律：某套风格带内联内容
   就以它为准，否则沿用已存长记录里同名风格的 slots / history（纯紧凑回写不覆盖、不误清空）；
   payload 只列当前存在的风格（删掉的风格随之去掉），归属内不再被引用的记录由 compaction 清理。
2. **读**：`entry get` / `entry list` 不回填长内容（保持小）；`html-hub get --demo --style` 按演示的
   链接 hydrate 整张卡片后取该风格；`html-hub get --demo --all-styles` 一次读整张卡片（全部风格）；
   `html-hub list` 只读 long-data 的 ext 元信息（各风格 sizes / historyCount），不读 value。
3. **面板**：打开 Peek 画廊只读卡片元数据与链接，卡片显示「点击打开查看预览」；点开某张卡片才按
   演示的 `data` 链接取整张卡片内容（全部风格），本地合并后编辑；同一张卡片内切风格不再请求；
   保存时服务端再次压回紧凑形状。
4. **历史**：`field_history` 记录完整水合快照；`restoreFieldVersion` 恢复时重新拆成 lite 值 + 长行。
   `long-data` 自身没有版本。
5. **清理**：`writeStore` 结束时清理归属字段值已不存在的 long-data；同一归属内不再被演示引用的记录
   由 compaction 清理（删演示 → 删它那一条；删风格 → 只从卡片 payload 里去掉，不删行）。
6. **兼容 v17 第一版（按风格分片）**：链接挂在 `style.data` 上的存量值，读时由 hydrate 兜底按旧记录
   拼回；下次写入时 compaction 把各风格旧记录折叠成卡片级一条并清掉旧行。
