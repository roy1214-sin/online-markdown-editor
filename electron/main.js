'use strict';

// Electron 主进程：把现有的纯静态前端（index.html）包进一个原生窗口加载。
// 不改动任何 web 文件（index.html / app.js / style.css / sw.js / manifest.json），
// 因此线上部署与 PWA 功能完全不受影响。

const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const MD_EXTS = ['.md', '.markdown', '.mdown', '.mkd', '.txt'];
const INDEX_HTML = path.join(__dirname, '..', 'index.html');

let mainWindow = null;
let pendingFile = null;

// 从启动参数里找出以 Markdown 结尾且真实存在的文件路径
function findFileArg(argv) {
  for (const arg of argv) {
    if (!arg || arg.startsWith('-')) continue;
    const ext = path.extname(arg).toLowerCase();
    if (!MD_EXTS.includes(ext)) continue;
    try {
      const abs = path.resolve(arg);
      if (fs.statSync(abs).isFile()) return abs;
    } catch (e) {
      /* ignore */
    }
  }
  return null;
}

function readText(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    return null;
  }
}

// 把文件内容注入渲染进程的编辑器：仅设置 textarea.value 并派发 input 事件，
// 复用页面里已有的加载逻辑（不修改 web 代码）。
function injectFileIntoWindow(win) {
  if (!win || !pendingFile) return;
  const filePath = pendingFile;
  pendingFile = null;
  const text = readText(filePath);
  if (text === null) return;
  const script =
    '(() => { try {' +
    '  const ta = document.getElementById("source");' +
    '  if (ta) { ta.value = ' + JSON.stringify(text) + ';' +
    '    ta.dispatchEvent(new Event("input", { bubbles: true })); }' +
    '} catch (e) {} })();';
  win.webContents.executeJavaScript(script).catch(function () {});
  try {
    win.setTitle('MD Editor — ' + path.basename(filePath));
  } catch (e) {
    /* ignore */
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#ffffff',
    title: 'MD Editor',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(INDEX_HTML);

  mainWindow.webContents.on('did-finish-load', function () {
    injectFileIntoWindow(mainWindow);
  });

  // 外链交给系统浏览器打开
  mainWindow.webContents.setWindowOpenHandler(function (details) {
    if (/^https?:/i.test(details.url)) shell.openExternal(details.url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', function () {
    mainWindow = null;
  });
}

// 单实例锁：已运行时再次双击文件，复用现有窗口
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', function (event, argv) {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    const f = findFileArg(argv);
    if (f) {
      pendingFile = f;
      if (mainWindow && mainWindow.webContents) injectFileIntoWindow(mainWindow);
    }
  });

  // macOS：Finder 双击 / 拖拽打开文件
  app.on('open-file', function (event, filePath) {
    event.preventDefault();
    if (mainWindow && mainWindow.webContents) {
      pendingFile = filePath;
      injectFileIntoWindow(mainWindow);
    } else {
      pendingFile = filePath;
    }
  });

  app.whenReady().then(function () {
    if (!pendingFile) {
      const arg = findFileArg(process.argv);
      if (arg) pendingFile = arg;
    }
    createWindow();
    app.on('activate', function () {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
  });
}
