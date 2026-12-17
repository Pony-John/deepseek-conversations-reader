// ds_reader — core engine: normalize DeepSeek export -> cache, then query.
// Zero runtime deps. Node >= 18.
import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const CACHE_DIR = '.ds_cache';

// ---------------- helpers ----------------

const BUSY_RE = /(服务器繁忙|系统繁忙|请求过于频繁|请稍后再试|please try again later|rate.?limit|too many requests|an error occurred|网络异常|出错了)/i;

export function isBusyText(c) {
  if (!c) return false;
  const s = String(c).trim();
  return s.length < 120 && BUSY_RE.test(s);
}

function parseTime(s) {
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}

function roleOfMsg(msg) {
  if (!msg || !Array.isArray(msg.fragments)) return 'a';
  for (const f of msg.fragments) if (f && f.type === 'REQUEST') return 'u';
  return 'a';
}

const MODEL_SHORT = { 'deepseek-chat': 'chat', 'deepseek-reasoner': 'reason' };

// ---------------- transcript building ----------------

// Turn one mapping node into a compact item + block list.
// block kinds: text | err | think | file | srch | tool | empty
function makeItem(node, st) {
  const msg = (node && node.message) || {};
  const role = roleOfMsg(msg);
  const blocks = [];
  const frags = Array.isArray(msg.fragments) ? msg.fragments : [];
  let aiChars = 0, userChars = 0, thinkChars = 0;

  for (const f of frags) {
    if (!f || typeof f !== 'object') continue;
    switch (f.type) {
      case 'REQUEST': {
        const c = typeof f.content === 'string' ? f.content : '';
        if (c) { blocks.push({ k: 'text', c }); userChars += c.length; }
        break;
      }
      case 'THINK': {
        const c = typeof f.content === 'string' ? f.content : '';
        if (c) { blocks.push({ k: 'think', c }); thinkChars += c.length; st.hasThink = true; }
        break;
      }
      case 'RESPONSE': {
        const c = typeof f.content === 'string' ? f.content : '';
        if (c) {
          blocks.push(isBusyText(c) ? { k: 'err', c } : { k: 'text', c });
          aiChars += c.length;
        } else {
          blocks.push({ k: 'empty' });
        }
        break;
      }
      case 'FILE': {
        const files = (Array.isArray(f.files) ? f.files : []).map(x => ({
          n: x.file_name || '', s: x.file_size || 0,
        })).filter(x => x.n);
        if (files.length) { blocks.push({ k: 'file', f: files }); st.hasFiles = true; }
        break;
      }
      case 'SEARCH':
      case 'TOOL_SEARCH': {
        const r = (Array.isArray(f.results) ? f.results : [])
          .filter(x => x && (x.title || x.url))
          .map(x => ({ t: x.title || '', u: x.url || '' }));
        if (r.length) { blocks.push({ k: 'srch', x: f.type === 'SEARCH' ? 'search' : 'web', r }); st.hasSearch = true; }
        break;
      }
      case 'TOOL_OPEN':
      case 'TOOL_FIND':
        blocks.push({ k: 'tool', x: f.type === 'TOOL_OPEN' ? 'open' : 'find' });
        break;
      default:
        break;
    }
  }

  const errCount = blocks.filter(x => x.k === 'err').length;
  st.messages++; st.userChars += userChars; st.aiChars += aiChars; st.thinkChars += thinkChars;
  if (role === 'u') st.user++; else st.ai++;
  if (errCount) st.errors += errCount;
  if (msg.model) st.modelSet.add(msg.model);
  return {
    id: node.id,
    r: role,
    m: MODEL_SHORT[msg.model] || null,
    t: parseTime(msg.inserted_at),
    b: blocks,
  };
}

