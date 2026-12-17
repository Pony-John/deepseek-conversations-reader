// ds_reader — front-end application (ES module, no build step)
import { renderMarkdown } from './md.js';

/* ============================= tiny utils ============================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const fmtNum = (n) => Number(n || 0).toLocaleString('zh-CN');
const fmtWan = (n) => {
  n = Number(n || 0);
  if (n >= 1e8) return (n / 1e8).toFixed(2) + ' 亿';
  if (n >= 1e4) return (n / 1e4).toFixed(1) + ' 万';
  return String(n);
};
const pad2 = (n) => String(n).padStart(2, '0');

function fmtDate(ms, withTime = true) {
  if (!ms) return '—';
  const d = new Date(ms);
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return withTime ? `${base} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : base;
}
function timeAgo(ms) {
  if (!ms) return '';
  const diff = Date.now() - ms;
  const m = 60000, h = 3600000, day = 86400000;
  if (diff < 0) return fmtDate(ms);
  if (diff < m) return '刚刚';
  if (diff < h) return Math.floor(diff / m) + ' 分钟前';
  if (diff < day) return Math.floor(diff / h) + ' 小时前';
  if (diff < 2 * day) return '昨天';
  if (diff < 7 * day) return Math.floor(diff / day) + ' 天前';
  const d = new Date(ms);
  const now = new Date();
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return fmtDate(ms, false);
}
const debounce = (fn, wait) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), wait); }; };

async function api(path) {
  const r = await fetch(path);
  const j = await r.json().catch(() => ({ error: '响应解析失败' }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

function toast(msg) {
  const w = $('#toastWrap');
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  w.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); }, 1800);
}

/* ============================= icons ============================= */
const IC = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  close: '<path d="M18 6L6 18M6 6l12 12"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  chevD: '<path d="M6 9l6 6 6-6"/>',
  chevR: '<path d="M9 6l6 6-6 6"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  spark: '<path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z"/><path d="M19 15l.9 2.6L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.4z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18z"/>',
  paper: '<path d="M21.4 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.3M21 3v6h-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  open: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"/>',
  mark: '<path d="M4 20V4m0 16l16-5v5z"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
  trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>',
};
const ico = (name, extra = '') => `<svg class="ico ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[name] || ''}</svg>`;

function logoMark(size = 34) {
  return `<span class="logo-mark" style="width:${size}px;height:${size}px;border-radius:${Math.round(size * .28)}px">
  <svg viewBox="0 0 24 24" width="${Math.round(size * .58)}" height="${Math.round(size * .58)}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
    <path d="M12 3.5l1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8-4.8-1.7 4.8-1.7z"/>
    <path d="M19.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>
  </svg></span>`;
}

/* ============================= app state ============================= */
const S = {
  phase: 'startup',
  store: null,
  route: 'dash', // dash | chats | reader
  convId: null,
  list: { q: '', flags: new Set(), sort: 'new', count: 0, total: 0, offset: 0, done: false, loading: false, seq: 0 },
  conv: null,          // loaded conversation (server shape)
  convMap: new Map(),  // nodeId -> message item
  highlightQ: '',
  observer: null,
  searching: false,
};

/* ============================= boot / splash ============================= */
function setSplash(show, pct, text, num, err) {
  $('#splash').classList.toggle('hidden', !show);
  $('#splash-logo').innerHTML = logoMark(46);
  if (pct != null) $('#splash-fill').style.width = pct + '%';
  if (text != null) $('#splash-sub').textContent = text;
  $('#splash-num').textContent = num || '';
  const e = $('#splash-err');
  if (err) { e.textContent = err; e.classList.remove('hidden'); } else e.classList.add('hidden');
}

async function boot() {
  try {
    let st = await api('/api/status');
    if (st.phase === 'building' || st.phase === 'startup') {
      setSplash(true, 0, '首次运行正在建立本地索引（解析全部聊天记录）…', '', null);
      const poll = async () => {
        st = await api('/api/status');
        if (st.phase === 'building') {
          const p = st.progress || { done: 0, total: 1 };
          const pct = Math.min(100, Math.round((p.done / p.total) * 100));
          setSplash(true, pct, '首次运行正在建立本地索引（解析全部聊天记录）…',
            `${fmtNum(p.done)} / ${fmtNum(p.total)} 会话 · ${pct}%`, null);
          setTimeout(poll, 700);
        } else if (st.phase === 'error') {
          setSplash(true, 100, '索引建立失败', '', st.error);
        } else ready(st);
      };
      poll();
    } else if (st.phase === 'error') {
      setSplash(true, 100, '无法读取数据', '', st.error || '请检查 data 目录中的 conversations.json');
    } else ready(st);
  } catch (e) {
    setSplash(true, 0, '无法连接本地服务', '', e.message);
  }
}

function ready(st) {
  setSplash(false);
  S.store = st.store;
  $('#app').classList.remove('hidden');
  initUI(st.store);
  route();
  window.addEventListener('hashchange', route);
}

