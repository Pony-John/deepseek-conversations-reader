#!/usr/bin/env node
// ds_reader — local-first reader server for DeepSeek chat export.
// Zero runtime deps.  Usage:  node server.mjs   (env: PORT=8787 HOST=127.0.0.1 DATA_DIR=./data)
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCache, cacheUpToDate, Store, convToMarkdown, cachePaths,
} from './src/core.mjs';
import { renderMarkdown } from './app/md.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || join(ROOT, 'data');
const APP_DIR = join(ROOT, 'app');

const state = { phase: 'startup', progress: null, store: null };

// ---------- cache readiness (build in background, server listens immediately) ----------
async function ensureIndex() {
  if (cacheUpToDate(DATA_DIR)) {
    state.store = new Store(DATA_DIR);
    state.phase = 'ready';
    console.log(`[ds_reader] 缓存已就绪（${state.store.manifest.metas.length} 个会话，构建于 ${state.store.builtAt}）`);
    return;
  }
  state.phase = 'building';
  state.progress = { done: 0, total: 0 };
  console.log('[ds_reader] 首次运行：正在解析 conversations.json 并建立索引…');
  const t0 = Date.now();
  try {
    const res = await new Promise((resolve, reject) => {
      try {
        const r = buildCache(DATA_DIR, p => {
          state.progress = p;
          if (p.done % 500 === 0 || p.done === p.total) {
            console.log(`[ds_reader] 索引中 ${p.done}/${p.total}`);
          }
        });
        resolve(r);
      } catch (e) { reject(e); }
    });
    state.store = new Store(DATA_DIR);
    state.progress = null;
    state.phase = 'ready';
    console.log(`[ds_reader] 索引完成：${res.convs} 个会话，耗时 ${(res.ms / 1000).toFixed(1)}s`);
  } catch (e) {
    state.phase = 'error';
    state.error = String(e && e.message || e);
    console.error('[ds_reader] 索引失败:', e);
  }
}

// ---------- tiny JSON helpers ----------
const json = (code, obj, extra) => {
  const body = JSON.stringify(obj);
  return {
    code, body,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  };
};
const html = (code, body, extra = {}) => ({
  code, body,
  headers: { 'Content-Type': 'text/html; charset=utf-8', ...extra },
});