// Build the readable transcript for one conversation.
// Returns { items, stats } where items is a flat list of
//   { kind:'item', ... }  or  { kind:'hist', type:'retry'|'fork', items:[...] }
// History groups (regenerated attempts / alternative forks) are placed
// immediately after their anchor message; the newest viable child continues
// the main thread.
export function buildTranscript(conv) {
  const mapping = conv.mapping || {};
  const items = [];
  const st = {
    messages: 0, user: 0, ai: 0, errors: 0, retries: 0, forks: 0,
    userChars: 0, aiChars: 0, thinkChars: 0,
    hasThink: false, hasSearch: false, hasFiles: false, modelSet: new Set(),
  };
  const isErrorLeaf = (nodeId) => {
    const msg = mapping[nodeId] && mapping[nodeId].message;
    if (!msg || roleOfMsg(msg) === 'u') return false;
    const text = (Array.isArray(msg.fragments) ? msg.fragments : [])
      .filter(f => f && f.type === 'RESPONSE').map(f => f.content || '').join('');
    return isBusyText(text);
  };
  const pickMain = (childIds) => {
    for (let i = childIds.length - 1; i >= 0; i--) if (!isErrorLeaf(childIds[i])) return childIds[i];
    return childIds[childIds.length - 1];
  };

  const walk = (nodeId, out) => {
    const node = mapping[nodeId];
    if (!node) return;
    const anchorIsUser = !!(node.message && roleOfMsg(node.message) === 'u');
    if (node.message) out.push(makeItem(node, st));
    const kids = (node.children || []).filter(id => mapping[id]);
    if (kids.length <= 1) {
      if (kids.length === 1) walk(kids[0], out);
      return;
    }
    const mainId = pickMain(kids);
    const mainIsAttempt = !!anchorIsUser; // assistant answers to same user prompt -> retries
    // attach alternative branches right after the anchor
    const alternates = kids.filter(id => id !== mainId);
    if (alternates.length && mainIsAttempt) {
      for (const altId of alternates) {
        const sub = [];
        walk(altId, sub);
        if (sub.length) {
          st.retries += 1;
          out.push({ kind: 'hist', type: 'retry', items: sub });
        }
      }
    }
    walk(mainId, out);
    if (alternates.length && !mainIsAttempt) {
      for (const altId of alternates) {
        const sub = [];
        walk(altId, sub);
        if (sub.length) {
          st.forks += 1;
          out.push({ kind: 'hist', type: 'fork', items: sub });
        }
      }
    }
  };

  const rootKids = ((mapping.root && mapping.root.children) || []).filter(id => mapping[id]);
  if (rootKids.length <= 1) {
    if (rootKids.length === 1) walk(rootKids[0], items);
  } else {
    const mainId = pickMain(rootKids);
    walk(mainId, items);
    for (const altId of rootKids.filter(id => id !== mainId)) {
      const sub = [];
      walk(altId, sub);
      if (sub.length) { st.forks++; items.push({ kind: 'hist', type: 'fork', items: sub }); }
    }
  }

  const modelDominant = [...st.modelSet]
    .sort((a, b) => (a === 'deepseek-reasoner' ? -1 : 1))[0] || null;

  const flattenStats = (list, acc) => {
    for (const it of list) {
      if (it.kind === 'hist') { flattenStats(it.items, acc); continue; }
      acc.messages++; if (it.r === 'u') acc.user++; else acc.ai++;
      let a = 0, u = 0;
      for (const b of it.b || []) if (b.k === 'text') (it.r === 'u' ? (u += b.c.length) : (a += b.c.length));
      acc.aiChars += a; acc.userChars += u;
    }
  };
  const vis = { messages: 0, user: 0, ai: 0, aiChars: 0, userChars: 0 };
  flattenStats(items, vis);

  return {
    items,
    stats: {
      messages: st.messages, user: st.user, ai: st.ai,
      errors: st.errors, retries: st.retries, forks: st.forks,
      chars: vis.aiChars + vis.userChars, userChars: vis.userChars, aiChars: vis.aiChars,
      thinkChars: st.thinkChars,
      hasThink: st.hasThink, hasSearch: st.hasSearch, hasFiles: st.hasFiles,
      model: MODEL_SHORT[modelDominant] || modelDominant,
    },
  };
}

// ---------------- user.json ----------------