/* ============================= UI wiring ============================= */
function initUI(store) {
  const { user } = store;
  $('#brand-logo').innerHTML = logoMark(32);
  $('#brand-count').textContent = `${fmtNum(store.total.convs)} 个会话`;
  const av = $('#userAvatar');
  if (user.picture) {
    av.innerHTML = `<img src="${esc(user.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('${esc((user.name || '我').slice(0, 1))}'))">`;
  } else {
    av.textContent = (user.name || '我').slice(0, 1);
  }
  $('#userName').textContent = user.name || '我';
  $('#userName').title = `用户 ${user.id || ''}`;

  // theme
  applyTheme(localStorage.getItem('dsr-theme') || 'auto');
  $('#themeBtn').innerHTML = ico('sun');
  $('#themeBtn').addEventListener('click', () => {
    const order = ['light', 'dark'];
    const cur = document.body.classList.contains('dark') ? 'dark' : 'light';
    const next = cur === 'light' ? 'dark' : 'light';
    localStorage.setItem('dsr-theme', next);
    applyTheme(next);
  });

  // sidebar toggle (mobile)
  $('#sideClose').innerHTML = ico('close');
  $('#sideClose').addEventListener('click', () => closeSide());
  $('#backdrop').addEventListener('click', closeSide);

  // search
  const inp = $('#searchInput');
  inp.addEventListener('input', debounce(() => {
    S.list.q = inp.value.trim();
    S.list.flags = new Set();
    syncFiltersUI();
    if (S.list.q) inp.classList.add('has-q');
    else inp.classList.remove('has-q');
    $('#searchClear').classList.toggle('hidden', !S.list.q);
    loadList(true);
  }, 260));
  $('#searchClear').addEventListener('click', () => {
    inp.value = '';
    S.list.q = '';
    $('#searchClear').classList.add('hidden');
    loadList(true);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault();
      inp.focus();
    }
    if (e.key === 'Escape' && document.activeElement === inp) inp.blur();
  });

  // filters
  const defs = [
    { k: 'think', label: '深度思考', ic: 'spark' },
    { k: 'search', label: '联网检索', ic: 'globe' },
    { k: 'files', label: '附件', ic: 'paper' },
    { k: 'errors', label: '含重试', ic: 'refresh' },
  ];
  const fr = $('#filtersRow');
  fr.innerHTML = defs.map(d => `<button class="chip" data-k="${d.k}">${ico(d.ic)}${d.label}</button>`).join('');
  fr.addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    const k = b.dataset.k;
    if (S.list.flags.has(k)) S.list.flags.delete(k); else S.list.flags.add(k);
    syncFiltersUI();
    loadList(true);
  });
  // sort
  const seg = $('#sortSeg');
  seg.innerHTML = [['new', '最新'], ['old', '最早'], ['len', '最长']]
    .map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('');
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S.list.sort = b.dataset.v;
    syncFiltersUI();
    loadList(true);
  });

  // scroll pagination
  const listEl = $('#convList');
  listEl.addEventListener('scroll', () => {
    const { scrollTop, scrollHeight, clientHeight } = listEl;
    if (scrollHeight - scrollTop - clientHeight < 900) loadList(false);
  }, { passive: true });

  loadList(true);
}

