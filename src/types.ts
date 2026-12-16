export type EditorMode = 'ir' | 'source' | 'preview';
export type ThemeId = 'github' | 'newsprint' | 'night' | 'pixyll';
export type FileKind = 'dir' | 'text' | 'image' | 'video';

export interface DocTab {
  id: string;
  path: string | null;
  name: string;
  content: string;
  savedContent: string;
  eol: '\n' | '\r\n';
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isMarkdown: boolean;
  isText: boolean;
  kind: FileKind;
}

export interface RecentFile {
  path: string;
  name: string;
  time: number;
}

export interface Heading {
  level: number;
  text: string;
  line: number;
  index: number;
}

export interface CursorInfo {
  line: number;
  col: number;
}

export interface AppInfo {
  version: string;
  electron: string;
  chrome: string;
  node: string;
  isPackaged: boolean;
}

export interface DesktopBridge {
  platform: string;
  minimize(): void;
  toggleMaximize(): void;
  closeWindow(): void;
  forceCloseWindow(): Promise<boolean>;
  isMaximized(): Promise<boolean>;
  toggleFullScreen(): void;
  onMaximizedChange(cb: (maximized: boolean) => void): () => void;
  onRequestClose(cb: () => void): () => void;
  onOpenPath(cb: (path: string) => void): () => void;
  getLaunchFile(): Promise<string | null>;
  getInfo(): Promise<AppInfo>;
  setDocDir(dir: string): Promise<boolean>;
  setZoom(factor: number): void;
  openExternal(url: string): Promise<boolean>;
  openPath(targetPath: string): Promise<{ opened?: string; error?: string }>;
  pickLocalFile(options?: { title?: string; filters?: { name: string; extensions: string[] }[] }): Promise<{
    canceled: boolean;
    path?: string;
  }>;
  revealPath(targetPath: string): Promise<boolean>;
  editAction(action: 'cut' | 'copy' | 'paste' | 'selectAll'): Promise<boolean>;
  openFileDialog(): Promise<{
    canceled: boolean;
    files?: { path: string; name: string; content?: string; error?: string }[];
  }>;
  openFolderDialog(): Promise<{ canceled: boolean; path?: string }>;
  readFile(filePath: string): Promise<{ content?: string; error?: string }>;
  writeFile(filePath: string, content: string): Promise<{ ok?: boolean; error?: string }>;
  saveAs(options: {
    defaultDir?: string;
    defaultName?: string;
    title?: string;
    content?: string;
    extension?: string;
    filters?: { name: string; extensions: string[] }[];
  }): Promise<{ canceled: boolean; path?: string; name?: string; error?: string }>;
  readDir(dirPath: string): Promise<{ entries?: FileEntry[]; error?: string }>;
  createFile(parentDir: string, name: string): Promise<{ path?: string; name?: string; error?: string }>;
  createFolder(parentDir: string, name: string): Promise<{ path?: string; name?: string; error?: string }>;
  renamePath(oldPath: string, name: string): Promise<{ path?: string; name?: string; error?: string }>;
  deletePath(targetPath: string): Promise<{ ok?: boolean; error?: string }>;
  pickAssets(kind: 'image' | 'video', docDir: string): Promise<{
    canceled?: boolean;
    paths?: string[];
    error?: string;
  }>;
  copyAssets(paths: string[], docDir: string): Promise<{ paths?: string[]; error?: string }>;
  saveBufferAsset(docDir: string, fileName: string, buffer: ArrayBuffer): Promise<{ path?: string; error?: string }>;
  assetToDataUrl(filePath: string): Promise<{ dataUrl?: string; error?: string }>;
  getPathForFile(file: File): string;
  exportPdf(options: { defaultDir?: string; defaultName?: string }): Promise<{
    canceled?: boolean;
    path?: string;
    error?: string;
  }>;
  exportHtml(options: { defaultDir?: string; defaultName?: string; html: string }): Promise<{
    canceled?: boolean;
    path?: string;
    error?: string;
  }>;
}