export function extractUserInfo(file) {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'));
    const oauth = (j.oauth_profiles || []).find(p => p && p.profile_json);
    let name = '', picture = '';
    if (oauth) {
      try { const pj = JSON.parse(oauth.profile_json); name = pj.name || ''; picture = pj.picture || ''; }
      catch { /* ignore */ }
    }
    const mob = (j.mobile && j.mobile.mobile_number) ? j.mobile.mobile_number : '';
    return {
      name: name || '我', picture, email: j.email || '',
      mobile: mob ? mob.slice(0, 3) + '****' + mob.slice(-4) : '',
      id: j.user_id || '',
    };
  } catch { return { name: '我', picture: '', email: '', mobile: '', id: '' }; }
}

// ---------------- cache build ----------------

export function cachePaths(dataDir) {
  const cacheDir = join(dataDir, CACHE_DIR);
  return {
    cacheDir,
    manifest: join(cacheDir, 'manifest.json'),
    stamp: join(cacheDir, 'stamp.json'),
    convDir: join(cacheDir, 'conv'),
    search: join(cacheDir, 'search.json'),
  };
}

export function cacheUpToDate(dataDir) {
  const srcFile = join(dataDir, 'conversations.json');
  if (!existsSync(srcFile)) return false;
  const paths = cachePaths(dataDir);
  if (!existsSync(paths.manifest) || !existsSync(paths.search)) return false;
  let stamp = null;
  try { stamp = JSON.parse(readFileSync(paths.stamp, 'utf8')); } catch { return false; }
  const s = statSync(srcFile);
  return !!(stamp && stamp.size === s.size && stamp.mtimeMs === s.mtimeMs);
}

export function buildCache(dataDir, onProgress) {
  const srcFile = join(dataDir, 'conversations.json');
  const paths = cachePaths(dataDir);
  mkdirSync(paths.cacheDir, { recursive: true });
  mkdirSync(paths.convDir, { recursive: true });
  const t0 = Date.now();
  const raw = JSON.parse(readFileSync(srcFile, 'utf8'));
  if (!Array.isArray(raw)) throw new Error('conversations.json 顶层应为 JSON 数组');
  const N = raw.length;

  const metas = [];
  const searchRows = [];
  let aggMsgs = 0, aggUserChars = 0, aggAiChars = 0, aggThinkChars = 0;

  for (let i = 0; i < N; i++) {
    const conv = raw[i];
    const { items, stats } = buildTranscript(conv);

    // first visible user prompt (main thread first)
    let firstPrompt = '';
    const collectFirst = (list) => {
      for (const it of list) {
        if (it.kind === 'hist') { collectFirst(it.items); if (firstPrompt) return; continue; }
        if (it.r === 'u') {
          const t = (it.b || []).filter(x => x.k === 'text').map(x => x.c).join('').trim();
          if (t) { firstPrompt = t; return; }
        }
      }
    };
    collectFirst(items);

    // searchable units (visible text incl. file names & fetched-page titles)
    const units = [];
    const walkU = (list) => {
      for (const it of list) {
        if (it.kind === 'hist') { walkU(it.items); continue; }
        const texts = (it.b || []).filter(x => x.k === 'text').map(x => x.c);
        const files = (it.b || []).filter(x => x.k === 'file').flatMap(x => x.f.map(fl => fl.n));
        const sr = (it.b || []).filter(x => x.k === 'srch').flatMap(x => x.r.map(rr => rr.t));
        const joined = [...texts, ...files, ...sr].join('\n');
        if (joined) units.push({ r: it.r, t: joined });
      }
    };
    walkU(items);

    const id = conv.id;
    metas.push({
      id,
      title: conv.title || '(无标题)',
      t0: parseTime(conv.inserted_at) || 0,
      t1: parseTime(conv.updated_at) || 0,
      model: stats.model,
      n: stats.messages, nu: stats.user, na: stats.ai,
      ch: stats.chars, ct: stats.thinkChars,
      s: stats.hasSearch, f: stats.hasFiles, r: stats.retries + stats.forks, e: stats.errors,
      fp: firstPrompt.slice(0, 140),
    });
    searchRows.push({ id, title: conv.title || '', u: units });
    aggMsgs += stats.messages;
    aggUserChars += stats.userChars; aggAiChars += stats.aiChars; aggThinkChars += stats.thinkChars;

    writeFileSync(join(paths.convDir, id + '.json'),
      JSON.stringify({ id, title: conv.title || '(无标题)', t0: metas[metas.length - 1].t0, t1: metas[metas.length - 1].t1, stats, items }));
    if (onProgress && (i % 100 === 0 || i === N - 1)) onProgress({ done: i + 1, total: N });
  }

  writeFileSync(paths.search, JSON.stringify(searchRows));
  const srcStat = statSync(srcFile);
  writeFileSync(paths.manifest, JSON.stringify({
    builtAt: new Date().toISOString(),
    src: { name: 'conversations.json', size: srcStat.size, mtimeMs: srcStat.mtimeMs },
    total: { convs: N, msgs: aggMsgs, userChars: aggUserChars, aiChars: aggAiChars, thinkChars: aggThinkChars },
    metas,
  }));
  writeFileSync(paths.stamp, JSON.stringify({ size: srcStat.size, mtimeMs: srcStat.mtimeMs }));
  return { rebuilt: true, ms: Date.now() - t0, convs: N };
}