// ---------- API handlers ----------
function handleApi(pathname, query, req, res) {
  const { store } = state;
  const send = (r) => { res.writeHead(r.code, r.headers); res.end(r.body); };

  if (pathname === '/api/status') {
    return send(json(200, {
      phase: state.phase,
      progress: state.progress,
      error: state.error || null,
      store: store ? {
        convs: store.manifest.metas.length,
        builtAt: store.builtAt,
        total: store.total,
        user: store.user,
        searchReady: store.searchLoaded,
      } : null,
    }));
  }
  if (state.phase !== 'ready' || !store) {
    return send(json(503, { error: '索引尚未就绪' }));
  }

  if (pathname === '/api/user') return send(json(200, store.user));

  if (pathname === '/api/stats') {
    const metas = store.manifest.metas;
    const byMonth = new Map();   // conv creation months
    const byActivity = new Map(); // last-touch months
    const models = { chat: 0, reason: 0, null: 0 };
    const flags = { search: 0, files: 0, think: 0, errors: 0, retry: 0 };
    let chars = 0;
    for (const m of metas) {
      const mk = monthKey(m.t0), ak = monthKey(m.t1);
      let e = byMonth.get(mk) || (byMonth.set(mk, { c: 0, ch: 0 }), byMonth.get(mk));
      e.c++; e.ch += m.ch;
      let a = byActivity.get(ak) || (byActivity.set(ak, { c: 0 }), byActivity.get(ak));
      a.c++;
      models[m.model || 'null']++;
      if (m.s) flags.search++;
      if (m.f) flags.files++;
      if (m.ct > 0) flags.think++;
      if (m.e > 0) flags.errors++;
      if (m.r > 0) flags.retry++;
      chars += m.ch;
    }
    const t = store.total;
    const top = [...metas].sort((a, b) => b.ch - a.ch).slice(0, 12)
      .map(m => ({ id: m.id, title: m.title, ch: m.ch, n: m.n, t1: m.t1 }));
    return send(json(200, {
      totals: t,
      convChars: chars,
      byMonth: [...byMonth.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1)
        .map(([k, v]) => ({ k, ...v })),
      byActivity: [...byActivity.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1)
        .map(([k, v]) => ({ k, ...v })),
      models, flags, top,
    }));
  }

  if (pathname === '/api/conversations' || pathname === '/api/search') {
    const q = (query.get('q') || '').trim();
    const offset = Math.max(0, Number(query.get('offset') || 0));
    const limit = Math.min(100, Math.max(1, Number(query.get('limit') || 50)));
    if (q) {
      const rows = store.search(q, {});
      const total = rows.length;
      const slice = rows.slice(offset, offset + limit);
      const items = slice.map(r => {
        const m = store.getMeta(r.id);
        return {
          id: r.id, title: r.title, t0: m ? m.t0 : 0, t1: m ? m.t1 : 0,
          n: m ? m.n : 0, ch: m ? m.ch : 0, model: m ? m.model : null,
          mc: r.mc, titleHit: r.titleHit, snippet: r.snippet, label: r.label,
        };
      });
      return send(json(200, { q, total, items }));
    }
    if (pathname === '/api/search') return send(json(200, { q, total: 0, items: [] }));
    const { total, items } = store.listConversations({ offset, limit, model: query.get('model') || '', flags: query.get('flags') || '', sort: query.get('sort') || 'new' });
    return send(json(200, { total, items }));
  }

  const convMatch = pathname.match(/^\/api\/conversation\/([^/]+)$/);
  if (convMatch) {
    const conv = store.getConversation(convMatch[1]);
    if (!conv) return send(json(404, { error: '会话不存在' }));
    return send(json(200, conv));
  }

  const expMatch = pathname.match(/^\/api\/export\/([^/]+)$/);
  if (expMatch) {
    const conv = store.getConversation(expMatch[1]);
    if (!conv) return send(json(404, { error: '会话不存在' }));
    const fmt = (query.get('fmt') || 'md').toLowerCase();
    const fname = `${safeName(conv.title)}.${fmt === 'html' ? 'html' : 'md'}`;
    if (fmt === 'html') {
      const body = convToHtml(conv, store.user.name, renderMarkdown);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fname)}` });
      return res.end(body);
    }
    const md = convToMarkdown(conv, store.user.name);
    res.writeHead(200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`,
    });
    return res.end('\uFEFF' + md);
  }

  return send(json(404, { error: 'not found' }));
}

