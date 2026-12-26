# B20 · Rive 动画（rive 字段）

> 一个字段管**一组 Rive 动画资产**（.riv）：每项可并存多套风格（默认 / 精简 / 深色…），
> 每套风格持有一份 base64 资产引用，每次替换把改动前的资产推入编辑历史（保留最近 5 条）。
> 迁移自 nx-ft 的 `rive` 资产域，值与编辑器都在条目字段里，不另起磁盘目录。
> 用之前先跑 `nx-sk field describe rive` 看这份说明的机读版本。

## 一、什么时候用这个字段

| 你要做的事 | 用哪个字段 |
| --- | --- |
| 保存并预览若干 `.riv` 交互动画、对比同一动画的多套风格 | **`rive`**（本字段） |
| 保存并预览 `.glb` / `.blend` 三维模型 | `blender`（B21） |
| 保存一个二进制原件（PDF / 图片 / 压缩包） | `file`（B04，附件中心） |
| 多个 HTML 原型风格对比 | `html-hub`（B19） |

一句话判据：**rive 管「.riv 动画资产 × 多套风格 × 编辑历史」；原件归档用 file。**

## 二、值的形状

```json
{
  "v": 1,
  "schema": "nx-sk/rive@1",
  "title": "交互动画库",
  "summary": "加载态与成功态",
  "items": [
    {
      "id": "a_abc123",
      "name": "spinner",
      "label": "加载动画",
      "desc": "按钮里的转圈",
      "tags": ["loading"],
      "activeStyle": "default",
      "styles": [
        {
          "name": "default",
          "ref": {
            "format": "base64",
            "filename": "spinner.riv",
            "mime": "application/x-riv",
            "size": 12345,
            "dataBase64": "UklWR..."
          },
          "history": []
        }
      ]
    }
  ]
}
```

- `items[]`：一项资产 = 一个动画（`name` 唯一，`label` 是显示名）。
- `styles[]`：同一动画的多套风格，每套风格只有一个 `ref` 槽位（与 nx-ft 的 data 槽同构）。
- `ref` = `{format:'base64', filename, mime, size, dataBase64}`：二进制不能直接进文本字段，
  借 base64 资产引用走 100% 共用的字段存储 / 历史 / 导出管线；编码后体积约 +33%。
- base64 长度上限 `16 * 1024 * 1024`（约 12MB 原始字节），超了直接拒绝——这是资源库不是模型仓库。
- `history[]`：每次替换资产把**改动前**推入，保留最近 5 条，可回滚。

## 三、CLI 操作

先建字段（还没建的话）：

```bash
nx-sk entry add-field --entry <条目> --name 动画库 --type rive
```

之后都用 `--field` 指这个字段（`--entry` 必填：条目 id 或名称）：

```bash
# 看库里有什么（只列元信息，不打印 base64）
nx-sk rive list --entry <条目> --field 动画库 --json

# 从本地 .riv 文件写入（自动编码为资产引用）
nx-sk rive put --entry <条目> --field 动画库 --item spinner --style default --file @spinner.riv

# 读元信息 / 导出原始 .riv 文件
nx-sk rive get --entry <条目> --field 动画库 --item spinner
nx-sk rive get --entry <条目> --field 动画库 --item spinner --out spinner.riv

# 看编辑历史 / 回滚
nx-sk rive history list --entry <条目> --field 动画库 --item spinner
nx-sk rive history restore --entry <条目> --field 动画库 --item spinner --snapshot <历史id>

# 也可以整份 JSON 写回（entry update --data @file.json）
nx-sk entry update <条目> --data @animation.json
```

- 面板载入资产走「载入资产…」→ FileReader 转 base64 引用 → 保存走同一条字段保存链；
  多 MB 的 base64 不裸贴进文本框，避免误改坏资产。
- `rive` 只收 `.riv` 文件，放错扩展名会直接报错。

## 四、预览怎么跑

- 面板把资产引用的 `dataBase64` 转成 Blob URL 喂给 `@rive-app/canvas`（运行时从 CDN 加载，
  不给 nx-sk 增加 wasm 重依赖），在隔离 iframe 里自动播放。
- 面板构建不打包 wasm；离线或 `.riv` 数据无效时页面显示明确失败文案，不装作渲染成功。
- 预览页是 opaque-origin 沙箱，拿不到宿主页面与条目数据。

## 五、常见坑

| 现象 | 原因 / 改法 |
| --- | --- |
| 放进来的 `.riv` 报 Bad header | 旧版 runtime 读新格式 .riv；检查 CDN 上的 `@rive-app/canvas` 版本（与 nx-ft 的 2.61.0 对齐） |
| 写大文件被拒 | base64 上限 16M 字符（约 12MB 原始字节）；大模型请只存路径引用（reference 字段） |
| 预览空白且提示运行时不可用 | 预览需要联网加载 CDN；离线时仍可存取 / 导出原件 |
| 历史里没有可回滚的 | 只有替换资产真改到内容时才推入历史；无变化返回 skipped |",