// ---------------- store / query ----------------

export class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.paths = cachePaths(dataDir);
    const raw = JSON.parse(readFileSync(this.paths.manifest, 'utf8'));
    this.manifest = raw;
    this.byId = new Map(raw.metas.map(m => [m.id, m]));
    this.user = extractUserInfo(join(dataDir, 'user.json'));
    this.searchRows = null;
    this._searchLower = null;
  }
  get total() { return this.manifest.total; }
  get builtAt() { return this.manifest.builtAt; }

  loadSearch() {
    if (this.searchRows) return;
    this.searchRows = JSON.parse(readFileSync(this.paths.search, 'utf8'));
  }
  get searchLoaded() { return !!this.searchRows; }

  _lowerRows() {
    if (!this._searchLower) {
      this._searchLower = this.searchRows.map(row => ({
        title: row.title.toLowerCase(),
        units: row.u.map(uu => ({ r: uu.r, t: uu.t.toLowerCase() })),
      }));
    }
    return this._searchLower;
  }

  getMeta(id) { return this.byId.get(id) || null; }

  getConversation(id) {
    if (!this.byId.has(id)) return null;
    const file = join(this.paths.convDir, id + '.json');
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, 'utf8'));
  }

  // list with optional pre-filters
  listConversations(opts = {}) {
    const { offset = 0, limit = 50, model = '', flags = '', sort = 'new' } = opts;
    const fset = new Set(flags ? String(flags).split(',').filter(Boolean) : []);
    let metas = this.manifest.metas;
    if (model) metas = metas.filter(m => m.model === model);
    if (fset.has('search')) metas = metas.filter(m => m.s);
    if (fset.has('files')) metas = metas.filter(m => m.f);
    if (fset.has('think')) metas = metas.filter(m => m.ct > 0);
    if (fset.has('errors')) metas = metas.filter(m => m.e > 0);
    const pool = metas;
    if (sort === 'old') metas = [...metas].sort((a, b) => a.t1 - b.t1);
    else if (sort === 'len') metas = [...metas].sort((a, b) => b.ch - a.ch);
    else metas = [...metas].sort((a, b) => b.t1 - a.t1);
    return { total: pool.length, items: metas.slice(offset, offset + limit) };
  }

  // Full-text search over visible chat text (title boosted).
  // Returns rows {id,title,score,matchCount,titleHit,label,snippet}
  search(q, opts = {}) {
    if (!this.searchRows) this.loadSearch();
    const query = String(q).trim();
    if (!query) return [];
    const wantLower = /[a-zA-Z]/.test(query);
    const lower = wantLower ? this._lowerRows() : null;
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const phrase = terms.length > 1 ? query.toLowerCase() : null; // whole-phrase bonus
    const out = [];
    for (let i = 0; i < this.searchRows.length; i++) {
      const row = this.searchRows[i];
      if (opts.ids && !opts.ids.has(row.id)) continue;
      const lrow = lower ? lower[i] : null;
      const titleHay = wantLower ? lrow.title : row.title;
      const titleHit = phrase ? titleHay.includes(query.toLowerCase()) : titleHay.includes(terms[0]);
      let score = titleHit ? 300 : 0;
      let mc = 0;
      let hitUnit = null;
      const hitTerms = new Set();
      for (let j = 0; j < row.u.length; j++) {
        const hay = wantLower ? lrow.units[j].t : row.u[j].t;
        let matched = 0;
        for (const term of terms) {
          if (hay.includes(term)) { matched++; hitTerms.add(term); }
        }
        if (matched === 0) continue;
        mc++;
        const all = matched === terms.length;
        score += (all ? 14 : 4) * (row.u[j].r === 'u' ? 1 : 0.6);
        if (all && phrase && hay.includes(phrase)) score += 12;
        if (!hitUnit) {
          const idx0 = hay.indexOf(terms[0]);
          if (idx0 >= 0) hitUnit = { j, idx0 };
        }
      }
      // partial-title matches still surface when body matches nothing
      const bodyMatches = mc > 0;
      if (titleHit || bodyMatches) {
        let snippet = '';
        let label = '';
        if (hitUnit) {
          const uu = row.u[hitUnit.j];
          const start = Math.max(0, hitUnit.idx0 - 60);
          snippet = (start > 0 ? '…' : '') + uu.t.slice(start, start + 170);
          label = uu.r === 'u' ? '我' : 'DeepSeek';
        } else if (titleHit) {
          const fp = row.u.find(u => u.r === 'u');
          snippet = (fp ? fp.t : row.title).slice(0, 150);
          label = '标题';
        }
        out.push({ id: row.id, title: row.title, score, mc, titleHit, snippet, label, nt: hitTerms.size });
      }
    }
    out.sort((a, b) => b.score - a.score);
    return out;
  }
}