function syncFiltersUI() {
  $$('#filtersRow .chip').forEach(c => c.classList.toggle('on', S.list.flags.has(c.dataset.k)));
  $$('#sortSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === S.list.sort));
  const inp = $('#searchInput');
  $('#searchClear').classList.toggle('hidden', !inp.value);
}

function closeSide() { $('#sidebar').classList.remove('open'); $('#backdrop').classList.remove('show'); }
function openSide() { $('#sidebar').classList.add('open'); $('#backdrop').classList.add('show'); }

function applyTheme(t) {
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.classList.toggle('dark', dark);
  document.body.classList.toggle('light', !dark);
  const btn = $('#themeBtn');
  if (btn) btn.innerHTML = dark ? ico('sun') : ico('moon');
}

/* ============================= highlight helpers ============================= */
function highlightTerms(text, q, asHtml = true) {
  const terms = String(q || '').split(/\s+/).filter(Boolean);
  if (!terms.length) return asHtml ? esc(text) : text;
  const re = new RegExp(`(${terms.map(t => esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return asHtml ? esc(text).replace(re, '<mark>$1</mark>') : text;
}

/* ============================= conversation list ============================= */
async function loadList(reset) {
  if (S.list.loading && !reset) return;
  const mySeq = ++S.list.seq;
  const { q, flags, sort } = S.list;
  const listEl = $('#convList');
  const emptyEl = $('#sideEmpty');

  if (reset) {
    S.list.offset = 0;
    S.list.count = 0;
    S.list.done = false;
    S.list.total = 0;
    listEl.innerHTML = '';
    if (!q && !flags.size) {
      listEl.innerHTML = '<div class="list-loading sk" style="height:70px;margin:8px"></div>';
    }
  }
  if (S.list.done && !reset) return;
  S.list.loading = true;

  const params = new URLSearchParams({ offset: S.list.offset, limit: 50 });
  if (q) params.set('q', q);
  else {
    params.set('sort', sort);
    if (flags.size) params.set('flags', [...flags].join(','));
  }
  try {
    const data = await api('/api/conversations?' + params.toString());
    if (mySeq !== S.list.seq) return; // a newer request superseded this one
    const rows = data.items || [];
    S.list.total = data.total;
    S.list.offset += rows.length;
    S.list.count += rows.length;
    S.list.done = S.list.offset >= data.total;

    if (S.list.offset === rows.length && !rows.length) { listEl.innerHTML = ''; }
    const frag = document.createDocumentFragment();
    for (const m of rows) frag.appendChild(rowEl(m, q));
    const statusEl = $('#listStatus');
    if (statusEl) statusEl.textContent = q ? `${fmtNum(data.total)} 条相关对话` : '';
    listEl.appendChild(frag);
    if (S.list.done) {
      if (!listEl.querySelector('.list-end')) {
        const end = document.createElement('div');
        end.className = 'list-end';
        end.textContent = S.list.total === 0 ? '' : '— 已显示全部 —';
        listEl.appendChild(end);
      }
    }
    updateEmptyState(emptyEl);
    if (data.total === 0) {
      // remove skeleton
      listEl.querySelector('.list-loading')?.remove();
    }
  } catch (e) {
    if (mySeq === S.list.seq) console.error(e);
  } finally {
    if (mySeq === S.list.seq) S.list.loading = false;
    listEl.querySelector('.list-loading')?.remove();
  }
}

function updateEmptyState(emptyEl) {
  const { q, flags } = S.list;
  const none = !S.list.count && S.list.done;
  emptyEl.classList.toggle('hidden', !none);
  if (none) {
    emptyEl.innerHTML = `<div class="empty-card">
      ${ico('search', 'e-ico')}
      <h3>${q ? '没有找到相关对话' : '没有符合条件的内容'}</h3>
      <p>${q ? `未找到包含 “${esc(q)}” 的聊天记录` : '换个筛选条件试试'}</p>
      <button id="emptyReset">清除搜索与筛选</button>
    </div>`;
    $('#emptyReset')?.addEventListener('click', () => {
      S.list.q = ''; S.list.flags.clear();
      $('#searchInput').value = '';
      syncFiltersUI();
      loadList(true);
    });
  }
}

function rowEl(m, q) {
  const div = document.createElement('div');
  div.className = 'conv-row';
  div.dataset.id = m.id;
  const badges = [];
  if (m.model === 'reason') badges.push(`<span class="row-badge b-reason">${ico('spark')}深度思考</span>`);
  if (m.s) badges.push(`<span class="row-badge b-search">${ico('globe')}联网</span>`);
  if (m.f) badges.push(`<span class="row-badge b-file">${ico('paper')}附件</span>`);
  if (m.r) badges.push(`<span class="row-badge">${ico('refresh')}${m.r}</span>`);
  const title = q ? highlightTerms(m.title || '(无标题)', q) : esc(m.title || '(无标题)');
  let sub = '';
  if (q && m.mc > 0) {
    const label = m.label === '我' ? '我' : 'DeepSeek';
    sub = `<span class="row-sub"><span class="who-sub" style="color:var(--text-2)">${esc(label)} · ${m.mc} 处匹配：</span>${highlightTerms(m.snippet || m.title || '', q)}</span>`;
  } else if (q) {
    sub = `<span class="row-sub">${esc(m.snippet || m.title || '').slice(0, 150)}</span>`;
  } else {
    sub = `<span class="row-sub">${esc((m.fp || m.title || '').slice(0, 120))}</span>`;
  }
  const meta = badges.length ? `<div class="row-meta">${badges.join('')}</div>` : '';
  div.innerHTML = `
    <div class="row-body">
      <div class="row-title">${title}</div>
      ${sub}
      ${meta}
    </div>
    <div class="row-time" title="${fmtDate(m.t1)}">${timeAgo(m.t1)}</div>`;
  div.addEventListener('click', () => {
    openConv(m.id, q || '');
    if (innerWidth <= 860) closeSide();
  });
  return div;
}

function markActiveRow(id) {
  $$('.conv-row').forEach(r => r.classList.toggle('active', r.dataset.id === id));
}

/* ============================= routing ============================= */
function route() {
  const h = (location.hash || '#/').replace(/^#/, '') || '/';
  if (h === '/' || h === '/dash') showDash();
  else if (h.startsWith('/c/')) {
    const id = h.slice(3).split('/')[0];
    showReader(id);
  } else showChats();
}

function topbar(title, sub, chips, actions) {
  const tb = $('#topbar');
  tb.innerHTML = `
    <button class="icon-btn menu-btn" id="tbMenu">${ico('menu')}</button>
    <div style="display:flex;flex-direction:column;min-width:0;flex:1">
      <div class="tb-title">${title}</div>
      ${sub ? `<div class="tb-sub">${sub}</div>` : ''}
    </div>
    ${chips ? `<div class="tb-chips">${chips}</div>` : ''}
    <div class="tb-spacer"></div>
    ${actions || ''}`;
  const menu = $('#tbMenu');
  if (menu) menu.addEventListener('click', openSide);
}

/* ---------- dashboard ---------- */
async function showDash() {
  S.route = 'dash';
  topbar('数据概览', '你的全部 DeepSeek 聊天记录统计');
  const c = $('#content');
  c.innerHTML = '<div class="dash" id="dashRoot"></div>';
  const root = $('#dashRoot');
  root.innerHTML = `<div class="dash-hero"><div><h2>数据概览</h2><p>正在汇总…</p></div></div>
    <div class="hero-cards" style="grid-template-columns:repeat(4,1fr)">
      ${Array(4).fill('<div class="hero-card sk" style="height:96px"></div>').join('')}</div>
    <div class="sk" style="height:220px;border-radius:18px"></div>`;
  try {
    const st = await api('/api/stats');
    renderDash(root, st);
  } catch (e) {
    root.innerHTML = `<div class="err-note">${ico('alert')} ${esc(e.message)}</div>`;
  }
}

function renderDash(root, st) {
  const t = st.totals;
  const convChars = t.userChars + t.aiChars;
  const cards = [
    { cls: 'acc', label: '会话总数', val: fmtNum(t.convs), sub: '全部聊天主题' },
    { cls: 'blue', label: '消息总数', val: fmtNum(t.msgs), sub: `平均每会话 ${(t.msgs / Math.max(1, t.convs)).toFixed(1)} 条` },
    { cls: 'green', label: '对话文字量', val: fmtWan(convChars), small: '字', sub: `用户 ${fmtWan(t.userChars)} · DeepSeek ${fmtWan(t.aiChars)}` },
    { cls: 'amber', label: '深度思考过程', val: fmtWan(t.thinkChars), small: '字', sub: `${st.models.reason || 0} 个会话使用推理模式` },
  ];
  const hero = cards.map(c => `
    <div class="hero-card ${c.cls}">
      <div class="hc-label">${c.label}</div>
      <div class="hc-value">${c.val}${c.small ? `<small>${c.small}</small>` : ''}</div>
      <div class="hc-sub">${c.sub}</div>
    </div>`).join('');
  const months = st.byMonth;
  const last12 = months.slice(-14);
  const maxC = Math.max(1, ...last12.map(m => m.c));
  const maxCh = Math.max(1, ...months.map(m => m.ch));
  const yrRange = months.length ? `${months[0].k} ~ ${months[months.length - 1].k}` : '—';
  root.innerHTML = `
    <div class="dash-hero">
      <div><h2>数据概览</h2>
      <p>${yrRange} · 导出数据来自 data/conversations.json · 本地只读，不会上传任何内容</p></div>
    </div>
    <div class="hero-cards">${hero}</div>

    <div class="grid-2">
      <div class="panel">
        <div class="panel-head"><h3>每月新建会话</h3><span class="ph-note">按会话开始时间</span></div>
        <div class="panel-body">${barsHtml(last12, m => m.c, maxC, true)}<div class="chart-note">近 ${last12.length} 个月，峰值 ${Math.max(...last12.map(m => m.c))} 个会话</div></div>
      </div>
      <div class="panel">
        <div class="panel-head"><h3>每月对话量</h3><span class="ph-note">按字符计（万）</span></div>
        <div class="panel-body">${barsHtml(months, m => Math.round(m.ch / 10000), Math.max(1, Math.round(maxCh / 10000)), false)}<div class="chart-note">累计约 ${fmtWan(st.convChars)} 字（不含思考过程）</div></div>
      </div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <div class="panel-head"><h3>模型使用</h3><span class="ph-note">按会话数</span></div>
        <div class="panel-body">
          <div class="donut-wrap">
            ${donut(st.models)}
            <div class="legend">
              <div class="legend-item"><span class="dot" style="background:#e8930c"></span>深度思考模式 <b>${fmtNum(st.models.reason || 0)}</b></div>
              <div class="legend-item"><span class="dot" style="background:#4d6bfe"></span>普通对话模式 <b>${fmtNum(st.models.chat || 0)}</b></div>
              <div class="legend-item"><span class="dot" style="background:var(--border-2)"></span>其他 <b>${fmtNum(st.models.null || 0)}</b></div>
            </div>
          </div>
        </div>
      </div>
      <div class="panel">
        <div class="panel-head"><h3>内容构成</h3><span class="ph-note">包含这些元素的会话</span></div>
        <div class="panel-body">
          <div class="flag-strip">
            <div class="flag-chip">${ico('spark')}深度思考 <b>${fmtNum(st.flags.think)}</b></div>
            <div class="flag-chip">${ico('globe')}联网检索 <b>${fmtNum(st.flags.search)}</b></div>
            <div class="flag-chip">${ico('paper')}上传附件 <b>${fmtNum(st.flags.files)}</b></div>
            <div class="flag-chip">${ico('refresh')}含重试/分支 <b>${fmtNum(st.flags.retry)}</b></div>
          </div>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>最长的对话 Top 12</h3><span class="ph-note">按总字数排序，点击查看</span></div>
      <div class="panel-body">
        <div class="hbars">${st.top.map((m, i) => hbarHtml(m, i, Math.max(...st.top.map(x => x.ch))))}</div>
      </div>
    </div>`;
  $$('#dashRoot .hbars .hbar').forEach((elx) => {
    elx.addEventListener('click', () => openConv(elx.dataset.id, ''));
  });
}

function barsHtml(arr, get, max, monthsTicks = true) {
  if (!arr.length) return '<div class="chart-note">暂无数据</div>';
  const cols = arr.map(m => {
    const v = get(m);
    const pct = Math.max(1.5, (v / max) * 100);
    return `<div class="bar-col" title="${m.k}：${v}">
      <div class="bar" style="height:${pct}%" data-v="${fmtNum(v)}"></div>
      <div class="b-label">${m.k.slice(5)}月</div></div>`;
  }).join('');
  return `<div class="bars">${cols}</div>`;
}
function donut(models) {
  const reason = models.reason || 0, chat = models.chat || 0, other = models.null || 0;
  const total = reason + chat + other;
  if (!total) return '';
  const R = 40, C = 2 * Math.PI * R;
  const frac = (v) => (v / total) * C;
  const seg = (v, color, off) => {
    if (!v) return '';
    const len = frac(v);
    return `<circle r="${R}" cx="60" cy="60" fill="none" stroke="${color}" stroke-width="16"
      stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}"/>`;
  };
  return `<div style="position:relative;width:132px;height:132px;flex:none">
    <svg width="132" height="132" viewBox="0 0 120 120" style="transform:rotate(-90deg)">
      <circle r="${R}" cx="60" cy="60" fill="none" stroke="var(--panel-2)" stroke-width="16"/>
      ${seg(reason, '#e8930c', 0)}${seg(chat, '#4d6bfe', frac(reason))}${seg(other, 'var(--border-2)', frac(reason) + frac(chat))}
    </svg>
    <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none">
      <span style="font-size:21px;font-weight:750;line-height:1.1;font-variant-numeric:tabular-nums">${fmtNum(total)}</span>
      <span style="font-size:11px;color:var(--text-3)">个会话</span>
    </div>
  </div>`;
}
function hbarHtml(m, idx, max) {
  const pct = Math.max(2, (m.ch / max) * 100);
  return `<div class="hbar" data-id="${esc(m.id)}">
    <div class="hb-top"><span class="hb-name">${idx + 1}. ${esc(m.title)}</span><span class="hb-val">${fmtWan(m.ch)} 字 · ${fmtNum(m.n)} 条</span></div>
    <div class="hb-track"><div class="hb-fill" style="width:${pct}%"></div></div>
  </div>`;
}

