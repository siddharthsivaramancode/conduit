// Conduit desktop app: a real application window (Electron) around the same local
// server and UI the terminal `/app` command opens. Falls back to a browser app
// window when Electron is not installed (see `conduit app` in bin/conduit.js).
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import { startApp } from '../src/server.js';
import { APP } from '../src/meta.js';
import { HOME } from '../src/config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const SMOKE = process.env.CONDUIT_DESKTOP_SMOKE === '1';

function argValue(name) {
  const argv = process.argv;
  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === name || argv[i] === `--${name}`) && argv[i + 1]) return argv[i + 1];
  }
  return null;
}

const LAST = path.join(HOME, 'last-project.txt');

/** The project to work in. The downloaded app is started by a double click, so it asks instead of using its own folder. */
async function projectFolder() {
  const given = argValue('--cwd') || argValue('-C') || process.env.CONDUIT_CWD;
  if (given || !app.isPackaged || SMOKE) return path.resolve(given || process.cwd());
  let last = ''; try { last = fs.readFileSync(LAST, 'utf8').trim(); } catch {}
  try { if (last && fs.statSync(last).isDirectory()) return last; } catch {} // carry on where the user was; the folder button changes it
  const r = await dialog.showOpenDialog({ title: 'Choose the project folder to open in Conduit', buttonLabel: 'Open project', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  try { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(LAST, r.filePaths[0]); } catch {}
  return r.filePaths[0];
}
const port = Number(process.env.CONDUIT_PORT) || 0;

app.setName(APP);
if (process.platform === 'win32') app.setAppUserModelId('com.conduit.desktop');
// Keep Chromium's cache and local storage next to the rest of Conduit's files.
try { app.setPath('userData', path.join(HOME, 'desktop')); } catch {}

// One window per user; opening the app again focuses the running one.
const lock = app.requestSingleInstanceLock();
if (!lock) {
  app.quit();
} else {
  let server = null;
  let win = null;
  let quitting = false;

  const iconPath = [path.join(HERE, 'icon.png'), path.join(HERE, 'icon.ico')].find((p) => fs.existsSync(p));

  function createWindow(url) {
    const origin = new URL(url).origin;
    win = new BrowserWindow({
      width: 1440,
      height: 920,
      minWidth: 900,
      minHeight: 600,
      show: false,
      backgroundColor: '#070806',
      title: APP,
      icon: iconPath,
      autoHideMenuBar: process.platform !== 'darwin',
      // On Windows, draw our own dark title bar with the window controls over it.
      ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#0a0a0a', symbolColor: '#c4c4c4', height: 41 } } : {}),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
        devTools: !app.isPackaged,
        sandbox: true,
        spellcheck: true,
      },
    });
    if (process.platform !== 'darwin' && !SMOKE) Menu.setApplicationMenu(null);

    // Links in answers and provider sign-up pages open in the user's normal browser.
    win.webContents.setWindowOpenHandler(({ url: target }) => {
      try {
        const u = new URL(target);
        if (u.origin !== origin && (u.protocol === 'http:' || u.protocol === 'https:')) shell.openExternal(u.href).catch(() => {});
      } catch {}
      return { action: 'deny' };
    });
    const stay = (event, target) => {
      try {
        const u = new URL(target);
        if (u.origin !== origin) {
          event.preventDefault();
          if (u.protocol === 'http:' || u.protocol === 'https:') shell.openExternal(target).catch(() => {});
        }
      } catch { event.preventDefault(); }
    };
    win.webContents.on('will-navigate', stay);
    win.webContents.on('will-redirect', stay);
    // Without this, a window with an unsaved file would ignore its close button and say nothing.
    win.webContents.on('will-prevent-unload', (event) => {
      const answer = dialog.showMessageBoxSync(win, { type: 'warning', title: APP, message: 'Close without saving?', detail: 'A file in the editor has changes you have not saved.', buttons: ['Close without saving', 'Go back'], defaultId: 1, cancelId: 1, noLink: true });
      if (answer === 0) event.preventDefault();
    });
    win.webContents.on('will-attach-webview', (event) => event.preventDefault());
    // The app needs no camera, microphone, notifications or other browser permissions.
    win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    win.webContents.session.setPermissionCheckHandler(() => false);
    win.webContents.session.on('will-download', (event, item) => { if (!item.getURL().startsWith('blob:')) event.preventDefault(); });

    win.once('ready-to-show', () => { if (!SMOKE) win.show(); });
    win.on('closed', () => { win = null; });
    win.loadURL(url);

    if (SMOKE) {
      win.webContents.once('did-finish-load', () => {
        console.log('desktop-ready');
        setTimeout(() => { quitting = true; app.quit(); }, 400);
      });
      win.webContents.once('did-fail-load', (_e, code, desc) => {
        console.error(`desktop-load-failed ${code} ${desc}`);
        quitting = true; app.exit(1);
      });
    }
    return win;
  }

  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const cwd = await projectFolder();
      if (!cwd) { quitting = true; return app.quit(); }
      server = await startApp({ cwd, open: false, quiet: true, port });
      createWindow(server.url);
    } catch (e) {
      console.error(e);
      if (!SMOKE) dialog.showErrorBox(`${APP} could not start`, String(e?.message || e));
      else console.error(`desktop-error ${e?.message || e}`);
      quitting = true;
      app.exit(1);
    }
  }).catch((e) => {
    console.error(e);
    quitting = true;
    app.exit(1);
  });

  app.on('activate', () => {
    if (!win && server && !quitting) createWindow(server.url);
  });

  app.on('window-all-closed', () => {
    quitting = true;
    app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    try { server?.close?.(); } catch {}
  });
}
