// ds_reader — minimal, safe Markdown renderer (browser + Node shared).
// Supports: headings, fenced code (+copy), inline code, links, images (with
// offline placeholder), bold/italic/strike, blockquote, nested lists, task
// lists, tables, hr, paragraphs with soft line breaks.
export const DS_MEDIA_PLACEHOLDER = '__DS_MEDIA_PLACEHOLDER__';

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ---- inline formatting (input must already be HTML-escaped) ----
function inline(src) {
  let s = src;
  const codes = [];
  // protect inline code spans
  s = s.replace(/`([^`\n]+)`/g, (m, c) => {
    codes.push(`<code>${c}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  // images ![alt](src)
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, alt, srcUrl) => {
    let url = srcUrl.trim();
    if (/^media\//.test(url) || !/^https?:\/\//i.test(url)) {
      return `<span class="md-img-missing" title="导出文件中不含图片文件"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg><span>图片：${escapeHtml(alt || '（未提供说明）')}</span></span>`;
    }
    return `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'md-img-missing',textContent:'图片无法加载：${escapeHtml(url)}'}))">`;
  });
  // links
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
    const url = u.trim();
    return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  });
  // bold / strike / italic
  s = s.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~]+?)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_])_([^_\n]+?)_(?!_)/g, '$1<em>$2</em>');
  // restore code
  s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => codes[Number(i)]);
  return s;
}

// ---- block parser ----
const FENCE_RE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;
const HEAD_RE = /^(#{1,6})\s+(.*)$/;
const HR_RE = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE_RE = /^\s*>\s?/;
const UL_RE = /^(\s*)([-*+])\s+(.*)$/;
const OL_RE = /^(\s*)(\d+)[.)]\s+(.*)$/;
const TASK_RE = /^\s*\[( |x|X)\]\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?[\s:|-]+\|[\s:|-]*$/;

