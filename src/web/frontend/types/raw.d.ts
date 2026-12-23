// Vite 的 `?raw` 导入：拿到文件原始文本（卡片沙箱把样式预设原样注入 iframe）。
// tsconfig.web 的 types 是空的（不引 vite/client），所以这里自己声明一份。
declare module '*?raw' {
  const content: string;
  export default content;
}