/* ---------- chats empty-state view ---------- */
function showChats() {
  S.route = 'chats';
  topbar('浏览记录', '从左侧选择一段对话开始阅读');
  const c = $('#content');
  c.innerHTML = `<div class="dash" style="max-width:640px;text-align:center">
    <div style="margin:9vh auto 0;max-width:420px">
      ${logoMark(54)}
      <h2 style="margin:18px 0 6px">你的聊天档案馆</h2>
      <p style="color:var(--text-2);font-size:14px;margin:0 auto 26px;line-height:1.8">完整保留每一次与 DeepSeek 的对话，支持全文搜索、深度思考回顾与一键导出。</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        <button class="btn primary" id="toDash">${ico('grid')}查看数据概览</button>
        <button class="btn" id="toRandom">${ico('spark')}看一条随机记录</button>
      </div>
      <p class="chart-note" style="margin-top:26px">本地运行 · 数据不会离开你的设备</p>
    </div></div>`;
  $('#toDash').addEventListener('click', () => location.hash = '#/');
  $('#toRandom').addEventListener('click', async () => {
    try {
      const total = (S.store && S.store.total && S.store.total.convs) || 0;
      const off = total > 0 ? Math.floor(Math.random() * total) : 0;
      const d = await api(`/api/conversations?offset=${Math.max(0, off - 1)}&limit=1`);
      if (d.items[0]) openConv(d.items[0].id, '');
      else toast('暂无可打开的会话');
    } catch (e) { toast('打开失败'); }
  });
}

