// AUTO-GENERATED —— 由 scripts/gen-field-describe.mjs 生成，勿手改。
//
// file 的**长描述**（FieldDescribe.long）：特殊字段直接取自随包手册 B 序列对应篇
// （assets/nx-sk/references/B*.md）；没有独立 B 篇的标量字段取自
// scripts/field-long-descriptions.mjs 的完整手册（同样分小节，不是一句话）。
// 改 B 篇后跑 `node scripts/gen-field-describe.mjs` 重新生成；新鲜度由
// tests/unit/field-describe.test.mjs 对账。

export const description = "# B04 · 附件（file 字段）\n\n> 值 = **附件 id 的数组**，不是路径。一个字段可挂多个。\n> 收文件进库的命令见 `A03-命令案例模板`；这篇讲这个字段怎么用。\n\n## 值怎么写\n\n```bash\nnx-sk file add --path \"D:\\简历\\张三-简历.pdf\" --category resume   # 先入库，拿 id\nnx-sk entry update 张三 --set resumeFile=f_aaa,f_bbb              # 逗号分隔 = 挂两个\nnx-sk entry update 张三 --set resumeFile=f_aaa                    # 挂一个（存下来也是数组）\n```\n\n- 只认 `f_` 开头的附件 id。填文件名 / 本地路径，条目里会显示「未解析」。\n- 一个字段挂几个由 `maxItems` 限（不配 = 不限）。\n- 老数据里的单个 id 字符串原样兼容，下次在面板里保存会归一成数组。\n\n## 怎么读\n\n```bash\nnx-sk entry get 张三            # 每个附件一行：附件名 + 物理路径\nnx-sk file get f_bbb            # 反查：这个附件被哪些条目 / 字段引用\n```\n\n## 面板\n\n- 字段是**列表**：文件可直接拖进字段框（可多选）、点「上传文件」、从库里逐个追加、逐行移除。\n- 「从附件库选…」是选择面板，不是下拉框：可搜索；**未引用优先**排在最前，已引用的标注「已被 N 处引用」仍可选（同一原件可被多条条目共享）。\n\n## 什么时候用 / 不用\n\n| 要存的东西 | 用 |\n| --- | --- |\n| 二进制原件（简历 / 头像 / 证书 / 扫描件） | `file`（本字段） |\n| 正文里嵌一张图 | `md` 正文写 `![说明](f_xxx)`（`B03-图文`） |\n| 还没整理的杂乱原件 | 先 `source` 袋（`B05-原始资料`），整理后再挂 `file` |\n\n> 三种引用都算「已引用」：`file` 字段、`md` 正文、`source` 袋里的 file item。\n> 三者都没有才是孤儿，`file cleanup` 会连物理原件一起删。\n\n## 常见错\n\n| 现象 | 原因 | 改法 |\n| --- | --- | --- |\n| 条目里显示「未解析」 | 值不是附件 id | `file add` 拿 id 再写 |\n| 面板看不到上传字段 | 条目结构里没这个字段 | `entry add-field --name 简历 --type file` |\n| 导入后发现原件不在原目录 | `file add` 默认**移动** | 想留原件加 `--copy` |\n| 同一张图传两次只多一条 | 按 sha256 去重（特性） | 正常现象，不是丢数据 |";