// ---------------- exports ----------------

export function convToMarkdown(conv, userName) {
  const L = [];
  L.push(`# ${conv.title}`);
  L.push('');
  L.push(`> ${userName} · 会话开始 ${fmtDate(conv.t0)} · 最近更新 ${fmtDate(conv.t1)}`);
  L.push('');
  const walk = (list) => {
    for (const it of list) {
      if (it.kind === 'hist') {
        L.push('');
        L.push(it.type === 'retry' ? '#### ↻ 重试生成' : '#### ⑂ 分支对话');
        L.push('');
        walk(it.items);
        L.push('');
        continue;
      }
      const who = it.r === 'u' ? `**${userName}**` : '**DeepSeek**';
      const parts = it.b || [];
      const thinks = parts.filter(x => x.k === 'think').map(x => x.c);
      const texts = parts.filter(x => x.k === 'text').map(x => x.c);
      const errs = parts.filter(x => x.k === 'err').map(x => x.c);
      const files = parts.filter(x => x.k === 'file').flatMap(x => x.f.map(fl => fl.n));
      const sres = parts.filter(x => x.k === 'srch').flatMap(x => x.r.map(rr => `- [${rr.t}](${rr.u})`));
      L.push(who + (it.t ? ` · ${fmtDate(it.t)}` : ''));
      L.push('');
      if (thinks.length) {
        L.push('<details>\n<summary>💭 深度思考过程</summary>');
        L.push('');
        for (const th of thinks) L.push(th.trim());
        L.push('');
        L.push('</details>');
      }
      if (texts.length) L.push(texts.join('\n\n'));
      if (errs.length) L.push(`> ⚠️ ${errs[0]}`);
      if (files.length) L.push(`📎 附件：${files.join('、')}`);
      if (sres.length) { L.push(''); L.push('🔗 联网检索来源：'); L.push(...sres); }
      L.push('');
    }
  };
  walk(conv.items);
  return L.join('\n');
}

function fmtDate(ms) {
  // render timestamps in the export's own +08:00 zone for stability
  if (!ms) return '-';
  const d = new Date(ms + 8 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
