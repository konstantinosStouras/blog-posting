// Small shared helpers. No framework: every view is a template string rendered into #app.
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const slugify = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'post';
// A post's organisation field holds one or more names separated by commas or
// semicolons ("Ryanair, Aer Lingus"): the names, trimmed, in order, without repeats.
export const orgList = s => { const seen = new Set(); return String(s || '').split(/[,;]/).map(o => o.trim()).filter(o => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase())); };
// The same names as a phrase for prose: "Ryanair", "Ryanair and Aer Lingus", "A, B and C".
export const orgPhrase = s => { const l = orgList(s); return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]; };
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
export const fmtDate = t => t ? new Date(t).toLocaleDateString('en-IE', {day: 'numeric', month: 'long', year: 'numeric'}) : '';
export const fmtDateTime = t => t ? new Date(t).toLocaleString('en-IE', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : '';
// The academic year runs 1 September to 31 August, written 2026/27. Posts are stamped with the year they were published in.
export const academicYearOf = t => { const d = new Date(t || Date.now()), y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1; return `${y}/${String(y + 1).slice(2)}`; };
export const monthKey = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
export const monthName = k => new Date(k + '-01T00:00:00').toLocaleDateString('en-IE', {month: 'long', year: 'numeric'});
// A LinkedIn profile address in its canonical form. Accepts the full address, "linkedin.com/in/name",
// "in/name" or the bare handle; '' when empty; null when it points somewhere other than a LinkedIn profile.
export function linkedinUrl(v) {
  const s = String(v ?? '').trim(); if (!s) return '';
  const m = s.match(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([^\/?#\s]+)\/?(?:[?#].*)?$/i) || s.match(/^(?:in\/)?([^\/?#\s.@:]+)\/?$/);
  return m ? 'https://www.linkedin.com/in/' + m[1] : null;
}
// The first path segment of every named page. A blog lives at /<url-name>, so a blog may not take one of these.
export const RESERVED_URL_NAMES = new Set(['blog', 'blogs', 'module', 'modules', 'my-modules', 'posts', 'post', 'category', 'tag', 'author', 'archive', 'search', 'challenge', 'write', 'edit', 'mine', 'profile', 'review', 'instructor', 'peer-review', 'admin', 'invite', 'invitations', 'join', 'brief', 'index', 'index.html', 'local', 'redirect']);
export const isReservedUrlName = s => RESERVED_URL_NAMES.has(String(s || '').toLowerCase());
// A post lives under its blog's canvas: /project-management/2026/11/my-post. A post with no blog keeps the bare date address.
export const postPath = p => `${p.blogId ? '/' + encodeURIComponent(p.blogId) : ''}/${monthKey(p.publishedAt || p.createdAt).replace('-', '/')}/${encodeURIComponent(p.slug)}`;

// Keep public metadata in the same style, without links to signed-in archives.
function postLabel(text, path, industry = false) {
  const cls = industry ? 'post-label industry' : 'post-label';
  return path ? `<a class="${cls}" href="${esc(path)}">${esc(text)}</a>` : `<span class="${cls}">${esc(text)}</span>`;
}
export function postAuthor(p, signedIn) {
  return postLabel(p.authorName || 'you', signedIn && p.authorId ? '/author/' + encodeURIComponent(p.authorId) : null);
}
export function postFilter(p, signedIn, key, value, label = value) {
  const base = p.blogId ? '/' + encodeURIComponent(p.blogId) : signedIn ? '/posts' : null;
  return postLabel(label, base && base + '?' + key + '=' + encodeURIComponent(value), key === 'industry');
}

// Everything a student writes is sanitised BOTH when saved and when rendered.
export function sanitize(html) {
  if (!window.DOMPurify) return esc(html);
  const clean=DOMPurify.sanitize(String(html ?? ''), {USE_PROFILES: {html: true}, ADD_ATTR: ['target', 'rel'], FORBID_TAGS: ['style', 'script', 'iframe', 'form', 'input', 'button', 'select', 'textarea', 'dialog', 'details'], FORBID_ATTR: ['hidden']});
  const template=document.createElement('template');template.innerHTML=clean;
  // Inline styles are allow-listed: the editor only ever writes these, and anything else (position, size,
  // z-index…) could paint over the public page. Never remove the `font` shorthand: that would drop bold and italic.
  for(const el of template.content.querySelectorAll('[style],font')){
    for(const name of [...el.style])if(!STYLE_ALLOW.has(name))el.style.removeProperty(name);
    el.removeAttribute('face');el.removeAttribute('size');
    if(!el.getAttribute('style')?.trim())el.removeAttribute('style');
  }
  return template.innerHTML;
}
const STYLE_ALLOW = new Set(['color', 'background-color', 'text-align', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line']);
export function toDom(html) { const d = document.createElement('div'); d.innerHTML = sanitize(html); return d; }
// textContent runs adjacent blocks together ("Heading</h2><p>Text" → "HeadingText"), so a space is put after every block and line break first.
const spaced = d => { d.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,td,th,pre,div,section,aside,figure,tr,hr,br').forEach(n => n.after(' ')); return d; };
export const plainText = html => (spaced(toDom(html)).textContent || '').replace(/\s+/g, ' ').trim();

// The study guide counts words EXCLUDING tables, captions, appendices and links used.
export function wordCount(html) {
  const d = toDom(html);
  d.querySelectorAll('table, figcaption, .caption, .appendix, .math, .tv-chart, .poll, .lang-tag, section.footnotes hr').forEach(n => n.remove());
  return (spaced(d).textContent || '').trim().split(/\s+/).filter(w => /[A-Za-z0-9Ͱ-Ͽ一-鿿]/.test(w)).length;
}
export function excerptOf(html, n = 180) {
  const t = plainText(html);
  return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t;
}
export const readingTime = words => Math.max(1, Math.round(words / 220)) + ' min read';
export const fmtBytes = n => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;

// Images are stored inline as resized JPEG data URLs (same approach as wearwell),
// so no Storage bucket, no extra rules and no orphaned files. ~1200px wide, under ~500KB.
export function shrinkImage(file, max = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!file || (file instanceof Blob ? !file.type.startsWith('image/') : !/^data:image\//.test(file))) return reject(Error('Please choose an image file.'));
    const img = new Image();
    const url = file instanceof Blob ? URL.createObjectURL(file) : file;   // a file from the picker, or a data URL stored earlier (revoking a data URL is a no-op)
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);   // JPEG has no alpha: transparent areas become white, not black
      ctx.drawImage(img, 0, 0, c.width, c.height);
      let q = quality, out = c.toDataURL('image/jpeg', q);
      while (out.length > 520000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      if (out.length > 520000) return reject(Error('That image is too large even after resizing. Please pick a smaller one.'));
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(Error('That file could not be read as an image.')); };
    img.src = url;
  });
}

export const by = (key, dir = -1) => (a, b) => ((a[key] ?? 0) > (b[key] ?? 0) ? 1 : (a[key] ?? 0) < (b[key] ?? 0) ? -1 : 0) * dir;
export const groupBy = (arr, fn) => arr.reduce((m, x) => { const k = fn(x); (m[k] ||= []).push(x); return m; }, {});
// A passing message at the bottom of the screen, gone after 3.5 s (or ms). The kind
// 'corner' is the larger note at the bottom right (a copied link): a tick, a dismiss
// button, read at a glance. Where the browser has popovers the toast is one, so it is
// drawn over an open sheet (a <dialog> sits in the top layer, above any z-index).
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
export function toast(msg, kind = '', ms = 3500) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div'); t.id = 'toast'; document.body.append(t);
    if (t.showPopover) t.setAttribute('popover', 'manual');
    t.addEventListener('click', e => { if (e.target.closest('.toast-x')) hideToast(t); });
  }
  clearTimeout(t._h);
  t.textContent = msg;
  if (/\bcorner\b/.test(kind)) { t.insertAdjacentHTML('afterbegin', CHECK); t.insertAdjacentHTML('beforeend', '<button type="button" class="toast-x" aria-label="Dismiss">×</button>'); }
  if (t.showPopover) { try { t.showPopover(); } catch {} }
  t.className = 'show ' + kind;
  t._h = setTimeout(() => hideToast(t), ms);
}
function hideToast(t) {
  clearTimeout(t._h); t.className = '';
  if (t.hidePopover) t._h = setTimeout(() => { try { t.hidePopover(); } catch {} }, 300);   // after the fade
}

// The heading of a page: an h1 on its own, or an h2 when the page is shown inside
// the admin or instructor area, whose own title is already the page's h1.
export const pageHead = (title, sub = '', embedded = false) => embedded
  ? `<h2 class="section-title">${title}</h2>${sub ? `<p class="section-sub">${sub}</p>` : ''}`
  : `<h1 class="page-title">${title}</h1>${sub ? `<p class="page-sub">${sub}</p>` : ''}`;
