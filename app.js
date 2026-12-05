(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const STORAGE = {
    content: 'mdedit:content',
    theme: 'mdedit:theme',
    view: 'mdedit:view',
    mode: 'mdedit:mode',
    logo: 'mdedit:logo',
    brand: 'mdedit:brand',
    title: 'mdedit:title'
  };

  const DEFAULT_BRAND = {
    logo: '',
    brand: 'MD 编辑器',
    title: 'MD 编辑器 · 简约在线 Markdown'
  };

  const DEFAULT_DOC = [
    '# 欢迎使用 MD 编辑器',
    '',
    '这是一款**简约**的在线 Markdown 编辑器，支持实时预览、双模式编辑与离线安装。',
    '',
    '## 功能一览',
    '',
    '- 实时预览：左侧编辑，右侧即时呈现结果',
    '- 双模式：Markdown 源码 / 所见即所得，一键切换',
    '- 简约界面，支持**暗黑模式**',
    '- 一键下载 `.md` 或 `.html` 文件',
    '- 可安装为 PWA，离线也能用',
    '',
    '> 提示：使用上方工具栏可以快速插入常用语法。',
    '',
    '### 代码示例',
    '',
    '```js',
    "console.log('Hello, Markdown!');",
    '```',
    '',
    '### 表格',
    '',
    '| 功能 | 说明 |',
    '| --- | --- |',
    '| 预览 | 实时渲染 |',
    '| 下载 | 导出文件 |',
    '',
    '更多语法请参考 [Markdown 指南](https://commonmark.org/help/)。',
    ''
  ].join('\n');

  const state = { content: '', mode: 'source', view: 'split' };

  const source = $('#source');
  const wysiwyg = $('#wysiwyg');
  const preview = $('#preview');
  const toolbar = $('#toolbar');
  const workspace = $('#workspace');
  const editorPane = $('#editorPane');
  const previewPane = $('#previewPane');
  const splitter = $('#splitter');
  const modeToggle = $('#modeToggle');
  const themeToggle = $('#themeToggle');
  const saveStatus = $('#saveStatus');
  const statRight = $('#statRight');
  const downloadBtn = $('#downloadBtn');
  const downloadMenu = $('#downloadMenu');
  const installBtn = $('#installBtn');
  const fileInput = $('#fileInput');

  marked.setOptions({ gfm: true, breaks: true });

  const turndown = new TurndownService({
    headingStyle: 'atx',
    hr: '---',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    strongDelimiter: '**',
    br: '  '
  });
  turndown.addRule('strike', {
    filter: ['del', 's'],
    replacement: (c) => '~~' + c + '~~'
  });
  turndown.addRule('listItem', {
    filter: 'li',
    replacement: (content, node, options) => {
      content = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n    ').replace(/^[ \t]+/, '');
      let prefix = options.bulletListMarker + ' ';
      const parent = node.parentNode;
      if (parent && parent.nodeName === 'OL') {
        const start = parent.getAttribute('start');
        const index = Array.prototype.indexOf.call(parent.children, node);
        prefix = (start ? Number(start) + index : index + 1) + '. ';
      }
      return prefix + content + (node.nextSibling && !/\n$/.test(content) ? '\n' : '');
    }
  });
  turndown.addRule('taskItem', {
    filter: (node) => node.nodeName === 'LI' && node.querySelector('input[type="checkbox"]'),
    replacement: (content, node) => {
      const box = node.querySelector('input[type="checkbox"]');
      const checked = box && box.checked ? 'x' : ' ';
      return '- [' + checked + '] ' + content.replace(/^\s+/, '').replace(/\n$/, '') + '\n';
    }
  });
  turndown.addRule('table', {
    filter: 'table',
    replacement: (content, node) => {
      const rows = Array.from(node.rows || []);
      if (!rows.length) return content;
      const cell = (c) => (c.textContent || '').replace(/\|/g, '\\|').replace(/\n/g, ' ').trim();
      const line = (cells) => '| ' + cells.map(cell).join(' | ') + ' |';
      const header = line(Array.from(rows[0].cells));
      const sep = '| ' + Array.from(rows[0].cells).map(() => '---').join(' | ') + ' |';
      const body = rows.slice(1).map((r) => line(Array.from(r.cells))).join('\n');
      return '\n\n' + [header, sep, body].filter(Boolean).join('\n') + '\n\n';
    }
  });

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderMarkdown(md) {
    const html = marked.parse(md || '');
    return DOMPurify.sanitize(html, {
      ADD_TAGS: ['input'],
      ADD_ATTR: ['target', 'disabled', 'checked', 'type', 'align']
    });
  }

  let previewTimer = null;
  let saveTimer = null;

  function updatePreview() {
    preview.innerHTML = renderMarkdown(state.content);
    $$('a', preview).forEach((a) => {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    });
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, 120);
  }

  function updateStats() {
    const t = state.content || '';
    const chars = t.length;
    const words = (t.trim().match(/[A-Za-z0-9_]+|[\u4e00-\u9fa5]/g) || []).length;
    const lines = t ? t.split('\n').length : 1;
    statRight.textContent = '字符 ' + chars + ' · 词 ' + words + ' · 行 ' + lines;
  }

  function setStatus(text, kind) {
    saveStatus.textContent = text;
    saveStatus.className = 'save-status' + (kind ? ' ' + kind : '');
  }

  function scheduleSave() {
    setStatus('正在保存…', 'saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE.content, state.content);
      } catch (e) {}
      setStatus('已保存', 'saved');
    }, 500);
  }

  function onContentChanged() {
    schedulePreview();
    scheduleSave();
    updateStats();
  }

  function commitSource() {
    state.content = source.value;
    onContentChanged();
  }

  function syncFromWysiwyg() {
    state.content = turndown.turndown(wysiwyg.innerHTML);
    onContentChanged();
  }

  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem(STORAGE.theme, t); } catch (e) {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0e1015' : '#6366f1');
  }

  function applyView(view) {
    state.view = view;
    document.body.classList.remove('view-editor', 'view-split', 'view-preview');
    document.body.classList.add('view-' + view);
    $$('#viewSwitch button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    if (view !== 'split') {
      editorPane.style.flex = '';
      previewPane.style.flex = '';
      document.body.classList.remove('split-custom');
    }
    try { localStorage.setItem(STORAGE.view, view); } catch (e) {}
  }

  function applyMode(mode) {
    state.mode = mode;
    if (mode === 'wysiwyg') {
      wysiwyg.innerHTML = renderMarkdown(state.content);
      wysiwyg.hidden = false;
      source.hidden = true;
      modeToggle.textContent = '富文本';
      modeToggle.title = '当前：所见即所得，点击切换到 Markdown 源码';
    } else {
      source.value = state.content;
      source.hidden = false;
      wysiwyg.hidden = true;
      modeToggle.textContent = '源码';
      modeToggle.title = '当前：Markdown 源码，点击切换到所见即所得';
    }
    document.body.classList.toggle('mode-wysiwyg', mode === 'wysiwyg');
    document.body.classList.toggle('mode-source', mode === 'source');
    try { localStorage.setItem(STORAGE.mode, mode); } catch (e) {}
  }
  function isImageUrl(v) {
    return /^(https?:\/\/|data:image\/|\/|\.\/)/i.test(v) || /\.(png|jpe?g|gif|svg|webp|ico|bmp)(\?.*)?$/i.test(v);
  }

  function applyBranding(cfg) {
    const mark = $('.brand-mark');
    const nameEl = $('.brand-name');
    const logo = (cfg.logo || '').trim();
    if (mark) {
      mark.innerHTML = '';
      mark.classList.remove('has-img');
      if (!logo) {
        mark.hidden = true;
      } else {
        mark.hidden = false;
        if (isImageUrl(logo)) {
          const img = document.createElement('img');
          img.className = 'brand-img';
          img.alt = '';
          img.src = logo;
          img.addEventListener('error', function () { mark.hidden = true; });
          mark.appendChild(img);
          mark.classList.add('has-img');
        } else {
          mark.textContent = logo;
        }
      }
    }
    if (nameEl) {
      const text = cfg.brand != null ? String(cfg.brand).trim() : '';
      nameEl.textContent = text;
      nameEl.hidden = !text;
    }
    const title = (cfg.title || '').trim();
    document.title = title || DEFAULT_BRAND.title;
  }

  function loadBranding() {
    const cfg = { logo: DEFAULT_BRAND.logo, brand: DEFAULT_BRAND.brand, title: DEFAULT_BRAND.title };
    try {
      const l = localStorage.getItem(STORAGE.logo);
      const b = localStorage.getItem(STORAGE.brand);
      const t = localStorage.getItem(STORAGE.title);
      if (l !== null) cfg.logo = l;
      if (b !== null) cfg.brand = b;
      if (t !== null) cfg.title = t;
    } catch (e) {}
    return cfg;
  }

  function saveBranding(cfg) {
    try {
      localStorage.setItem(STORAGE.logo, cfg.logo || '');
      localStorage.setItem(STORAGE.brand, cfg.brand != null ? String(cfg.brand) : '');
      localStorage.setItem(STORAGE.title, cfg.title || '');
    } catch (e) {}
  }

  function initSettings() {
    const overlay = $('#settingsOverlay');
    const openBtn = $('#settingsBtn');
    if (!overlay || !openBtn) return;
    const closeBtn = $('#settingsClose');
    const cfgLogo = $('#cfgLogo');
    const cfgBrand = $('#cfgBrand');
    const cfgTitle = $('#cfgTitle');
    const saveBtn = $('#cfgSave');
    const resetBtn = $('#cfgReset');

    function fill() {
      const cfg = loadBranding();
      cfgLogo.value = cfg.logo || '';
      cfgBrand.value = cfg.brand != null ? cfg.brand : '';
      cfgTitle.value = cfg.title || '';
    }
    function openPanel() { fill(); overlay.hidden = false; setTimeout(function () { cfgLogo.focus(); }, 0); }
    function closePanel() { overlay.hidden = true; }

    openBtn.addEventListener('click', openPanel);
    closeBtn.addEventListener('click', closePanel);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closePanel(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !overlay.hidden) closePanel(); });

    function commit(cfg) { applyBranding(cfg); saveBranding(cfg); }

    saveBtn.addEventListener('click', function () {
      commit({ logo: cfgLogo.value.trim(), brand: cfgBrand.value.trim(), title: cfgTitle.value.trim() });
      closePanel();
    });
    resetBtn.addEventListener('click', function () {
      const d = { logo: DEFAULT_BRAND.logo, brand: DEFAULT_BRAND.brand, title: DEFAULT_BRAND.title };
      cfgLogo.value = d.logo;
      cfgBrand.value = d.brand;
      cfgTitle.value = d.title;
      commit(d);
    });
  }


  function wrap(before, after, placeholder) {
    const s = source.selectionStart;
    const e = source.selectionEnd;
    const sel = source.value.slice(s, e) || placeholder || '';
    source.setRangeText(before + sel + after, s, e, 'end');
    const innerStart = s + before.length;
    source.selectionStart = innerStart;
    source.selectionEnd = innerStart + sel.length;
  }

  function prefixLines(prefix, numbered) {
    const s = source.selectionStart;
    const e = source.selectionEnd;
    const v = source.value;
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let le = v.indexOf('\n', e);
    if (le === -1) le = v.length;
    const block = v.slice(ls, le);
    const lines = block.split('\n');
    const out = lines.map((l, i) => {
      const p = numbered ? (i + 1) + '. ' : prefix;
      return l.length ? p + l : p.replace(/\s+$/, '');
    }).join('\n');
    source.setRangeText(out, ls, le, 'select');
  }

  function sourceSetHeading(level) {
    const s = source.selectionStart, e = source.selectionEnd, v = source.value;
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let le = v.indexOf('\n', e);
    if (le === -1) le = v.length;
    const lines = v.slice(ls, le).split('\n');
    const out = lines.map(function (l) {
      const stripped = l.replace(/^\s*#{1,6}\s+/, '');
      if (level === 0) return stripped;
      return '#'.repeat(level) + ' ' + stripped;
    }).join('\n');
    source.setRangeText(out, ls, le, 'select');
  }

  function insertAtCursor(text) {
    const s = source.selectionStart;
    const e = source.selectionEnd;
    source.setRangeText(text, s, e, 'end');
  }

  function sourceAction(action) {
    source.focus();
    switch (action) {
      case 'h1': sourceSetHeading(1); break;
      case 'h2': sourceSetHeading(2); break;
      case 'h3': sourceSetHeading(3); break;
      case 'h4': sourceSetHeading(4); break;
      case 'h5': sourceSetHeading(5); break;
      case 'h6': sourceSetHeading(6); break;
      case 'p': sourceSetHeading(0); break;
      case 'bold': wrap('**', '**', '粗体文本'); break;
      case 'italic': wrap('*', '*', '斜体文本'); break;
      case 'strike': wrap('~~', '~~', '删除文本'); break;
      case 'quote': prefixLines('> '); break;
      case 'ul': prefixLines('- '); break;
      case 'ol': prefixLines('', true); break;
      case 'task': prefixLines('- [ ] '); break;
      case 'code': wrap('`', '`', '代码'); break;
      case 'codeblock': {
        const s = source.selectionStart;
        const e = source.selectionEnd;
        const sel = source.value.slice(s, e);
        const block = '```\n' + sel + '\n```';
        source.setRangeText(block, s, e, 'end');
        if (!sel) {
          source.selectionStart = s + 4;
          source.selectionEnd = s + 4;
        }
        break;
      }
      case 'link': {
        const s = source.selectionStart;
        const e = source.selectionEnd;
        const sel = source.value.slice(s, e) || '链接文字';
        source.setRangeText('[' + sel + '](url)', s, e, 'end');
        source.selectionStart = s + 1;
        source.selectionEnd = s + 1 + sel.length;
        break;
      }
      case 'image': {
        const s = source.selectionStart;
        const e = source.selectionEnd;
        const sel = source.value.slice(s, e) || '图片描述';
        source.setRangeText('![' + sel + '](url)', s, e, 'end');
        source.selectionStart = s + 2;
        source.selectionEnd = s + 2 + sel.length;
        break;
      }
      case 'table': insertAtCursor('\n| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |\n'); break;
      case 'hr': insertAtCursor('\n\n---\n\n'); break;
      case 'br': insertAtCursor('  \n'); break;
    }
    commitSource();
  }

  function wysiwygAction(action) {
    wysiwyg.focus();
    const sel = window.getSelection();
    switch (action) {
      case 'h1': document.execCommand('formatBlock', false, '<h1>'); break;
      case 'h2': document.execCommand('formatBlock', false, '<h2>'); break;
      case 'h3': document.execCommand('formatBlock', false, '<h3>'); break;
      case 'h4': document.execCommand('formatBlock', false, '<h4>'); break;
      case 'h5': document.execCommand('formatBlock', false, '<h5>'); break;
      case 'h6': document.execCommand('formatBlock', false, '<h6>'); break;
      case 'p': document.execCommand('formatBlock', false, '<p>'); break;
      case 'bold': document.execCommand('bold'); break;
      case 'italic': document.execCommand('italic'); break;
      case 'strike': document.execCommand('strikeThrough'); break;
      case 'quote': document.execCommand('formatBlock', false, '<blockquote>'); break;
      case 'ul': document.execCommand('insertUnorderedList'); break;
      case 'ol': document.execCommand('insertOrderedList'); break;
      case 'task': document.execCommand('insertHTML', false, '<ul><li><input type="checkbox" disabled> 任务项</li></ul>'); break;
      case 'code': {
        const text = sel ? sel.toString() : '代码';
        document.execCommand('insertHTML', false, '<code>' + escapeHtml(text) + '</code>&nbsp;');
        break;
      }
      case 'codeblock': {
        const text = sel ? escapeHtml(sel.toString()) : '代码';
        document.execCommand('insertHTML', false, '<pre><code>' + text + '</code></pre><p><br></p>');
        break;
      }
      case 'link': {
        const url = window.prompt('输入链接地址', 'https://');
        if (url) document.execCommand('createLink', false, url);
        break;
      }
      case 'image': {
        const url = window.prompt('输入图片地址', 'https://');
        if (url) document.execCommand('insertImage', false, url);
        break;
      }
      case 'table': {
        document.execCommand('insertHTML', false,
          '<table><thead><tr><th>列 1</th><th>列 2</th></tr></thead>' +
          '<tbody><tr><td>内容</td><td>内容</td></tr></tbody></table><p><br></p>');
        break;
      }
      case 'hr': document.execCommand('insertHorizontalRule'); break;
      case 'br': document.execCommand('insertHTML', false, '<br>'); break;
    }
    syncFromWysiwyg();
  }

  function applyAction(action) {
    if (state.mode === 'wysiwyg') wysiwygAction(action);
    else sourceAction(action);
  }

  function docName(ext) {
    const m = state.content.match(/^#{1,6}\s+(.+)$/m);
    let base = m ? m[1].trim() : '未命名文档';
    base = base.replace(/[\\/:*?"<>|#]+/g, '').trim().slice(0, 40) || '未命名文档';
    return base + '.' + ext;
  }

  function download(name, data, type) {
    const blob = new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function downloadMd() {
    download(docName('md'), state.content, 'text/markdown;charset=utf-8');
  }

  function downloadHtml() {
    const bodyHtml = renderMarkdown(state.content);
    const title = docName('html').replace(/\.html$/, '');
    const doc = '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + escapeHtml(title) + '</title>\n<style>\n' +
      'body{max-width:820px;margin:40px auto;padding:0 20px;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.75;color:#1f2328;}\n' +
      'h1,h2{border-bottom:1px solid #e4e7ec;padding-bottom:.3em;}\n' +
      'code{background:#eef0f4;padding:.15em .4em;border-radius:5px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9em;}\n' +
      'pre{background:#f6f8fa;padding:16px;border-radius:10px;overflow:auto;}\n' +
      'pre code{background:none;padding:0;}\n' +
      'blockquote{border-left:3px solid #6366f1;margin:0;padding:.4em 1em;color:#57606a;background:rgba(99,102,241,.08);}\n' +
      'table{border-collapse:collapse;}\nth,td{border:1px solid #d3d8e0;padding:8px 14px;}\nth{background:#f2f4f7;}\n' +
      'img{max-width:100%;}\na{color:#6366f1;}\n' +
      '</style>\n</head>\n<body>\n' + bodyHtml + '\n</body>\n</html>';
    download(docName('html'), doc, 'text/html;charset=utf-8');
  }

  function closeMenu() {
    downloadMenu.hidden = true;
    downloadBtn.setAttribute('aria-expanded', 'false');
  }

  function toggleMenu() {
    const willOpen = downloadMenu.hidden;
    downloadMenu.hidden = !willOpen;
    downloadBtn.setAttribute('aria-expanded', String(willOpen));
  }

  function bindEvents() {
    source.addEventListener('input', () => {
      state.content = source.value;
      onContentChanged();
    });
    source.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const s = source.selectionStart;
        const en = source.selectionEnd;
        source.setRangeText('  ', s, en, 'end');
        state.content = source.value;
        onContentChanged();
      }
    });
    wysiwyg.addEventListener('input', syncFromWysiwyg);

    $$('#viewSwitch button').forEach((btn) => {
      btn.addEventListener('click', () => applyView(btn.dataset.view));
    });

    modeToggle.addEventListener('click', () => {
      applyMode(state.mode === 'source' ? 'wysiwyg' : 'source');
      if (state.mode === 'source') source.focus();
      else wysiwyg.focus();
      updatePreview();
    });

    themeToggle.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });

    toolbar.addEventListener('mousedown', (e) => {
      if (e.target.closest('.tool')) e.preventDefault();
    });
    toolbar.addEventListener('click', (e) => {
      const btn = e.target.closest('.tool');
      if (btn) applyAction(btn.dataset.action);
    });

    downloadBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMenu();
    });
    downloadMenu.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-dl]');
      if (!btn) return;
      if (btn.dataset.dl === 'md') downloadMd();
      else downloadHtml();
      closeMenu();
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.menu-wrap')) closeMenu();
    });

    $('#openBtn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        state.content = String(reader.result || '');
        if (state.mode === 'wysiwyg') wysiwyg.innerHTML = renderMarkdown(state.content);
        else source.value = state.content;
        updatePreview();
        updateStats();
        scheduleSave();
      };
      reader.readAsText(file, 'utf-8');
      fileInput.value = '';
    });

    $('#newBtn').addEventListener('click', () => {
      if (state.content.trim() && !window.confirm('确定新建文档吗？当前内容将被清空。')) return;
      state.content = '';
      source.value = '';
      wysiwyg.innerHTML = '';
      updatePreview();
      updateStats();
      scheduleSave();
      if (state.mode === 'source') source.focus();
      else wysiwyg.focus();
    });

    let dragging = false;
    splitter.addEventListener('mousedown', (e) => {
      if (state.view !== 'split') return;
      dragging = true;
      splitter.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const rect = workspace.getBoundingClientRect();
      let pct = ((e.clientX - rect.left) / rect.width) * 100;
      pct = Math.max(20, Math.min(80, pct));
      editorPane.style.flex = '0 0 ' + pct + '%';
      previewPane.style.flex = '1 1 auto';
      document.body.classList.add('split-custom');
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    });

    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'b' && state.mode === 'source') { e.preventDefault(); applyAction('bold'); }
      else if (mod && key === 'i' && state.mode === 'source') { e.preventDefault(); applyAction('italic'); }
      else if (mod && key === 'k') { e.preventDefault(); applyAction('link'); }
      else if (mod && key === 's') { e.preventDefault(); downloadMd(); }
      if (e.key === 'Escape') closeMenu();
    });

    window.addEventListener('beforeunload', () => {
      try { localStorage.setItem(STORAGE.content, state.content); } catch (e) {}
    });
  }

  let deferredPrompt = null;
  function initPwa() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      installBtn.hidden = false;
    });
    installBtn.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') installBtn.hidden = true;
      deferredPrompt = null;
    });
    window.addEventListener('appinstalled', () => {
      installBtn.hidden = true;
      deferredPrompt = null;
    });
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      });
    }
  }

  function loadExternalText(text, name) {
    state.content = String(text == null ? '' : text);
    if (state.mode === 'wysiwyg') wysiwyg.innerHTML = renderMarkdown(state.content);
    else source.value = state.content;
    updatePreview();
    updateStats();
    scheduleSave();
    setStatus('\u5df2\u8f7d\u5165' + (name ? ' ' + name : ''), 'saved');
    if (state.mode === 'wysiwyg') wysiwyg.focus(); else source.focus();
  }

  function initFileHandling() {
    if (!('launchQueue' in window)) return;
    if (typeof window.LaunchParams === 'undefined' || !('files' in window.LaunchParams.prototype)) return;
    window.launchQueue.setConsumer(function (launchParams) {
      if (!launchParams || !launchParams.files || !launchParams.files.length) return;
      var fileHandle = launchParams.files[0];
      fileHandle.getFile().then(function (file) {
        return file.text();
      }).then(function (text) {
        loadExternalText(text, fileHandle.name);
      }).catch(function () {});
    });
  }

  function init() {
    let saved = null;
    try { saved = localStorage.getItem(STORAGE.content); } catch (e) {}
    state.content = saved === null ? DEFAULT_DOC : saved;

    let theme = null;
    try { theme = localStorage.getItem(STORAGE.theme); } catch (e) {}
    if (!theme) theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    applyTheme(theme);
    applyBranding(loadBranding());

    let view = 'split';
    let mode = 'source';
    try {
      view = localStorage.getItem(STORAGE.view) || 'split';
      mode = localStorage.getItem(STORAGE.mode) || 'source';
    } catch (e) {}

    source.value = state.content;
    applyMode(mode);
    applyView(view);
    updatePreview();
    updateStats();
    setStatus('就绪', '');
    bindEvents();
    initPwa();
    initSettings();
    initFileHandling();
  }

  init();
})();
