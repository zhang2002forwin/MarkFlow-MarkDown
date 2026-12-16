import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import electronPath from 'electron';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  server: { port: 5173, strictPort: true },
});
await server.listen();
const url = server.resolvedUrls?.local?.[0] || 'http://localhost:5173/';
console.log(`\n  墨笺开发服务器已启动：${url}\n`);

const child = spawn(electronPath, ['.'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: url,
    ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
  },
});

const shutdown = async (code = 0) => {
  try {
    await server.close();
  } catch {
    // ignore
  }
  process.exit(code);
};

child.on('exit', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => {
  child.kill();
  shutdown(0);
});
process.on('SIGTERM', () => {
  child.kill();
  shutdown(0);
});