/* ============================= reader ============================= */
function openConv(id, q) {
  S.highlightQ = q || '';
  location.hash = '#/c/' + id;
  // if already on this conversation, still re-scroll/highlight handled by route guard
  if (S.convId === id && S.route === 'reader' && q) {
    highlightInReader(q);
  }
}

async function showReader(id) {
  S.route = 'reader';
  S.convId = id;
  const c = $('#content');
  c.scrollTop = 0;
  c.innerHTML = '<div class="reader"><div class="sk" style="height:120px;border-radius:16px"></div><div class="sk" style="height:300px;border-radius:16px;margin-top:14px"></div></div>';
  topbar('加载对话…', '', '', '');
  try {
    const conv = await api('/api/conversation/' + encodeURIComponent(id));
    S.conv = conv;
    renderReader(conv);
  } catch (e) {
    topbar('无法打开', '', '', '');
    c.innerHTML = `<div class="reader"><div class="err-note">${ico('alert')} ${esc(e.message)}</div></div>`;
  }
}

function renderReader(conv) {
  S.convMap.clear();
  const st = conv.stats || {};
  const chips = [];
  chips.push(`<span class="mini-chip">${fmtNum(st.messages)} 条消息</span>`);
  if (st.model === 'reason') chips.push(`<span class="mini-chip" style="color:var(--amber)">${ico('spark')}深度思考</span>`);
  if (st.hasSearch) chips.push(`<span class="mini-chip" style="color:var(--green)">${ico('globe')}联网</span>`);
  if (st.hasFiles) chips.push(`<span class="mini-chip">${ico('paper')}附件</span>`);
  if (st.retries || st.forks) chips.push(`<span class="mini-chip">${ico('refresh')}${st.retries + st.forks} 处历史</span>`);
  if (st.errors) chips.push(`<span class="mini-chip">⚠ ${st.errors} 次失败</span>`);

  const actions = `
    <button class="icon-btn" id="tocBtn" title="对话大纲">${ico('list')}</button>
    <div class="drop-btn">
      <button class="btn" id="moreBtn">${ico('chevD')}更多</button>
      <div class="drop-menu" id="moreMenu">
        <button class="drop-item" data-act="md">${ico('mark')}导出 Markdown</button>
        <button class="drop-item" data-act="html">${ico('doc')}导出 HTML 网页</button>
        <button class="drop-item" data-act="copy">${ico('copy')}复制全文（Markdown）</button>
        <div class="drop-sep"></div>
        <button class="drop-item" data-act="top">${ico('send')}回到开头</button>
      </div>
    </div>`;
  topbar(esc(conv.title || '(无标题)'), `${fmtDate(conv.t0)} ~ ${fmtDate(conv.t1)}`, chips.join(''), actions);

  const c = $('#content');
  c.innerHTML = `<div class="reader" id="readerRoot"></div>`;
  const root = $('#readerRoot');
  const reasonNote = conv.stats && conv.stats.model === 'reason'
    ? `<span class="mini-chip">思考过程 ${fmtWan(conv.stats.thinkChars || 0)} 字</span>` : '';
  root.innerHTML = `
    <div class="reader-meta">
      <span class="mini-chip">${ico('clock')}创建于 ${fmtDate(conv.t0)}</span>
      <span class="mini-chip">更新于 ${timeAgo(conv.t1)}</span>
      ${reasonNote}
    </div>
    <div class="transcript" id="transcript"></div>`;
  const tEl = $('#transcript');
  const frag = document.createDocumentFragment();
  let lastTs = 0;
  walkItems(conv.items, frag, (it) => {
    // separation divider when a long silence separates messages
    if (it.t && lastTs && it.t - lastTs > 15 * 60000) {
      const sep = document.createElement('div');
      sep.className = 'turn-sep';
      const tm = document.createElement('time');
      tm.textContent = fmtDate(it.t);
      sep.appendChild(tm);
      frag.appendChild(sep);
    }
    if (it.t) lastTs = it.t;
  });
  tEl.appendChild(frag);
  markActiveRow(conv.id);

  // events
  $('#tocBtn').addEventListener('click', toggleToc(conv));
  const mb = $('#moreBtn');
  const mm = $('#moreMenu');
  mb.addEventListener('click', (e) => { e.stopPropagation(); mm.classList.toggle('open'); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.drop-btn')) mm?.classList.remove('open'); });
  mm.addEventListener('click', (e) => {
    const it = e.target.closest('[data-act]');
    if (!it) return;
    const act = it.dataset.act;
    mm.classList.remove('open');
    if (act === 'md' || act === 'html') downloadExport(conv.id, act);
    else if (act === 'copy') copyConvMd(conv);
    else if (act === 'top') { $('#content').scrollTo({ top: 0, behavior: 'smooth' }); }
  });

  if (S.highlightQ) setTimeout(() => highlightInReader(S.highlightQ), 60);
}

// Walk the transcript items, creating DOM fragments; register map nodeId -> message element
function walkItems(items, frag, beforeItem) {
  for (const it of items) {
    if (it.kind === 'hist') {
      const g = document.createElement('div');
      g.className = 'hist-group';
      const head = document.createElement('button');
      head.className = 'hist-head';
      const who = it.type === 'retry' ? '历史重试' : '分支对话';
      const cnt = countMsgs(it.items);
      head.innerHTML = `${ico('refresh')}<span>${who}（${cnt} 条消息，默认折叠）</span><span class="chev" style="margin-left:auto">${ico('chevR')}</span>`;
      const body = document.createElement('div');
      body.className = 'hist-body';
      const inner = document.createDocumentFragment();
      let lastTs2 = 0;
      walkItems(it.items, inner, (subIt) => {
        if (subIt.t && lastTs2 && subIt.t - lastTs2 > 20 * 60000) {
          const sep = document.createElement('div');
          sep.className = 'turn-sep';
          sep.innerHTML = `<time>${fmtDate(subIt.t)}</time>`;
          inner.appendChild(sep);
        }
        if (subIt.t) lastTs2 = subIt.t;
      });
      body.appendChild(inner);
      head.addEventListener('click', () => g.classList.toggle('open'));
      g.appendChild(head);
      g.appendChild(body);
      frag.appendChild(g);
      continue;
    }
    if (beforeItem) beforeItem(it);
    frag.appendChild(msgEl(it));
  }
}

function countMsgs(items) {
  let n = 0;
  for (const it of items) if (it.kind === 'item') n++; else if (it.kind === 'hist') n += countMsgs(it.items);
  return n;
}

function msgEl(it) {
  const wrap = document.createElement('div');
  wrap.className = `msg ${it.r === 'u' ? 'usr' : 'ai'}`;
  wrap.dataset.nid = it.id;

  const body = document.createElement('div');
  body.className = 'msg-body';

  // meta header
  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  const who = it.r === 'u' ? (S.store ? S.store.user.name : '我') : 'DeepSeek';
  const tag = it.r === 'a'
    ? `<span class="model-tag ${it.m === 'chat' ? 'chat-m' : ''}">${it.m === 'reason' ? '深度思考' : (it.m === 'chat' ? 'DeepSeek' : 'DeepSeek')}</span>`
    : '';
  meta.innerHTML = `<span class="who">${esc(who)}</span>${tag}<time class="msg-time" datetime="${new Date(it.t).toISOString()}">${fmtDate(it.t)}</time>
    <span class="msg-ops">${it.r === 'a' || it.r === 'u' ? `<button class="icon-btn" data-op="copy" title="复制全文">${ico('copy')}</button>` : ''}</span>`;
  const t = meta.querySelector('.msg-time');
  if (t) t.title = fmtDate(it.t);

  body.appendChild(meta);

  // avatar
  const av = document.createElement('div');
  av.className = `msg-avatar ${it.r === 'u' ? 'usr-av' : ''}`;
  if (it.r === 'a') {
    av.style.background = 'linear-gradient(135deg,#5b7cff,#3d5af1)';
    av.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round">
      <path d="M12 3.5l1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8-4.8-1.7 4.8-1.7z"/>
      <path d="M19.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>`;
  } else {
    const u = S.store && S.store.user;
    if (u && u.picture) {
      av.innerHTML = `<img src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('${esc((u.name || '我').slice(0, 1))}'))">`;
    } else {
      av.textContent = (u ? u.name : '我').slice(0, 1);
    }
  }

  if (it.r === 'u') {
    // user bubble content
    const bubble = document.createElement('div');
    bubble.className = 'usr-bubble';
    const holder = document.createElement('div');
    holder.className = 'md';
    partsInto(it, holder);
    bubble.appendChild(holder);
    body.appendChild(bubble);
    wrap.appendChild(body);
    wrap.appendChild(av);
  } else {
    const card = document.createElement('div');
    card.className = 'ai-card';
    card.style.width = '100%';
    const holder = document.createElement('div');
    holder.className = 'md';
    partsInto(it, holder);
    card.appendChild(holder);
    body.appendChild(card);
    wrap.appendChild(av);
    wrap.appendChild(body);
  }

  S.convMap.set(it.id, wrap);

  // copy message text
  const copyBtn = meta.querySelector('[data-op="copy"]');
  if (copyBtn) {
    copyBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const text = collectMsgText(it);
      await copyText(text);
    });
  }
  return wrap;
}

