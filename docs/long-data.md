# 长数据区（field_data_long）与 `long-data:<id>` 定位

> v17（任务 #180）新增的系统内置键值对区域：大字段（目前是 html-hub 的风格 slots / 编辑历史）
> 不再塞进字段值 JSON，而是拆成一条条 long-data 记录，字段里只留 `data: "long-data:<id>"` 链接。

## 定位与模型

- 像附件库（`files`）一样的**内置实体**，但数据住在 SQLite 的 `field_data_long` 表里（不走磁盘目录）。
- 一条记录：
  - `id`：`ld_...`
  - `field_data_id`：归属字段值行（`field_data.id`）；一个字段值可以对应多条（html-hub 一条 = 一套风格）；
    独立使用的记录可为空串。
  - `value`：长值（TEXT；JSON 或纯文本，由使用方解释）。
  - `ext`：类型专属附加元信息（JSON 对象，例如 html-hub 风格的 `{ kind, name, desc, historyCount, sizes }`）。
  - 时间戳 `created_at` / `updated_at`。
- **不做版本管理**：更新按 id 覆盖；需要历史的字段自己管（html-hub 的 `style.history` 存在长记录里，
  字段级版本由 `field_history` 保存完整快照并负责恢复）。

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
   `compactHtmlHubValue`：把每套风格的 `{ slots, history }` 写进一条 long-data（已有 `data` 链接的风格复用 id），
   字段 `field_data.value` 压成元数据 + `data: "long-data:<id>"` + `historyCount` + `sig`（内容指纹）。
   只有链接、没有内容的紧凑风格不会覆盖原长记录。
2. **读**：`entry get` / `entry list` 不回填长内容（保持小）；`html-hub get --demo --style` 按链接 hydrate；
   `html-hub list` 只读 long-data 的 ext 元信息（sizes / historyCount），不读 value。
3. **面板**：打开 Peek 只读元数据与链接，画廊卡片显示「点击打开查看预览」；点开某套风格才按需取详情，
   本地合并后编辑；保存时服务端再次压回紧凑形状。
4. **历史**：`field_history` 记录完整水合快照；`restoreFieldVersion` 恢复时重新拆成 lite 值 + 长行。
   `long-data` 自身没有版本。
5. **清理**：`writeStore` 结束时清理归属字段值已不存在的 long-data；同一归属内不再被风格引用的记录由 compaction 清理。