function monthKey(ms) {
  if (!ms) return '1970-01';
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function safeName(s) { return String(s).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80) || 'conversation'; }
function tz8(ms) {
  if (!ms) return '-';
  const d = new Date(ms + 8 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
function escapeHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function convToHtml(conv, userName, render) {
  const md2html = (c) => render(c, { breaks: true });
  const partHtml = (blocks) => {
    const parts = blocks || [];
    let h = '';
    for (const b of parts) {
      if (b.k === 'think') {
        h += `<details class="x-think"><summary>💭 深度思考过程（${b.c.length.toLocaleString()} 字）</summary><div class="x-think-body">${md2html(b.c)}</div></details>`;      } else if (b.k === 'text') {
        h += md2html(b.c);
      } else if (b.k === 'err') {
        h += `<div class="x-err">⚠️ ${escapeHtml(b.c)}</div>`;
      } else if (b.k === 'file') {
        h += '<div class="x-files">' + b.f.map(f => `<span class="x-chip">📎 ${escapeHtml(f.n)}${f.s ? `（${(f.s / 1024).toFixed(0)} KB）` : ''}</span>`).join('') + '</div>';
      } else if (b.k === 'srch') {
        h += `<details class="x-srch"><summary>🔍 联网检索 · ${b.r.length} 条来源</summary><ul>${b.r.map(r => `<li><a href="${escapeHtml(r.u)}" rel="noopener">${escapeHtml(r.t || r.u)}</a></li>`).join('')}</ul></details>`;
      } else if (b.k === 'tool') {
        h += `<span class="x-chip x-tool">${b.x === 'open' ? '↗ 已打开网页' : '🧭 已调用工具'}</span>`;
      } else if (b.k === 'empty') {
        h += '<div class="x-err">（此条回复无内容）</div>';
      }
    }
    return h;
  };
  const msgHtml = (it) => {
    if (it.r === 'u') {
      return `<div class="x-msg x-user"><div class="x-bubble">${partHtml(it.b)}</div></div>`;
    }
    const modelTag = it.m === 'reason' ? '<span class="x-tag x-reason">DeepSeek · R1 深度思考</span>' : (it.m === 'chat' ? '<span class="x-tag">DeepSeek</span>' : '');
    return `<div class="x-msg x-ai"><div class="x-ai-meta">${modelTag}${it.t ? `<time>${tz8(it.t)}</time>` : ''}</div><div class="x-bubble">${partHtml(it.b)}</div></div>`;
  };
  const walk = (list) => {
    let h = '';
    for (const it of list) {
      if (it.kind === 'hist') {
        h += `<div class="x-hist"><div class="x-hist-title">${it.type === 'retry' ? '↻ 历史重试' : '⑂ 分支对话'}</div>${walk(it.items)}</div>`;
        continue;
      }
      h += msgHtml(it);
    }
    return h;
  };
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(conv.title)}</title>
<style>
 body{max-width:860px;margin:0 auto;padding:36px 22px 100px;font:15px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;color:#20232e;background:#fff}
 h1{font-size:1.5em;margin:0 0 6px;letter-spacing:.2px}
 .meta{color:#8a90a0;font-size:.88em;margin-bottom:28px;border-bottom:1px solid #eceef4;padding-bottom:16px}
 .x-msg{display:flex;margin:0 0 20px}
 .x-user{justify-content:flex-end}
 .x-user .x-bubble{background:#f0f3ff;border:1px solid #e3e9ff;border-radius:16px 16px 4px 16px;padding:12px 16px;max-width:92%}
 .x-ai .x-bubble{width:100%;background:#fafbfc;border:1px solid #eef0f4;border-radius:16px 16px 16px 4px;padding:14px 18px}
 .x-ai-meta{display:flex;align-items:center;gap:8px;margin-bottom:8px}
 .x-tag{font-size:.72em;background:#eef1fb;color:#4d6bfe;padding:2px 8px;border-radius:20px}
 .x-reason{background:#fff4e6;color:#c2660f}
 .x-ai-meta time{font-size:.75em;color:#a0a5b3;margin-left:auto}
 .x-hist{margin:4px 0 20px;padding:12px 16px;border:1px dashed #dfe2ec;border-radius:14px;background:#fbfbfd}
 .x-hist-title{font-size:.8em;color:#9aa0b0;margin-bottom:10px}
 .x-err{color:#b24a3b;background:#fff1ee;border:1px solid #ffded8;border-radius:10px;padding:8px 12px;font-size:.95em}
 .x-chip{display:inline-block;background:#eef1f6;border-radius:8px;padding:3px 10px;font-size:.85em;margin:2px 4px 2px 0;color:#4b5468}
 .x-tool{background:#eafaf2;color:#0b7a4b}
 .x-srch summary,.x-think summary{cursor:pointer;color:#5c6b8a;font-size:.9em;margin:8px 0}
 .x-srch ul{margin:6px 0 0;padding-left:20px;font-size:.9em}
 .x-think-body{border-left:3px solid #f2e3c5;padding:2px 0 2px 14px;margin:8px 0 0;color:#7a6a4d;background:#fffcf5;border-radius:0 10px 10px 0}
 a{color:#4d6bfe}
 p{margin:.4em 0 .8em}
 ul,ol{margin:.3em 0 .7em;padding-left:1.5em}
 code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
 p code{background:#f1f2f7;padding:1px 6px;border-radius:5px;font-size:.9em}
 pre{background:#0f172a;color:#e2e8f0;padding:12px 14px;border-radius:10px;overflow:auto;font-size:.85em;line-height:1.5}
 pre code{background:none;padding:0}
 blockquote{color:#6b7280;border-left:3px solid #dfe3ec;margin:10px 0;padding:2px 12px}
 table{border-collapse:collapse;margin:10px 0;max-width:100%;overflow:auto;display:block}
 th,td{border:1px solid #e3e5ec;padding:6px 12px;font-size:.95em}
 img{max-width:100%;border-radius:8px}
 .md-img-missing{display:inline-flex;align-items:center;gap:6px;color:#9aa0b0;background:#f4f5f8;border:1px dashed #d5d9e4;border-radius:8px;padding:6px 10px;font-size:.85em}
 hr{border:none;border-top:1px dashed #d9dce6;margin:24px 0}
 details{margin:4px 0}
 summary{font-weight:500}
</style></head><body>
<h1>${escapeHtml(conv.title)}</h1>
<div class="meta">${escapeHtml(userName)} · 会话开始 ${tz8(conv.t0)} · 最近更新 ${tz8(conv.t1)} · 由 ds_reader 导出</div>
${walk(conv.items)}
</body></html>`;
}

// ---------- static files ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStatic(pathname, res) {
  let rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (rel === 'favicon.ico') rel = 'favicon.svg';
  let file = normalize(join(APP_DIR, rel));
  if (!file.startsWith(APP_DIR)) { res.writeHead(403); return res.end('forbidden'); }
  if (!existsSync(file)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 Not Found'); }
  const st = statSync(file);
  if (st.isDirectory()) { res.writeHead(301, { Location: '/' + rel + '/' }); return res.end(); }
  const type = MIME[extname(file).toLowerCase()] || 'application/octet-stream';
  const body = readFileSync(file);
  const noCache = rel === 'index.html' ? 'no-cache' : 'public, max-age=3600';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': noCache, 'Content-Length': body.length });
  res.end(body);
}

// ---------- server ----------
const server = createServer((req, res) => {
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(u.pathname);
  try {
    if (pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      return handleApi(pathname, u.searchParams, req, res);
    }
    return serveStatic(pathname, res);
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: String(e && e.message || e) }));
  }
});

if (process.argv.includes('--build-only')) {
  const t0 = Date.now();
  const r = buildCache(DATA_DIR, p => {
    if (p.done % 200 === 0 || p.done === p.total) console.log(`[ds_reader] ${p.done}/${p.total}`);
  });
  console.log(`[ds_reader] 完成 ${r.convs} 会话，耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  process.exit(0);
}

server.listen(PORT, HOST, () => {
  const cacheDir = cachePaths(DATA_DIR).cacheDir;
  console.log('────────────────────────────────────────────');
  console.log('  DeepSeek 聊天记录阅读器 · ds_reader');
  console.log(`  地址:   http://${HOST}:${PORT}`);
  console.log(`  数据:   ${DATA_DIR}`);
  console.log(`  缓存:   ${existsSync(cacheDir) ? '使用已有索引' : '首次运行将自动建立索引（约需数秒至数十秒）'}`);
  console.log('────────────────────────────────────────────');
  ensureIndex();
});

process.on('SIGINT', () => { console.log('\n[ds_reader] 已停止'); process.exit(0); });