function partsInto(it, holder) {
  for (const b of (it.b || [])) {
    if (b.k === 'text') {
      holder.appendChild(textChunked(b.c));
    } else if (b.k === 'think') {
      holder.appendChild(thinkPanel(b));
    } else if (b.k === 'err') {
      const e = document.createElement('div');
      e.className = 'err-note';
      e.innerHTML = `${ico('alert')}<span>${esc(b.c)}</span>`;
      holder.appendChild(e);
    } else if (b.k === 'file') {
      const strip = document.createElement('div');
      strip.className = 'tool-strip';
      strip.innerHTML = b.f.map(f => `<span class="file-chip">${ico('paper')}<span>${esc(f.n)}</span>${f.s ? `<span class="fsz">${fmtSize(f.s)}</span>` : ''}</span>`).join('');
      holder.appendChild(strip);
    } else if (b.k === 'srch') {
      holder.appendChild(srchPanel(b));
    } else if (b.k === 'tool') {
      const strip = document.createElement('div');
      strip.className = 'tool-strip';
      strip.innerHTML = `<span class="tool-chip">${ico(b.x === 'open' ? 'open' : 'search')}${b.x === 'open' ? '已打开网页' : '已调用查找工具'}</span>`;
      holder.appendChild(strip);
    } else if (b.k === 'empty') {
      const n = document.createElement('div');
      n.className = 'empty-note';
      n.textContent = '（此条回复没有内容）';
      holder.appendChild(n);
    }
  }
  if (!(it.b || []).length) {
    const n = document.createElement('div');
    n.className = 'empty-note';
    n.textContent = '（无内容）';
    holder.appendChild(n);
  }
}

