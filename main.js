import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import { fileURLToPath, pathToFileURL } from 'url';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { spawn, spawnSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 4444;
const API_BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = crypto.randomBytes(32).toString('hex');
const INDEX_URL = pathToFileURL(path.join(__dirname, 'dist', 'index.html')).href;

let backend = null;
let win = null;
let quitting = false;

function migrateLegacyData(dataDir) {
  if (fs.existsSync(dataDir)) return;
  const candidates = [
    path.join(__dirname, 'backend', 'data'),
    path.join(process.cwd(), 'backend', 'data'),
    // old packaged builds used asar:false, so data lived in resources/app/backend/data
    path.join(process.resourcesPath, 'app', 'backend', 'data'),
  ];
  const legacy = candidates.find((dir) => fs.existsSync(dir));
  if (legacy) {
    console.log('[main] migrating legacy data from', legacy);
    fs.cpSync(legacy, dataDir, { recursive: true });
  }
}

function startBackend(dataDir) {
  const win32 = process.platform === 'win32';
  const [cmd, args, cwd] = app.isPackaged
    ? [path.join(process.resourcesPath, 'backend', 'spotifree-backend' + (win32 ? '.exe' : '')), [], undefined]
    : [win32 ? 'python' : 'python3', [path.join(__dirname, 'backend', 'app.py')], path.join(__dirname, 'backend')];

  backend = spawn(cmd, args, {
    cwd,
    windowsHide: true,
    env: { ...process.env, SPOTIFREE_TOKEN: TOKEN, SPOTIFREE_DATA_DIR: dataDir, SPOTIFREE_PORT: String(PORT) },
  });
  backend.stdout.on('data', (d) => console.log('[backend]', d.toString().trimEnd()));
  backend.stderr.on('data', (d) => console.error('[backend]', d.toString().trimEnd()));
  return new Promise((_, reject) => {
    backend.on('error', reject);
    backend.on('exit', (code) => {
      backend = null;
      reject(new Error(`Backend exited with code ${code}`));
    });
  });
}

function stopBackend() {
  if (!backend) return;
  // PyInstaller onefile runs the real server in a child process, so kill the whole tree.
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(backend.pid), '/T', '/F'], { windowsHide: true });
  else backend.kill();
  backend = null;
}

async function waitForHealth(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let res = null;
    try {
      // Authed endpoint: a stranger process on port 4444 would answer /health but fail our token.
      res = await fetch(`${API_BASE}/settings`, {
        headers: { 'X-Spotifree-Token': TOKEN },
        signal: AbortSignal.timeout(1000),
      });
    } catch {
      // not up yet
    }
    if (res?.ok) return;
    if (res?.status === 401) throw new Error('Port 4444 is used by another program. Close it and restart Spotifree.');
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Backend did not answer on ${API_BASE} within ${timeoutMs / 1000}s`);
}

function isAllowedExternal(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || url.startsWith(`${API_BASE}/`);
  } catch {
    return false;
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 1000,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== INDEX_URL) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternal(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('closed', () => { win = null; });
  win.loadURL(INDEX_URL);
}

ipcMain.on('spotifree:get-config', (e) => {
  e.returnValue = { apiBase: API_BASE, token: TOKEN };
});
ipcMain.handle('spotifree:open-external', (_e, url) => {
  if (typeof url !== 'string' || !isAllowedExternal(url)) throw new Error('URL not allowed');
  return shell.openExternal(url);
});
ipcMain.handle('spotifree:choose-folder', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return canceled || !filePaths.length ? null : filePaths[0];
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

    const dataDir = path.join(app.getPath('userData'), 'data');
    try {
      migrateLegacyData(dataDir);
      await Promise.race([startBackend(dataDir), waitForHealth()]);
    } catch (err) {
      if (!quitting) {
        dialog.showErrorBox('Spotifree', `Could not start the backend.\n\n${err.message}`);
        stopBackend();
        app.quit();
      }
      return;
    }
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    quitting = true;
    stopBackend();
  });
  app.on('window-all-closed', () => {
    stopBackend();
    app.quit();
  });
}
