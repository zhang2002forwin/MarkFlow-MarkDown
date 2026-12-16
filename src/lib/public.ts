export const IS_DEV = import.meta.env.DEV;

/** 随应用分发的公共静态资源（位于 public/ 目录）。 */
export const LOGO_URL = `${import.meta.env.BASE_URL}logo.svg`;

/** Vditor 的 cdn 选项指向“包根目录”，其内部会自行拼接 /dist/... 路径。 */
export const CDN_URL = IS_DEV ? `${window.location.origin}/vditor` : 'mflow://bundle/vditor';

/** 文档内相对资源的基址：开发模式指向 Vite 中间件，生产模式指向自定义协议。 */
export const DOC_BASE_URL = IS_DEV ? `${window.location.origin}/` : 'mflow://bundle/';

/** 将 Markdown 中的相对路径（./assets/a.png）转换为可直接访问的 URL。 */
export function resolveAssetUrl(baseUrl: string, relativePath: string): string {
  const clean = relativePath.replace(/^\.?\//, '');
  const encoded = clean
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${baseUrl}${encoded}`;
}

/** 将绝对/远程资源地址转为适合放进 Markdown 的相对或原样地址。 */
export function normalizeRemoteUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (/^(https?:|data:|blob:|mailto:|#)/i.test(value)) return value;
  return `https://${value}`;
}
