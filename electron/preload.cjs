const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,

  // 窗口控制
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  forceCloseWindow: () => ipcRenderer.invoke('app:force-close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  toggleFullScreen: () => ipcRenderer.send('window:toggle-fullscreen'),
  onMaximizedChange: (callback) => subscribe('window:maximized', callback),
  onRequestClose: (callback) => subscribe('app:request-close', callback),
  onOpenPath: (callback) => subscribe('app:open-path', callback),
  getLaunchFile: () => ipcRenderer.invoke('app:get-launch-file'),
  getInfo: () => ipcRenderer.invoke('app:get-info'),
  setDocDir: (dir) => ipcRenderer.invoke('app:set-doc-dir', dir),
  setZoom: (factor) => {
    try {
      webFrame.setZoomFactor(Math.min(2, Math.max(0.6, factor)));
    } catch {
      // ignore
    }
  },

  // 系统与剪贴板
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  openPath: (targetPath) => ipcRenderer.invoke('app:open-path', targetPath),
  pickLocalFile: (options) => ipcRenderer.invoke('app:pick-local-file', options),
  revealPath: (targetPath) => ipcRenderer.invoke('app:reveal-path', targetPath),
  editAction: (action) => ipcRenderer.invoke('edit:action', action),

  // 文件对话框与读写
  openFileDialog: () => ipcRenderer.invoke('dialog:open-file'),
  openFolderDialog: () => ipcRenderer.invoke('dialog:open-folder'),
  readFile: (filePath) => ipcRenderer.invoke('fs:read-file', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('fs:write-file', filePath, content),
  saveAs: (options) => ipcRenderer.invoke('fs:save-as', options),
  readDir: (dirPath) => ipcRenderer.invoke('fs:read-dir', dirPath),
  createFile: (parentDir, name) => ipcRenderer.invoke('fs:create-file', parentDir, name),
  createFolder: (parentDir, name) => ipcRenderer.invoke('fs:create-folder', parentDir, name),
  renamePath: (oldPath, name) => ipcRenderer.invoke('fs:rename', oldPath, name),
  deletePath: (targetPath) => ipcRenderer.invoke('fs:delete', targetPath),

  // 本地资源
  pickAssets: (kind, docDir) => ipcRenderer.invoke('assets:pick', kind, docDir),
  copyAssets: (paths, docDir) => ipcRenderer.invoke('assets:copy', paths, docDir),
  saveBufferAsset: (docDir, fileName, buffer) =>
    ipcRenderer.invoke('assets:save-buffer', docDir, fileName, buffer),
  assetToDataUrl: (filePath) => ipcRenderer.invoke('assets:to-data-url', filePath),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },

  // 导出
  exportPdf: (options) => ipcRenderer.invoke('export:pdf', options),
  exportHtml: (options) => ipcRenderer.invoke('export:html', options),
});
