// ESM loader hook：记录 @typesafe-ai/sdk 是否被 resolve（= 是否被加载）。
// 只能证明「resolve 过」；对本用例足够——SDK 只在 jev 后端里动态 import，
// heuristic 路径根本不该出现这个 specifier。
export async function resolve(specifier, context, next) {
  const result = await next(specifier, context);
  if (String(result.url).includes('typesafe-ai')) process.stderr.write('LOADED_SDK\n');
  return result;
}