export function renderMarkdown(src, opts = {}) {
  const breaks = opts.breaks !== false;
  const text = String(src || '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
  const lines = text.split('\n');
  const out = [];
  let i = 0;

  const pushInline = (s) => { out.push(inline(s)); };

  while (i < lines.length) {
    let line = lines[i];
    const trimmed = line.trim();

    // fenced code
    const fence = line.match(FENCE_RE);
    if (fence) {
      const ch = fence[1][0];
      const lang = fence[2] || '';
      const buf = [];
      i++;
      while (i < lines.length) {
        const l = lines[i].trim();
        if (l === ch.repeat(3) || l === ch.repeat(3) + ' ') break;
        buf.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      const codeHtml = escapeHtml(buf.join('\n'));
      out.push(`<div class="codeblock"><div class="codeblock-head"><span class="cb-lang">${escapeHtml(lang || 'text')}</span><button type="button" class="cb-copy" data-copy="1">复制</button></div><pre><code>${codeHtml}</code></pre></div>`);
      continue;
    }

    // heading
    const h = line.match(HEAD_RE);
    if (h) {
      const n = Math.min(h[1].length, 6);
      out.push(`<h${n}>${inline(h[2])}</h${n}>`);
      i++;
      continue;
    }
    if (HR_RE.test(line) && trimmed.length <= 12) { out.push('<hr>'); i++; continue; }

    // blockquote
    if (QUOTE_RE.test(line)) {
      const buf = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        buf.push(lines[i].replace(QUOTE_RE, ''));
        i++;
      }
      out.push(`<blockquote>${renderMarkdown(buf.join('\n'), { breaks, compact: true })}</blockquote>`);
      continue;
    }

    // table
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      const head = line.split('|').map(s => s.trim()).filter((s, idx, arr) => !(idx === 0 && s === '') && !(idx === arr.length - 1 && s === ''));
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(lines[i].split('|').map(s => s.trim()).filter((s, idx, arr) => !(idx === 0 && s === '') && !(idx === arr.length - 1 && s === '')));
        i++;
      }
      let htmlT = '<div class="md-table-wrap"><table><thead><tr>';
      for (const c of head) htmlT += `<th>${inline(c)}</th>`;
      htmlT += '</tr></thead><tbody>';
      for (const r of rows) {
        htmlT += '<tr>';
        for (let c = 0; c < head.length; c++) htmlT += `<td>${inline(r[c] || '')}</td>`;
        htmlT += '</tr>';
      }
      htmlT += '</tbody></table></div>';
      out.push(htmlT);
      continue;
    }

    // lists
    const listStart = line.match(UL_RE) || line.match(OL_RE);
    if (listStart) {
      const rootO = !!line.match(OL_RE);
      const rootInd = Math.floor((line.match(/^\s*/)[0] || '').length / 2);
      const blocks = [];
      let j = i;
      while (j < lines.length) {
        const l = lines[j];
        if (!l.trim()) break;
        const mU2 = l.match(UL_RE);
        const mO2 = l.match(OL_RE);
        const m2 = mU2 || mO2;
        if (m2) {
          const o2 = !!mO2;
          const ind2 = Math.floor((m2[1] || '').length / 2);
          // a different list kind at the root level starts a brand-new list
          if (o2 !== rootO && ind2 <= rootInd) break;
          blocks.push(l);
          j++;
          continue;
        }
        if (j > i && (HEAD_RE.test(l) || FENCE_RE.test(l) || HR_RE.test(l) || QUOTE_RE.test(l))) break;
        if (j > i && !/^\s/.test(l)) {
          blocks.push('\u0001' + l); // soft continuation of previous item
          j++; continue;
        }
        blocks.push(l);
        j++;
      }
      i = j;
      out.push(renderList(blocks));
      continue;
    }

    // blank
    if (!line.trim()) { i++; continue; }

    // paragraph: gather until blank or block-level start
    const para = [];
    const paraStart = i;
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) break;
      // only subsequent lines can open a new block; the first line was already
      // checked by the dispatch above (a long "----"-run is a plain paragraph)
      if (i > paraStart && (HEAD_RE.test(l) || FENCE_RE.test(l) || HR_RE.test(l) || QUOTE_RE.test(l) || UL_RE.test(l) || OL_RE.test(l))) break;
      if (i > paraStart && l.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) break;
      para.push(l.trim());
      i++;
    }
    const joined = breaks ? para.join('<br>') : para.join(' ');
    if (joined) out.push(`<p>${inline(joined)}</p>`);
  }
  return out.join('\n');
}

function renderList(blocks) {
  // Build nested <ul>/<ol> from indentation (2 spaces = one level).
  const items = []; // {indent, ordered, html}
  let last = null;
  for (let raw of blocks) {
    const cont = raw.startsWith('\u0001');
    if (cont) raw = raw.slice(1);
    const mU = raw.match(UL_RE);
    const mO = raw.match(OL_RE);
    const m = mU || mO;
    if (m && !cont) {
      let content = m[3];
      const task = content.match(TASK_RE);
      let htmlT;
      if (task) {
        const checked = task[1].toLowerCase() === 'x';
        htmlT = `<label class="md-task ${checked ? 'done' : ''}"><input type="checkbox" disabled ${checked ? 'checked' : ''}><span>${inline(task[2])}</span></label>`;
      } else {
        htmlT = inline(content);
      }
      last = { indent: Math.floor((m[1] || '').length / 2), ordered: !!mO, html: htmlT };
      items.push(last);
    } else if (last) {
      last.html += '<br>' + inline(raw.trim()); // continuation of previous item
    }
  }
  const build = (list) => {
    const outL = [];
    let i = 0;
    while (i < list.length) {
      const it = list[i];
      const children = [];
      let j = i + 1;
      while (j < list.length && list[j].indent > it.indent) { children.push(list[j]); j++; }
      outL.push({ it, children });
      i = j;
    }
    if (!list.length) return '';
    const tag = list[0].ordered ? 'ol' : 'ul';
    let h = `<${tag}>`;
    for (const { it, children } of outL) {
      h += '<li>' + it.html;
      if (children.length) h += build(children);
      h += '</li>';
    }
    h += `</${tag}>`;
    return h;
  };
  return build(items);
}

export default renderMarkdown;