function fmtSize(s) {
  if (!s) return '';
  if (s > 1048576) return (s / 1048576).toFixed(1) + ' MB';
  return Math.max(1, Math.round(s / 1024)) + ' KB';
}

/* ---------- blocks ---------- */
function thinkPanel(b) {
  const box = document.createElement('div');
  box.className = 'think';
  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'think-head';
  head.innerHTML = `${ico('spark')}<span>深度思考过程</span><span style="color:inherit;opacity:.65;font-weight:500">${fmtWan(b.c.length)} 字</span><span class="chev">${ico('chevD')}</span>`;
  const body = document.createElement('div');
  body.className = 'think-body';
  if (b.c.length > 120000) {
    body.appendChild(textChunked(b.c));
  } else {
    body.innerHTML = `<div class="md">${renderMarkdown(b.c)}</div>`;
  }
  head.addEventListener('click', () => box.classList.toggle('open'));
  box.appendChild(head);
  box.appendChild(body);
  return box;
}

function srchPanel(b) {
  const box = document.createElement('div');
  box.className = 'srch-box';
  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'srch-head';
  head.innerHTML = `${ico('globe')}<span>联网检索 · ${b.r.length} 条来源</span><span class="chev">${ico('chevD')}</span>`;
  const body = document.createElement('div');
  body.className = 'srch-body';
  body.innerHTML = `<ul class="srch-list">${b.r.map(r => `<li><a href="${esc(r.u)}" target="_blank" rel="noopener noreferrer">${esc(r.t || r.u)}</a><span class="surl">${esc(r.u)}</span></li>`).join('')}</ul>`;
  head.addEventListener('click', () => box.classList.toggle('open'));
  box.appendChild(head);
  box.appendChild(body);
  return box;
}

const CHUNK_TARGET = 30000; // chars per progressive chunk group

function textChunked(full) {
  const holder = document.createElement('div');
  if (full.length <= CHUNK_TARGET * 2.2) {
    holder.innerHTML = renderMarkdown(full);
    return holder;
  }
  const chunks = chunkLong(full, CHUNK_TARGET);
  const view = document.createElement('div');
  view.className = 'md';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'longmore';
  btn.textContent = '内容较长，继续加载';
  let shown = 0;
  const countRest = (_chunks, from) => _chunks.slice(from).join('').length;
  const showNext = (n) => {
    if (shown < chunks.length) {
      const html = chunks.slice(shown, shown + n).join('\n\n');
      view.insertAdjacentHTML('beforeend', renderMarkdown(html));
      shown = Math.min(chunks.length, shown + n);
    }
    if (shown < chunks.length) {
      btn.textContent = `继续加载（剩余 ${chunks.length - shown} 段 · 约 ${fmtWan(countRest(chunks, shown))} 字）`;
      btn.classList.remove('loading');
    } else {
      btn.remove();
      if (holder._io) holder._io.disconnect();
    }
  };
  btn.addEventListener('click', () => { btn.classList.add('loading'); setTimeout(() => showNext(3), 20); });
  holder.appendChild(view);
  holder.appendChild(btn);
  showNext(2);
  if (btn.isConnected && shown < chunks.length && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => {
      if (es[0].isIntersecting && btn.isConnected) {
        io.disconnect();
        showNext(3);
      }
    }, { rootMargin: '900px' });
    io.observe(btn);
    holder._io = io;
  }
  return holder;
}

