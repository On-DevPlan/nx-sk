# B21 · Blender 建模（blender 字段）

> 一个字段管**一组 Blender 建模资产**（`.glb` / `.blend`）：每项可并存多套风格
> （lowpoly / highpoly / textured…），每套风格持有一份 base64 资产引用，每次替换把改动前的
> 资产推入编辑历史（保留最近 5 条）。迁移自 nx-ft 的 `blender` 资产域。
> 用之前先跑 `nx-sk field describe blender` 看这份说明的机读版本。

## 一、什么时候用这个字段

| 你要做的事 | 用哪个字段 |
| --- | --- |
| 保存并 3D 预览 `.glb` 模型、存档 `.blend` 工程文件 | **`blender`**（本字段） |
| 保存并预览 `.riv` 交互动画 | `rive`（B20） |
| 保存一个普通二进制原件（PDF / 图片 / 压缩包） | `file`（B04，附件中心） |

一句话判据：**`.glb` 要在浏览器里转着看、`.blend` 要跟着条目存档 → blender；只看文件大小不预览 → file。**

## 二、值的形状

```json
{
  "v": 1,
  "schema": "nx-sk/blender@1",
  "title": "场景道具库",
  "summary": "柱子与箱子",
  "items": [
    {
      "id": "a_def456",
      "name": "crate",
      "label": "木箱",
      "desc": "低模道具",
      "tags": ["prop"],
      "activeStyle": "lowpoly",
      "styles": [
        {
          "name": "lowpoly",
          "ref": {
            "format": "base64",
            "filename": "crate.glb",
            "mime": "model/gltf-binary",
            "size": 67890,
            "dataBase64": "Z2xURg..."
          },
          "history": []
        }
      ]
    }
  ]
}
```

- `items[]`：一项资产 = 一个模型（`name` 唯一，`label` 是显示名）。
- `styles[]`：同一模型的多套实现；每套风格一个 `ref` 槽位。
- `ref` = `{format:'base64', filename, mime, size, dataBase64}`：与 nx-ft 同构的资产引用，
  `filename` 后缀决定预览方式（`.glb` 真渲 / `.blend` 降级），`mime` 按后缀如实标。
- base64 长度上限 `16 * 1024 * 1024`（约 12MB 原始字节），超了直接拒绝。
- `history[]`：每次替换资产把**改动前**推入，保留最近 5 条。

## 三、CLI 操作

先建字段（还没建的话）：

```bash
nx-sk entry add-field --entry <条目> --name 模型库 --type blender
```

之后都用 `--field` 指这个字段（`--entry` 必填：条目 id 或名称）：

```bash
# 看库里有什么（只列元信息，不打印 base64）
nx-sk blender list --entry <条目> --field 模型库 --json

# 从本地 .glb / .blend 文件写入
nx-sk blender put --entry <条目> --field 模型库 --item crate --style lowpoly --file @crate.glb

# 读元信息 / 导出原始模型文件
nx-sk blender get --entry <条目> --field 模型库 --item crate
nx-sk blender get --entry <条目> --field 模型库 --item crate --out crate.glb

# 看编辑历史 / 回滚
nx-sk blender history list --entry <条目> --field 模型库 --item crate
nx-sk blender history restore --entry <条目> --field 模型库 --item crate --snapshot <历史id>

# 也可以整份 JSON 写回
nx-sk entry update <条目> --data @models.json
```

- 面板载入资产走「载入资产…」→ FileReader 转 base64 引用 → 保存走同一条字段保存链。

## 四、预览怎么跑（如实降级）

- `.glb`：浏览器可渲——预览页用 three.js `GLTFLoader` + `OrbitControls`，支持拖拽旋转与滚轮缩放，
  自动按包围盒居中相机；运行时从 CDN 加载，不给 nx-sk 引入 three 重依赖。
- `.blend`：Blender 私有格式，浏览器**无法**直接渲染——如实显示文件名、大小与导出指引，
  不假装在预览。用 Blender 打开本资产，或导出 `.glb` 后保存为新风格即可在面板内 3D 查看。
- 预览跑在 opaque-origin 沙箱 iframe 里，拿不到宿主页面与条目数据；离线时 3D 预览会显示失败提示。

## 五、常见坑

| 现象 | 原因 / 改法 |
| --- | --- |
| `.blend` 预览只有一行说明 | 私有格式浏览器不能直接渲染；导出 `.glb` 存成新风格 |
| 保存大文件被拒 | base64 上限 16M 字符（约 12MB 原始字节）；大模型请只存路径引用（reference 字段） |
| 3D 预览空白且提示运行时不可用 | 预览需要联网加载 three.js CDN；离线时仍可存取 / 导出原件 |
| 模型解析失败 | `.glb` 数据损坏，或 CDN 不可达；可用 `blender get --out` 导出原件用 Blender 校验 |
| 历史里没有可回滚的 | 只有替换资产真改到内容时才推入历史；无变化返回 skipped |",
