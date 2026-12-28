// source 附件的上传小工具：把本机文件 / 粘贴的剪贴板文件送到附件库，拿回附件记录。
//
// 为什么单独一个文件：主页面输入框（TaskComposer）与 Peek 左栏的「直接添加附件」走同一条链，
// 都只认这里返回的附件记录（id / name / url / isImage / bytes）——不在组件里各写一份上传。
import { api } from '../../../api/client.ts';
import { fileToDataUrl } from '../../../api/files.ts';

/** `/api/files` 上传后返回的附件记录（面板只用到的部分）。 */
export interface UploadedFile {
  id: string;
  name: string;
  url?: string;
  downloadUrl?: string;
  path?: string;
  isImage?: boolean;
  bytes?: number;
  ext?: string;
  [k: string]: unknown;
}

/** 猜一个文件是不是图片（MIME 或扩展名）。 */
export function looksImage(file: { type?: string; name?: string } | null | undefined): boolean {
  if (!file) return false;
  if (/^image\//i.test(String(file.type || ''))) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(String(file.name || ''));
}

/** 把文件上传进附件库；返回附件记录（失败抛错，由调用方 toast）。 */
export async function uploadToLibrary(file: File): Promise<UploadedFile> {
  const content = await fileToDataUrl(file);
  return api<UploadedFile>('/api/files', { method: 'POST', body: { content, name: file.name } });
}

/** 人读文件大小（hover 预览卡片用）。 */
export function fmtBytes(n: unknown): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}
