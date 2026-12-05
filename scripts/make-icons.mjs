// Rasterizes build/icon.svg into the PNGs electron-builder and Vite need, without extra deps.
// Run: npx electron scripts/make-icons.mjs
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(path.join(root, 'build', 'icon.svg'), 'utf8');
const html = `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', '<svg style="display:block" ')}</body></html>`;

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1024, height: 1024, show: false, frame: false, transparent: true, useContentSize: true,
    webPreferences: { offscreen: true },
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 500)); // let the offscreen compositor paint
  const full = (await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 })).resize({ width: 1024, height: 1024, quality: 'best' });
  if (full.getSize().width !== 1024 || full.isEmpty()) throw new Error('capture failed: ' + JSON.stringify(full.getSize()));

  const out = (file, size) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, (size === 1024 ? full : full.resize({ width: size, height: size, quality: 'best' })).toPNG());
  };
  out(path.join(root, 'build', 'icon.png'), 1024);
  for (const s of [16, 32, 48, 64, 128, 256, 512, 1024]) out(path.join(root, 'build', 'icons', `${s}x${s}.png`), s);
  out(path.join(root, 'public', 'favicon.png'), 64);
  console.log('icons written');
  app.exit(0);
}).catch((err) => { console.error(err); app.exit(1); });