// fence-aware chunking of very long text at paragraph boundaries
function chunkLong(text, target) {
  const lines = text.split('\n');
  const chunks = [];
  let buf = [];
  let bufLen = 0;
  let inFence = false;
  const flush = (force) => {
    if (!buf.length) return;
    if (!force && bufLen < target) return;
    chunks.push(buf.join('\n'));
    buf = [];
    bufLen = 0;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fenceMark = l.match(/^\s*(```|~~~)/);
    if (fenceMark) inFence = !inFence;
    buf.push(l);
    bufLen += l.length + 1;
    if (!inFence && bufLen >= target && l.trim() === '') flush(true);
    if (!inFence && bufLen >= target * 2.2) flush(true);
  }
  flush(true);
  return chunks.filter(c => c.trim());
}

/* ---------- reader helpers ---------- */
function collectMsgText(it) {
  const out = [];
  const push = (list) => {
    for (const x of list) {
      if (x.k === 'text') out.push(x.c);
      else if (x.k === 'think') out.push('【思考】\n' + x.c);
      else if (x.k === 'err') out.push(x.c);
    }
  };
  if (it.kind === 'hist') it.items.forEach(push);
  else push(it.b);
  return out.join('\n\n');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('已复制'); } catch { toast('复制失败'); }
    ta.remove();
  }
}

function downloadExport(id, fmt) {
  const a = document.createElement('a');
  a.href = `/api/export/${encodeURIComponent(id)}?fmt=${fmt}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function copyConvMd(conv) {
  try {
    const r = await fetch(`/api/export/${encodeURIComponent(conv.id)}?fmt=md`);
    const txt = await r.text();
    await copyText(txt.replace(/^\uFEFF/, ''));
  } catch { toast('复制失败'); }
}

/* ---------- toc drawer ---------- */
function toggleToc(conv) {
  return () => {
    let panel = $('#tocPanel');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'toc-panel';
      panel.id = 'tocPanel';
      panel.innerHTML = `<div class="toc-head"><h3>对话大纲</h3><button class="icon-btn" id="tocClose">${ico('close')}</button></div>
        <div class="toc-list" id="tocList"></div>`;
      document.body.appendChild(panel);
      const build = () => {
        const list = $('#tocList');
        const items = [];
        const walk = (arr, depth, tag) => {
          for (const it of arr) {
            if (it.kind === 'hist') { walk(it.items, depth + 1, it.type === 'retry' ? '重试' : '分支'); continue; }
            const texts = (it.b || []).filter(x => x.k === 'text').map(x => x.c).join(' ');
            if (it.r === 'u' && texts.trim()) {
              items.push({ id: it.id, t: it.t, txt: texts, tag: tag || '' });
            }
          }
        };
        walk(conv.items, 0, '');
        list.innerHTML = items.length
          ? items.map(x => `<div class="toc-item" data-nid="${esc(x.id)}">
              <span class="t-role">${x.tag ? esc(x.tag) : '问'}</span>
              <span class="t-txt">${esc(x.txt.slice(0, 160))}</span>
              <span class="t-time">${timeAgo(x.t)}</span></div>`).join('')
          : '<div class="toc-empty">这个会话没有可见的用户提问</div>';
        list.querySelectorAll('.toc-item').forEach(elx => elx.addEventListener('click', () => {
          const target = S.convMap.get(elx.dataset.nid);
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            flash(target);
            // expand any ancestor hist group
            let p = target.parentElement;
            while (p) { if (p.classList && p.classList.contains('hist-group')) p.classList.add('open'); p = p.parentElement; }
          }
          panel.classList.remove('open');
        }));
      };
      build();
      $('#tocClose').addEventListener('click', () => panel.classList.remove('open'));
    }
    panel.classList.toggle('open');
  };
}

function flash(target) {
  target.style.transition = 'background .6s';
  target.style.background = 'color-mix(in srgb, var(--accent) 14%, transparent)';
  setTimeout(() => { target.style.background = ''; }, 900);
}

function highlightInReader(q) {
  // scroll to the first message containing the query and flash it
  const terms = q.split(/\s+/).filter(Boolean);
  if (!terms.length) return;
  for (const [nid, elNode] of S.convMap) {
    const txt = elNode.textContent || '';
    if (terms.every(t => txt.toLowerCase().includes(t.toLowerCase()))) {
      elNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
      flash(elNode);
      return;
    }
  }
  toast('未在此对话中找到匹配内容');
}

/* ============================= code copy delegation ============================= */
document.addEventListener('click', (e) => {
  const cb = e.target.closest('.cb-copy');
  if (cb) {
    const code = cb.closest('.codeblock')?.querySelector('pre code');
    if (code) copyText(code.textContent.replace(/\n$/, ''));
  }
});

/* ============================= start ============================= */
applyTheme(localStorage.getItem('dsr-theme') || 'auto');
boot();
