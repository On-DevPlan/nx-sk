// rive / blender 的预览文档拼装（零依赖，前后端共用纯函数）。
//
// 迁移自 nx-ft 的 buildRiveDoc / buildBlenderDoc（src/web/frontend/components/preview/doc.js）：
//   · rive：把 base64 转成 Blob URL 喂给 @rive-app/canvas 的 Rive()，自动播放；
//   · blender：.glb 用 three.js GLTFLoader + OrbitControls 真 3D 渲染；
//             .blend 是 Blender 私有格式，浏览器无法渲染，如实降级为元信息 + 导出指引。
//   · 这里只拼文档字符串，不执行任何代码；真正运行发生在面板的 opaque-origin 沙箱 iframe 里。
//   · 运行时从 CDN 加载（unpkg），不往 nx-sk 引入 @rive-app/canvas / three 重依赖；
//     离线环境下预览会显示明确的失败提示，不影响字段存取。
import type { BinaryAssetKind, BinaryAssetRef } from './binary-asset.ts';
import { assetRefMeta, formatSize } from './binary-asset.ts';

const RIVE_CDN = 'https://unpkg.com/@rive-app/canvas@2.61.0/rive.js';
const THREE_CDN = 'https://unpkg.com/three@0.160.0';

function escapeHtml(value: string): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function simpleDoc(title: string, note: string): string {
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<style>',
    'html,body{margin:0;height:100%;font-family:system-ui;background:#101216;color:#d7dbe2}',
    'body{display:grid;place-items:center}',
    '.box{text-align:center;max-width:74%;padding:20px}',
    'h1{font-size:17px;font-weight:600;margin:0 0 10px;overflow-wrap:anywhere}',
    'p{font-size:13px;color:#8a919e;margin:0;line-height:1.7}',
    '</style>',
    '</head><body>',
    `<div class="box"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(note)}</p></div>`,
    '</body></html>',
  ].join('\n');
}

/** base64 → Blob URL（在沙箱页面里执行）；runtime 支持 fetch blob: URL。 */
const B64_TO_BLOB = 'function b64ToBlobUrl(b64){const bin=atob(b64);const u8=new Uint8Array(bin.length);'
  + 'for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);'
  + 'return URL.createObjectURL(new Blob([u8]))}';

export function buildRivePreview(ref: BinaryAssetRef | null): string {
  if (!ref?.dataBase64) {
    return simpleDoc('还没有 Rive 动画资产', '点「载入资产」选一个 .riv 文件，或由 agent 经 CLI 写入。');
  }
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<style>',
    'html,body{margin:0;height:100%;font-family:system-ui;background:#101216;color:#d7dbe2}',
    '#wrap{height:100%;display:grid;place-items:center}',
    'canvas{max-width:100%;max-height:100%}',
    '#msg{padding:24px;text-align:center;color:#8a919e;font-size:14px}',
    '</style>',
    `<script src="${RIVE_CDN}"></script>`,
    '</head><body>',
    '<div id="wrap"><canvas id="cv" width="512" height="512"></canvas><div id="msg" hidden></div></div>',
    '<script>',
    `const B64 = ${JSON.stringify(ref.dataBase64)};`,
    B64_TO_BLOB,
    'const show=(t)=>{const m=document.getElementById("msg");m.hidden=false;m.textContent=t;document.getElementById("cv").hidden=true};',
    'try{',
    '  if(typeof rive==="undefined"){show("Rive 运行时不可用（预览需要联网加载 CDN）");}',
    '  else new rive.Rive({src:b64ToBlobUrl(B64),canvas:document.getElementById("cv"),autoplay:true,',
    '    onLoad:()=>{},onLoadError:()=>show("Rive 加载失败：运行时不可用或 .riv 数据无效"),',
    '  });',
    '}catch(e){show("预览失败: "+e)}',
    '</script>',
    '</body></html>',
  ].join('\n');
}

export function buildBlenderPreview(ref: BinaryAssetRef | null): string {
  if (!ref?.dataBase64) {
    return simpleDoc('还没有 Blender 模型资产', '点「载入资产」选一个 .glb / .blend 文件。');
  }
  const meta = assetRefMeta(ref);
  if (!/\.glb$/i.test(meta.filename)) {
    return simpleDoc(
      `${meta.filename}（${formatSize(meta.size)}）`,
      '.blend 是 Blender 私有格式，浏览器无法直接渲染。请用 Blender 查看本资产，'
        + '或从 Blender 导出 .glb 后保存为新风格即可在预览里 3D 查看。',
    );
  }
  const tip = `${meta.filename} · ${formatSize(meta.size)} · 拖拽旋转 / 滚轮缩放`;
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<style>',
    'html,body{margin:0;height:100%;background:#171a1f;overflow:hidden}',
    'canvas{display:block}',
    '#tip{position:fixed;top:8px;left:12px;color:#8a919e;font:12px system-ui}',
    '</style>',
    `<script type="importmap">{"imports":{"three":"${THREE_CDN}/build/three.module.js","three/addons/":"${THREE_CDN}/examples/jsm/"}}</script>`,
    '</head><body>',
    `<div id="tip">${escapeHtml(tip)}</div>`,
    '<script type="module">',
    `const B64 = ${JSON.stringify(ref.dataBase64)};`,
    'import * as THREE from "three";',
    'import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";',
    'import { OrbitControls } from "three/addons/controls/OrbitControls.js";',
    B64_TO_BLOB,
    'const scene=new THREE.Scene();scene.background=new THREE.Color(0x171a1f);',
    'const cam=new THREE.PerspectiveCamera(45,innerWidth/innerHeight,0.01,1000);',
    'const ren=new THREE.WebGLRenderer({antialias:true});ren.setSize(innerWidth,innerHeight);document.body.appendChild(ren.domElement);',
    'scene.add(new THREE.HemisphereLight(0xffffff,0x30343c,1.2));',
    'const dl=new THREE.DirectionalLight(0xffffff,2);dl.position.set(3,5,4);scene.add(dl);',
    'const ctl=new OrbitControls(cam,ren.domElement);ctl.enableDamping=true;',
    'new GLTFLoader().load(b64ToBlobUrl(B64),(gltf)=>{',
    '  scene.add(gltf.scene);',
    '  const box=new THREE.Box3().setFromObject(gltf.scene);const size=box.getSize(new THREE.Vector3()).length()||1;const c=box.getCenter(new THREE.Vector3());',
    '  cam.position.set(c.x+size,c.y+size*0.6,c.z+size);ctl.target.copy(c);',
    '},undefined,()=>{document.getElementById("tip").textContent="模型解析失败：.glb 数据无效或运行时不可用"});',
    'addEventListener("resize",()=>{cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();ren.setSize(innerWidth,innerHeight)});',
    'ren.setAnimationLoop(()=>{ctl.update();ren.render(scene,cam)});',
    '</script>',
    '</body></html>',
  ].join('\n');
}

export function binaryAssetPreviewDocument(kind: BinaryAssetKind, ref: BinaryAssetRef | null): string {
  return kind === 'rive' ? buildRivePreview(ref) : buildBlenderPreview(ref);
}
