import {fmtDeadline, deadlineAt} from './deadlines.js';
// Router + every page. Clean URLs (router.js) that work from any static host (stouras.com/ucd-blog/).

import {route, navigate, rewrite, publicUrl, startRouter} from './router.js';
import {faviconFor} from './canvas-icon.js';
import {initStore, store, resetAccess} from './store.js';
import {renderAccountControl, currentUser, openAuthModal, roleLabel} from './auth.js';
import {can, ROLES, rank, pastDeadline} from './permissions.js';

import {configurePlatform, blogDirectory, myModules, blogCanvas, blogActions, moduleRedirect, briefPage, manageModule, manageBlog, invitationsPage, acceptInvitationPage, studentInvitationsPage} from './platform.js';
const renderPeople = async (...args) => (await import('./people.js')).renderPeople(...args);
import {deleteWording} from './people-model.js';
const renderGrading = async (...args) => (await import('./ai-grading.js')).renderGrading(...args);
import {createFeedbackButton, renderFeedbackInbox} from './feedback.js';
import {startWritingTimer} from './writing-time.js';
import {renderCanvas, filterQuery} from './canvas.js';
import {enhance} from './blocks.js';
import {makeTablesSortable} from './sortable-tables.js';
import {esc, fmtDate, fmtDateTime, monthKey, monthName, postPath, postAuthor, postFilter, sanitize, plainText, wordCount, excerptOf, readingTime, by, groupBy, toast, shrinkImage, slugify, newId, pageHead, linkedinUrl, orgList, orgPhrase, fmtBytes, isReservedUrlName} from './util.js';
const postWords = p => p.wordCount ?? wordCount(p.body || '');   // the text lives in its own record; the post record carries the count
import {openShare, printPost} from './share.js';
import {replyRulesOf, INDUSTRIES, MAX_INDUSTRIES, industryName} from './seed.js';

const $app = document.getElementById('app'), $header = document.getElementById('site-header'), $footer = document.getElementById('site-footer');
let S;                      // site settings (masthead only; exercises live on blogs)
let BLOGS = [];             // the reader's blogs (every blog for the admin and visitors), refreshed on each navigation: category names, titles, comment policy
let VISITING = null;        // a blog the reader opened by its link without belonging to it (added to BLOGS for the navigation): its canvas and posts are public
let liveView = null;        // the mounted view, when it must not be re-rendered on data changes (the editor)
let renderSeq = 0;          // a stamp for async renders: a slow page must not paint over a later navigation
const blogOf = p => BLOGS.find(b => b.id === (p?.blogId || p)) || null;
const allCategories = () => { const seen = new Map(); for (const b of BLOGS) for (const c of b.categories || []) if (!seen.has(c.slug)) seen.set(c.slug, c); return [...seen.values()]; };
// A category slug is named by the post's own blog (two blogs may use the same slug differently).
const catName = (slug, p) => ((blogOf(p)?.categories) || allCategories()).find(c => c.slug === slug)?.name || allCategories().find(c => c.slug === slug)?.name || slug || '';
const user = () => currentUser();

// Signed out there is the front door, an invitation link, every blog's canvas (checked against
// the blog list below) and its published posts; every other page, the brief included, needs an account.
const PUBLIC = [/^\/?$/, /^\/invite\//, /^\/join\//, /^\/[a-z0-9-]+\/join\/[a-z]+$/i, /^\/post\/[^/?]+$/, /^\/(\d{4})\/(\d{2})\/[^/?]+\/?$/];
const isPublic = bare => PUBLIC.some(re => re.test(bare)) || BLOGS.some(b => bare === '/' + b.id || bare.match(/^\/([a-z0-9-]+)\/\d{4}\/\d{2}\/[^/?]+\/?$/)?.[1] === b.id);
const routes = [
  [/^\/?$/, home],
  [/^\/blogs$/, blogDirectory],
  [/^\/modules$/, blogDirectory],
  [/^\/posts$/, () => browse({})],
  [/^\/my-modules$/, myModules],
  [/^\/blog\/([a-z0-9-]+)((?:\/brief)?(?:\?.*)?)$/, (id, rest) => navigate('/' + id + rest, {replace: true})],   // the address before 2 Nov 2026: a blog now lives at /<url-name>
  [/^\/blogs\/edit\/([a-z0-9-]+)$/, manageBlog],
  [/^\/module\/([a-z0-9-]+)$/, moduleRedirect],
  [/^\/modules\/new$/, () => manageModule(null)],
  [/^\/modules\/edit\/([a-z0-9-]+)$/, manageModule],
  [/^\/blogs\/responses\/([a-z0-9-]+)$/, async id => {
    const u = user(), modules = (await store.listMyModules()).filter(m=>m.blogId===id && m.teaching);
    if (!u || !(u.role === 'admin' || (u.role === 'lecturer' && (modules.length || u.managedBlogIds?.includes(id))))) {
      $app.innerHTML = '<p class="empty">Blog instructor access required.</p>'; return;
    }
    const b = await store.getBlog(id,{metadataOnly:true});
    if (b) await (await import('./questionnaires.js')).showResponses($app,b,modules);
  }],
  [/^\/modules\/invite\/([a-z0-9-]+)$/, studentInvitationsPage],
  [/^\/invitations$/, () => navigate('/admin/invite', {replace: true})],   // old address: the page lives in the admin area
  [/^\/invite\/([a-zA-Z0-9-]+)(?:\/([a-z]+(?:-[0-9]{3})?))?$/i, (id,code)=>acceptInvitationPage(id,code,'instructor')],
  [/^\/join\/.*$/, () => { $app.innerHTML = '<p class="empty">This invitation link has been retired. Ask your instructor for the module’s current invitation link, which ends in the name of a city.</p>'; }],   // the links before 3 Nov 2026: /join/<uuid>/<city-nnn>
  [/^\/([a-z0-9-]+)\/join\/([a-z]+)$/i, (blogId, code) => acceptInvitationPage(blogId, code, 'student')],   // a module's standing invitation: its blog's address plus the city
  [/^\/([a-z0-9-]+)\/(\d{4})\/(\d{2})\/([^/?]+)\/?$/, (blogId, y, m, slug) => postView(slug, blogId)],   // a post under its blog's canvas
  [/^\/(\d{4})\/(\d{2})\/([^/?]+)\/?$/, (y, m, slug) => postView(slug)],   // the address before 2 Nov 2026: sent on to the blog's own
  [/^\/post\/([^/?]+)$/, postView],
  [/^\/category\/([^/?]+)$/, slug => navigate('/posts' + filterQuery({trends: [slug]}), {replace: true})],   // old links keep working
  [/^\/tag\/([^/?]+)$/, tag => navigate('/posts' + filterQuery({tags: [decodeURIComponent(tag)]}), {replace: true})],
  [/^\/author\/([^/?]+)$/, uid => browse({author: uid})],
  [/^\/archive\/(\d{4}-\d{2})$/, month => browse({month})],
  [/^\/search\/?(.*)$/, q => navigate('/posts' + filterQuery({q: decodeURIComponent(q || '')}), {replace: true})],
  [/^\/challenge$/, () => navigate('/blogs', {replace: true})],
  [/^\/write$/, () => editorView(null)],
  [/^\/write\/([a-z0-9-]+)$/, moduleId => editorView(null,moduleId)],
  [/^\/edit\/([^/?]+)$/, editorView],
  [/^\/mine$/, mine],
  [/^\/peer-review$/, async () => (await import('./peer-review.js')).myPeerReviews($app)],   // a student's assigned posts (study guide 5.3)
  [/^\/profile$/, profileView],
  [/^\/review(?:\/[a-z]*)?(\?.*)?$/, q => navigate('/instructor' + (q || ''), {replace: true})],   // the address before 4 Nov 2026, with its tabs (/review/posts, /review/roster…)
  [/^\/instructor\/?([a-z]*)(?:\?(.*))?$/, lecturer],
  [/^\/admin\/?([a-z]*)(?:\?module=([a-z0-9-]+))?$/, admin],
  // A blog is the site's first-level page: /project-management. Last, so every named page above wins.
  [/^\/([a-z0-9-]+)$/, id => blogCanvas(id, blogOf(id))],
  [/^\/([a-z0-9-]+)\/brief$/, briefPage],
];

// Renders run one after another: a slow page (waiting for the database) must not
// finish AFTER a later navigation and paint over it.
let queue = Promise.resolve();
function render(why) { queue = queue.then(() => doRender(why === 'refresh')).catch(e => console.error(e)); return queue; }
async function doRender(quiet = false) {   // quiet: the page is redrawn where it stands (the first page, drawn from the cache on disk, caught up with the server)
  const seq = ++renderSeq;
  const path = route();   // '/x?trend=y': the app route, whatever the site is mounted at
  liveView = null; $app.onclick = null; $app.onsubmit = null;
  resetAccess();   // who may read what is decided afresh for this navigation
  BLOGS = [];
  try { BLOGS = !user() ? [] : await store.listBlogs({metadataOnly: true}); } catch (e) { console.warn('blogs', e); }
  // A blog's canvas, brief or post opened by a reader who belongs to none of its modules: the blog
  // is fetched on its own (one memoised read; a page name such as /posts reads as no blog).
  const first = (path.split('?')[0].match(/^\/([a-z0-9-]+)(?:\/brief|\/\d{4}\/\d{2}\/[^/?]+\/?)?$/) || [])[1];
  VISITING = null;
  if (first && !isReservedUrlName(first) && !BLOGS.some(b => b.id === first)) {
    try { VISITING = await store.getBlog(first); }
    catch (e) {
      console.warn('Blog unavailable', e);
      renderHeader(path);
      $app.innerHTML = '<p class="empty">Could not load this blog. <button class="btn" data-retry>Try again</button></p>';
      $app.querySelector('[data-retry]').onclick = () => location.reload();
      return;
    }
  }
  if (VISITING) BLOGS = [...BLOGS, VISITING];
  if (!user() && !isPublic(path.split('?')[0])) { navigate('/', {replace: true}); toast('Log in to access this page.'); return; }
  renderHeader(path);
  scrollPending = !quiet;   // to the top once the new page is drawn (pageDrawn below), not now
  const bare = path.split('?')[0];   // canvas filters live in a ?query after the route; routes that expect their own query match first
  for (const [re, fn] of routes) { const m = path.match(re) || bare.match(re); if (m) { try { await fn(...m.slice(1)); } catch (e) { console.error(e); $app.innerHTML = `<p class="empty">Something went wrong: ${esc(e.message)}</p>`; } landed(seq); return; } }
  $app.innerHTML = `<p class="empty">That page does not exist. <a href="/">Back to the blog</a></p>`; landed(seq);
}
// The page scrolls to the top when the new page is drawn, not when the navigation starts:
// a page waits for the database before it draws, and scrolling first showed the old page
// jump to its top and sit there until the new one replaced it.
let scrollPending = false;
const pageDrawn = new MutationObserver(() => { if (scrollPending) { scrollPending = false; window.scrollTo({top: 0, behavior: 'instant'}); } });   // instant: the smooth scrolling is for in-page anchors
pageDrawn.observe($app, {childList: true});
// After a page is drawn: a link that named an anchor (/2026/10/post#comments) scrolls to it.
function landed(seq) {
  if (scrollPending) { scrollPending = false; if (pageDrawn.takeRecords().length) window.scrollTo({top: 0, behavior: 'instant'}); }   // drawn, but the observer has not run yet
  const id = location.hash.slice(1);
  if (id) { const go = () => document.getElementById(id)?.scrollIntoView({block: 'start'}); go(); setTimeout(go, 400); setTimeout(go, 1200); }   // repeated: images and embeds shift the layout as they load
  renderFooter(seq);
}

// ---------- header & footer ----------
function setNav(open) {
  $header.classList.toggle('nav-open', open);
  document.body.classList.toggle('nav-locked', open);
  $header.querySelector('.nav-toggle')?.setAttribute('aria-expanded', String(open));
  const backdrop = $header.querySelector('.nav-backdrop');
  if (backdrop) backdrop.hidden = !open;
}
matchMedia('(max-width: 700px)').addEventListener('change', e => { if (!e.matches) setNav(false); });
// The masthead names the blog the reader is on (its title and description); elsewhere, the site.
const blogOnPath = path => BLOGS.find(b => b.id === (path.match(/^\/([a-z0-9-]+)(?:[\/?#]|$)/) || [])[1]) || null;
function renderHeader(path = route(), blog = blogOnPath(path)) {
  const icon = document.getElementById('page-favicon');
  const href = faviconFor(blog, new URL('.', import.meta.url).href);
  if (icon.href !== href) icon.href = href;
  const u = user();
  const active = h => (h === '/' ? path === '/' : path.startsWith(h)) ? 'active' : '';
  setNav(false);
  const own = BLOGS.filter(b => b !== VISITING);   // the menu names the reader's own blogs, not one they are visiting by its link
  const blogTab = !u ? null : u.role === 'admin' ? {href: '/blogs', label: 'Explore blogs'} : own.length === 1 ? {href: '/' + own[0].id, label: 'My blog'} : {href: '/blogs', label: 'My blogs'};
  const tabs = !blog && u ? `<a href="${esc(blogTab.href)}" class="${active(blogTab.href)}">${blogTab.label}</a><a href="/posts" class="${active('/posts')}">All posts</a>
      <form class="searchbox" role="search"><input name="q" placeholder="Search posts" aria-label="Search posts"><button aria-label="Search">⌕</button></form>`
    : '';
  $header.innerHTML = `<div class="brand">
    ${tabs ? '<button type="button" class="nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="site-nav"><span></span><span></span><span></span></button>' : ''}
    <div class="masthead">${blog ? `<h1><a href="/${esc(blog.id)}">${esc(blog.title)}</a></h1><p class="tagline">${esc(blog.description || S.tagline)}</p>` : `<h1><a href="/">${esc(S.title)}</a></h1><p class="tagline">${esc(S.tagline)}</p>`}</div>
    <div class="masthead-actions">${u && blog ? '<span id="blog-write" hidden></span>' : ''}<div class="account" id="account"></div></div></div>
  <hr class="rule">
  ${tabs ? `<div class="sub">
    <nav id="site-nav" class="site-nav" aria-label="Site">
      <button type="button" class="nav-close" aria-label="Close menu">×</button>
      ${tabs}
    </nav>
    <div class="nav-backdrop" hidden></div></div><hr class="thin">` : ''}
  ${u && blog ? '<div class="blog-actions actions" id="blog-actions" hidden></div>' : ''}`;
  renderAccountControl($header.querySelector('#account'), blog?.id);   // includes "View as Instructor X" / "View as Student" when they apply
  const slot = $header.querySelector('#blog-actions');
  if (slot) blogActions(blog.id, slot, $header.querySelector('#blog-write')).catch(e => console.warn('blog actions', e));
  const toggle = $header.querySelector('.nav-toggle'), nav = $header.querySelector('#site-nav'), backdrop = $header.querySelector('.nav-backdrop');
  if (!nav) return;
  toggle.onclick = () => { const open = !$header.classList.contains('nav-open'); setNav(open); if (open) nav.querySelector('a')?.focus(); };
  backdrop.onclick = () => setNav(false);
  nav.querySelector('.nav-close').onclick = () => { setNav(false); toggle.focus(); };
  nav.addEventListener('click', e => { if (e.target.closest('a')) setNav(false); });
  nav.addEventListener('keydown', e => { if (e.key === 'Escape') { setNav(false); toggle.focus(); } });
  const search = $header.querySelector('.searchbox');
  if (search) search.onsubmit = e => { e.preventDefault(); navigate('/posts' + filterQuery({q: e.target.q.value.trim()})); };
}
function backToTop() {
  window.scrollTo({top: 0});
  document.querySelector('.masthead a')?.focus({preventScroll: true});
}
const footerActions = document.createElement('div');
footerActions.className = 'footer-actions';
footerActions.innerHTML = '<button type="button" class="back-top">Back to top ↑</button>';
footerActions.querySelector('.back-top').onclick = backToTop;
footerActions.append(createFeedbackButton());

async function renderFooter(seq = renderSeq) {
  if ($app.querySelector(':scope > .welcome')) { $footer.replaceChildren(); return; }
  if (liveView === 'editor') { $footer.replaceChildren(footerActions); return; }
  const u = user(), publicBlog = VISITING;
  if (!u && !publicBlog) {   // An invitation page without a public blog.
    $footer.innerHTML = `<div class="inner visitor-info">
      <div><h3>${esc(S.title)}</h3>
      <p class="colophon">Anyone can read published posts. Discussions are open to classmates and instructors.</p></div>
    </div>`;
    $footer.querySelector('.visitor-info').append(footerActions);
    return;
  }
  // Visitors can search and browse the current blog. Members keep their usual All posts scope.
  const source = publicBlog ? {status: 'published', blogId: publicBlog.id} : {status: 'published'};
  const searchPath = publicBlog ? '/' + publicBlog.id : '/posts';
  const archivePath = m => publicBlog ? searchPath + filterQuery({month: m}) : '/archive/' + m;
  const [posts, comments] = await Promise.all([
    store.listPosts(source).catch(e => { console.warn('footer posts', e); return null; }),
    publicBlog ? [] : store.recentComments(5).catch(e => { console.warn('footer comments', e); return null; })
  ]);
  if (seq !== renderSeq || liveView === 'editor') return;
  const recent = (posts || []).slice().sort(by('publishedAt'));
  const byPost = Object.fromEntries(recent.map(p => [p.id, p]));
  const perMonth = groupBy(recent, p => monthKey(p.publishedAt || p.createdAt));
  const months = Object.keys(perMonth).sort().reverse();
  const postItems = recent.slice(0, 5).map(p => `<li><a href="${postPath(p)}">${esc(p.title)}</a></li>`).join('');
  const commentItems = (comments || []).filter(c => byPost[c.postId]).map(c =>
    `<li><b>${esc(c.authorName)}</b> on <a href="${postPath(byPost[c.postId])}">${esc(byPost[c.postId].title)}</a></li>`).join('');
  const archiveItems = months.map(m =>
    `<li><a href="${esc(archivePath(m))}">${monthName(m)}</a> <span class="muted">(${perMonth[m].length})</span></li>`).join('');
  const noComments = publicBlog
    ? (u ? 'Only module members and instructors can read comments.' : 'Log in to read discussions in your module.')
    : (!comments || !posts ? 'Could not load comments.' : 'No comments yet.');
  const searchLabel = publicBlog ? 'Search this blog' : 'Search posts';
  $footer.innerHTML = `<div class="inner">
    <form class="widget-search" role="search" aria-label="Footer">
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg>
      <input type="search" name="q" placeholder="${searchLabel}" aria-label="${searchLabel}">
      <button type="submit">Search</button>
    </form>
    <div class="footer-columns">
      <section><h3>Recent posts</h3><ul>${postItems || `<li class="muted">${posts ? 'Nothing published yet.' : 'Could not load posts.'}</li>`}</ul></section>
      <section><h3>Recent comments</h3><ul>${commentItems || `<li class="muted">${noComments}</li>`}</ul></section>
      <section><h3>Archives</h3><ul>${archiveItems || `<li class="muted">${posts ? 'No archives yet.' : 'Could not load archives.'}</li>`}</ul></section>
    </div>
    <div class="footer-note"><p class="colophon">Anyone can read published posts. Discussions are for classmates and instructors.</p></div>
  </div>`;
  $footer.querySelector('.widget-search').onsubmit = e => {
    e.preventDefault();
    if (!navigate(searchPath + filterQuery({q: e.target.q.value.trim()}))) backToTop();
  };
  $footer.querySelector('.footer-note').append(footerActions);
}

// ---------- cards ----------
// Cards, facets and search live in canvas.js. Pages render the string it returns;
// its own document-level listeners handle every filter interaction afterwards.
// Staff get the canvas's select mode: filter the canvas down, tick posts, delete them together.
// Which module a post belongs to (the module facet, the module on a card) is shown to the
// module's instructors, the blog's owners and the admin only: a student sees one canvas.
const seesModule = (u, m) => !!u && !u.studentPreview && (u.role === 'admin' || (m.teacherIds || []).includes(u.uid) || (u.managedBlogIds || []).includes(m.blogId));
const canvas = (posts, o = {}) => { const u = user(), labels = [...new Set(BLOGS.filter(b => (b.categories || []).length).map(b => b.categoryLabel || 'Category'))]; return renderCanvas(posts, {categories: allCategories(), categoryLabel: labels.length === 1 ? labels[0] : 'Category', blogs: BLOGS, bulk: u && rank(u.role) >= 1 ? {canDelete: p => can(u, 'delete', p), deletePosts: ids => store.deletePosts(ids)} : null, ...o, signedIn: !!u, modules: (o.modules || []).filter(m => seesModule(u, m))}); };
configurePlatform($app,canvas);

// ---------- pages ----------
async function home() {
  const u = user();
  if (!u) { await blogDirectory(); return; }   // the front door
  // A student lands on the blog of their module(s); everyone else on the directory
  // (or, in the local prototype, on one canvas of every sample post).
  if (u && rank(u.role) < 1) {
    const ids = [...new Set((await store.listMyModules()).map(m => m.blogId).filter(Boolean))];
    if (ids.length === 1) { navigate('/' + ids[0], {replace: true}); return; }
    if (ids.length > 1) { await myModules(); return; }
  }
  if (store.mode === 'firebase') { await blogDirectory(); return; }
  const [posts, modules] = await Promise.all([store.listPosts({status: 'published'}), store.listModules()]);
  $app.innerHTML = `${!u ? `<div class="notice info">Prototype running in <b>local mode</b>: posts and accounts live in this browser only. Use <b>View as</b> at the top right to try the student, instructor and admin experiences.</div>` : ''}
    ${canvas(posts, {modules})}`;
}
async function browse(f) {
  // One canvas across every blog. Category, organisation, year, tag, blog and module
  // filters are facets inside the canvas (read from the ?query); author and month
  // arrive as route parameters and narrow the set before it is drawn.
  const u = user(), [all, modules, mine] = await Promise.all([store.listPosts({status: 'published'}), store.listModules(), u && rank(u.role) < 1 ? store.listMyModules() : []]);
  // A student's "all" is the published posts of the blog(s) their module(s) write on, named by blog
  // (never by module); staff see the modules they teach and the blogs they own.
  const myBlogs = [...new Set(mine.map(m => blogOf(m.blogId)?.title).filter(Boolean))];
  let posts = all.sort(by('publishedAt')), title = 'All posts', sub = myBlogs.length ? `Published posts on ${myBlogs.join(' and ')}` : BLOGS.length > 1 ? 'Across every blog' : 'Published posts';
  if (f.author) { posts = posts.filter(p => p.authorId === f.author); title = posts[0]?.authorName || 'Author'; sub = 'Posts by'; }
  if (f.month) { posts = posts.filter(p => monthKey(p.publishedAt) === f.month); title = monthName(f.month); sub = 'Archive'; }
  $app.innerHTML = `<p class="page-sub" style="margin:0">${esc(sub)}</p><h1 class="page-title">${esc(title)}</h1>${canvas(posts, {modules, emptyText: f.author || f.month ? 'No published posts here.' : 'No posts have been published yet.'})}`;
}

// The article as readers see it: used by the post page and by the writer's preview.
const ICON = {
  heart: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.6-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.4-7 10-7 10Z"/></svg>',
  comment: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12Z"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12M7 9l5-5 5 5M5 15v4h14v-4"/></svg>',
  star: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.9l-5.3 2.8 1.1-5.9-4.3-4.1 5.9-.8Z"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8.5 17v-4h1.6a1.4 1.4 0 0 1 0 2.8H8.5M12.6 13h1.2a2 2 0 0 1 0 4h-1.2zM16.4 17v-4h2.4M16.4 15h2"/></svg>',
};
// A friendly, author-only note when a post went live after the module deadline. Nobody else sees it;
// the deadline is informational and the public byline shows only the title, pen name and date.
function daysLate(p, module) {
  if (!module?.deadline || !p.publishedAt) return 0;
  const end = deadlineAt(module.deadline);
  return Math.max(0, Math.ceil((p.publishedAt - end) / 86400000));
}
function lateNote(p, module, u) {
  if (!u || u.uid !== p.authorId || p.status !== 'published') return '';
  const n = daysLate(p, module);
  return n ? `<p class="notice late-note">Just so you know: this post went live ${n === 1 ? 'within a day' : n + ' days'} after the module deadline of ${fmtDeadline(module.deadline)}. Only you can see this note.</p>` : '';
}
// The column beside the post: the author's own tools (status, Edit, Publish, Delete) and the
// late note at the top, then the post's details for every reader. On a narrow screen the column
// moves above the article and the details list is dropped, as the byline already shows them.
function postSideHtml(p, {u, module, blog, words, context, peer = null}) {
  const row = (k, v) => v ? `<div class="fact"><dt>${k}</dt><dd>${v}</dd></div>` : '';
  const editor = u && can(u, 'edit', p, context), signedIn = !!u;
  const tools = editor ? `<div class="post-actions side-tools"><div class="side-status"><span class="badge ${p.status}">${p.status}</span><span class="muted">${words} words</span></div>
      <a class="btn small" href="/edit/${encodeURIComponent(p.id)}">Edit</a>
      ${p.status !== 'published' && can(u, 'publish', p, context) ? `<button class="btn small primary" data-act="publish">Publish</button>` : ''}
      ${can(u, 'delete', p, S) ? `<button class="btn small danger" data-act="delete">Delete</button>` : ''}</div>` : '';
  const edited = p.updatedAt && (!p.publishedAt || p.updatedAt - p.publishedAt > 60000) ? fmtDate(p.updatedAt) : '';
  return `<aside class="post-side" aria-label="About this post">${tools}${lateNote(p, module, u)}${peer ? peer.html : ''}
    <dl class="post-facts">
      ${row('Published', p.status === 'published' && p.publishedAt ? fmtDate(p.publishedAt) : '<span class="muted">Not yet</span>')}
      ${row('Last edited', edited)}
      ${row('Length', `${readingTime(words)} · ${words} words`)}
      ${row('Author', `${postAuthor(p, signedIn)}${p.organisation ? ` · ${esc(p.organisation)}` : ''}`)}
      ${row('Blog', blog ? `<a href="/${esc(blog.id)}">${esc(blog.title)}</a>` : '')}
      ${row('Module', module ? `${esc(module.code || module.title)}${module.code && module.title ? ` <span class="muted">${esc(module.title)}</span>` : ''}${p.academicYear ? ` <span class="muted">${esc(p.academicYear)}</span>` : ''}` : '')}
      ${row('Deadline', editor && module?.deadline ? fmtDeadline(module.deadline) : '')}
      ${row('Trend', p.category ? postFilter(p, signedIn, 'trend', p.category, catName(p.category, p)) : '')}
      ${row('Industries', (p.industries || []).map(s => postFilter(p, signedIn, 'industry', s, industryName(s))).join(', '))}
    </dl></aside>`;
}
function articleHtml(p, {blog = null, words = null, likes = [], bookmarks = [], comments = 0, me = null, preview = false} = {}) {
  const w = words ?? postWords(p), signedIn = !!me;
  const liked = !!me && !!likes?.includes(me.uid), saved = !!me && (me.bookmarkedPosts || []).includes(p.id);
  return `<header class="post-head">
    ${p.category || (p.industries || []).length ? `<div class="cat">${p.category ? postFilter(p, signedIn, 'trend', p.category, catName(p.category, p)) : ''}${(p.industries || []).map(s => postFilter(p, signedIn, 'industry', s, industryName(s))).join('')}</div>` : ''}
    <h1>${esc(p.title || 'Untitled')}</h1>
    ${p.excerpt ? `<p class="subtitle">${esc(p.excerpt)}</p>` : ''}
    <div class="byline"><span class="avatar">${esc((p.authorName || '?')[0].toUpperCase())}</span><div><b>${postAuthor(p, signedIn)}</b>${p.organisation ? ` · ${esc(p.organisation)}` : ''}<br><span class="muted">${fmtDate(p.publishedAt || p.updatedAt || Date.now())} · ${readingTime(w)}${blog ? ` · <a href="/${esc(blog.id)}">${esc(blog.title)}</a>` : ''}</span></div></div>
    <div class="post-actions-row" role="group" aria-label="Post actions">
      <button type="button" class="react ${liked ? 'on' : ''}" data-like ${preview || p.status !== 'published' ? 'disabled' : ''} aria-pressed="${liked}" aria-label="Like">${ICON.heart}<span>${likes?.length || ''}</span></button>
      <a class="react" href="#comments" data-comments aria-label="Comments">${ICON.comment}<span>${comments || ''}</span></a>
      <button type="button" class="react ${saved ? 'on' : ''}" data-bookmark ${preview || p.status !== 'published' ? 'disabled' : ''} aria-pressed="${saved}" aria-label="Bookmark" title="${saved ? 'Bookmarked: find it on your profile' : 'Bookmark this post'}">${ICON.star}<span>${bookmarks.length || ''}</span></button>
      <div class="post-tools">
        <button type="button" class="react wide" data-share ${preview ? 'disabled' : ''}>${ICON.share}<span>Share</span></button>
        <button type="button" class="react" data-pdf ${preview ? 'disabled' : ''} aria-label="Save as PDF" title="Save as PDF">${ICON.pdf}</button>
      </div>
    </div></header>
    <div class="body">${sanitize(p.body || '')}</div>
    ${(p.tags || []).length ? `<div class="tags">${p.tags.map(t => postFilter(p, signedIn, 'tag', t)).join('')}</div>` : ''}`;
}

async function postView(slug, blogId = null) {
  const p = await store.getPostBySlug(slug);
  const u = user();
  if (p && p.blogId && blogId !== p.blogId) { navigate(postPath(p), {replace: true}); return; }   // an old or mistyped address: the post's one real address
  if (!p || (p.status !== 'published' && !(u && can(u, 'edit', p, S)))) { $app.innerHTML = `<p class="empty">That post is not available. <a href="/">Back to the blog</a></p>`; return; }
  // The peer-review panel: an assigned reviewer's "Submit blog assessment", or the author's released feedback (peer-review.js).
  const [module, blog, mine, peer, comments, likes, bookmarks] = await Promise.all([
    u && p.moduleId ? store.getModule(p.moduleId) : null, blogOf(p) || (p.blogId ? store.getBlog(p.blogId) : null), u ? store.listMyModules() : [],
    u && p.moduleId ? import('./peer-review.js').then(m => m.peerSidePanel(p, u)).catch(() => null) : null,
    u ? store.listComments(p.id, {moduleId: p.moduleId, blogId: p.blogId}) : [],
    u ? store.listLikes(p.id).catch(() => null) : null,
    u ? store.listBookmarks(p.id) : []
  ]);
  // Cohort rules (approval, open/closed) come from the module; the comments policy from the blog.
  const context = {...S, ...(module || {}), allowComments: blog ? blog.allowComments !== false : true};
  // Students take part in their own module's posts only (the rules say the same); staff in the modules they teach and on the blogs they own.
  const canParticipate = u && (store.mode !== 'firebase' || u.emailVerified) && (rank(u.role) >= 2 || (u.managedModuleIds || []).includes(p.moduleId) || (u.managedBlogIds || []).includes(p.blogId) || mine.some(m => m.id === p.moduleId));
  const showModule = module && seesModule(u, module);   // the post's module: for its instructors, the blog's owners and the admin
  const shareModule = showModule || (u && u.uid === p.authorId) ? module : null;   // the share credit names the module for the author and those readers only
  if (blog) renderHeader(route(), blog);   // a post's masthead is its blog's
  const words = wordCount(p.body);
  $app.innerHTML = `${blog ? `<p class="page-sub"><a href="/${esc(blog.id)}">${esc(blog.title)}</a>${showModule ? ` · ${esc(module.code || module.title)}${p.academicYear ? ' ' + esc(p.academicYear) : ''}` : ''}</p>` : ''}<div class="post-layout"><article class="post">
    ${articleHtml(p, {blog, words, likes, bookmarks, comments: comments.length, me: u})}
    <div class="authorbox"><span class="avatar">${esc((p.authorName || '?')[0].toUpperCase())}</span><div>Written by <b>${postAuthor(p, !!u)}</b>${blog ? ` for the <a href="/${esc(blog.id)}">${esc(blog.title)}</a> blog` : ''}.<br><span class="muted">The author's open questions at the end are an invitation. Leave a comment.</span></div></div>
    <section class="comments" id="comments"><h2>Discussion about this post</h2>
      ${context.allowComments === false ? '<p class="muted">Comments are closed.</p>' : canParticipate ? commentFormHtml(u, blog) : u ? '<p class="muted">The discussion under this post is for its author’s classmates and their instructors.</p>' : `<p class="muted">You must be <button class="linkish" id="login-to-comment">logged in</button> with a module invitation to post a comment.</p>`}
      <p class="comment-count" id="comment-count"></p>
      <div id="comment-list"></div>
    </section></article>${postSideHtml(p, {u, module: showModule ? module : null, blog, words, context, peer})}</div>`;
  peer?.bind($app);
  $app.querySelector('#login-to-comment')?.addEventListener('click', () => store.mode === 'firebase' ? openAuthModal() : toast('Pick an account with "View as" at the top right.'));
  $app.querySelector('#invite-to-comment')?.addEventListener('click',()=>openAuthModal('register'));
  // Posting, liking or deleting a comment redraws the comments section only. A full render()
  // scrolls the page to the top and back down, so the article flickers twice; the store's change
  // notification would trigger one, so it is muted (liveView) while the comment is written.
  const quietly = async fn => { const was = liveView; liveView = 'comments'; try { return await fn(); } finally { liveView = was; } };
  const canReply = canParticipate && context.allowComments !== false;
  const drawComments = cs => {
    const n = cs.length;
    $app.querySelector('#comment-count').textContent = n ? `${n} comment${n === 1 ? '' : 's'}` : '';
    $app.querySelector('#comment-list').innerHTML = threadsHtml(cs, {u: user(), p, blog, canReply, canLike: !!canParticipate});
    const badge = $app.querySelector('[data-comments] span'); if (badge) badge.textContent = n || '';
  };
  const refreshComments = async () => drawComments(await store.listComments(p.id, {moduleId: p.moduleId, blogId: p.blogId}));
  drawComments(comments);
  // One handler for the comment box and every inline reply box (they are drawn and redrawn).
  $app.onsubmit = async e => {
    const ef = e.target.closest('form.edit');
    if (ef) {
      e.preventDefault(); const body = ef.body.value.trim(); if (!body) return;
      const button = ef.querySelector('button[type="submit"]'); button.disabled = true;
      try { await quietly(() => store.editComment(ef.dataset.edit, body, u)); toast('Comment updated.'); await refreshComments(); } catch (err) { toast(err.message, 'error'); button.disabled = false; }
      return;
    }
    const f = e.target.closest('form.reply'); if (!f) return;
    e.preventDefault(); const body = f.body.value.trim(); if (!body) return;
    const button = f.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      await quietly(() => store.addComment({postId: p.id, body, parentId: f.dataset.parent || ''}, u));
      if (f.dataset.parent) f.remove(); else f.reset();
      toast(f.dataset.parent ? 'Reply posted.' : 'Comment posted.');
      await refreshComments();
    } catch (err) { toast(err.message, 'error'); }
    finally { button.disabled = false; }
  };
  enhance($app.querySelector('.post .body'), {post: p, user: u, store});
  $app.querySelector('[data-share]').onclick = () => openShare(p, {blog, module: shareModule});
  $app.querySelector('[data-pdf]').onclick = () => printPost(p, blog);
  // A bookmark is the reader's own: it lives on their profile (bookmarkedPosts), and the profile page lists it.
  $app.querySelector('[data-bookmark]').onclick = async e => {
    const b = e.currentTarget;
    if (!u) { store.mode === 'firebase' ? openAuthModal() : toast('Pick an account with "View as" at the top right.'); return; }
    try { const n = await store.toggleBookmark('post', p.id); b.classList.toggle('on', n.on); b.setAttribute('aria-pressed', n.on); b.title = n.on ? 'Bookmarked: find it on your profile' : 'Bookmark this post'; b.querySelector('span').textContent = n.count || ''; toast(n.on ? 'Bookmarked. Find it on your profile.' : 'Bookmark removed.'); } catch (err) { toast(err.message, 'error'); }
  };
  let knownLikes = likes;
  $app.querySelector('[data-like]').onclick = async e => {
    const b = e.currentTarget;
    if (!u) { store.mode === 'firebase' ? openAuthModal() : toast('Pick an account with "View as" at the top right.'); return; }
    if (b.getAttribute('aria-busy') === 'true') return;
    b.setAttribute('aria-busy', 'true');
    const paint = (liked, count) => {
      b.classList.toggle('on', liked);
      b.setAttribute('aria-pressed', String(liked));
      b.querySelector('span').textContent = count || '';
    };
    try {
      // If the opening read failed, recover the existing votes before choosing an action.
      if (!knownLikes) knownLikes = await store.listLikes(p.id);
      const had = knownLikes.includes(u.uid);
      paint(!had, knownLikes.length + (had ? -1 : 1));
      b.classList.toggle('like-pulse', !had);
      await quietly(() => store.setPostLike(p.id, u, !had));
      // The write has committed. A failed count refresh must never undo the heart.
      try {
        knownLikes = await store.listLikes(p.id);
        paint(knownLikes.includes(u.uid), knownLikes.length);
      } catch {
        knownLikes = null;
        paint(!had, null);
        toast('Your change was saved. The like count is temporarily unavailable.');
      }
    } catch (err) {
      if (knownLikes) paint(knownLikes.includes(u.uid), knownLikes.length);
      b.classList.remove('like-pulse');
      toast(err.message, 'error');
    } finally {
      b.removeAttribute('aria-busy');
    }
  };
  $app.onclick = async e => {
    const del = e.target.closest('[data-del-comment]');
    if (del) {
      if (!confirm('Delete this comment and any replies you can remove?')) return;
      try { await quietly(() => store.deleteComment(del.dataset.delComment, p)); await refreshComments(); }
      catch (err) { toast(err.message, 'error'); }
      return;
    }
    const star = e.target.closest('[data-bookmark-comment]');
    if (star) {
      try { const n = await quietly(() => store.toggleBookmark('comment', star.dataset.bookmarkComment)); star.classList.toggle('on', n.on); star.setAttribute('aria-pressed', n.on); star.title = n.on ? 'Bookmarked: find it on your profile' : 'Bookmark this comment'; star.querySelector('span').textContent = n.on ? 'Saved' : 'Save'; toast(n.on ? 'Comment bookmarked. Find it on your profile.' : 'Bookmark removed.'); } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const like = e.target.closest('[data-like-comment]');
    if (like) {
      if (!u) { store.mode === 'firebase' ? openAuthModal() : toast('Pick an account with "View as" at the top right.'); return; }
      try {
        const n = await quietly(() => store.toggleCommentLike(like.dataset.likeComment, u));
        like.classList.toggle('on', n.liked);
        like.setAttribute('aria-pressed', n.liked);
        like.querySelector('span').textContent = `Like${n.count ? ` (${n.count})` : ''}`;
        // Refresh the author's badge without discarding an unfinished edit or reply.
        if (!$app.querySelector('form.reply.inline, form.edit')) await refreshComments();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const sh = e.target.closest('[data-share-comment]');
    if (sh) { const c = (await store.listComments(p.id, {moduleId: p.moduleId, blogId: p.blogId})).find(x => x.id === sh.dataset.shareComment); if (c) openShare(p, {blog, module: shareModule, comment: c}); return; }
    const rp = e.target.closest('[data-reply-to]');
    if (rp) {   // the reply box opens under the thread's first comment; one box at a time
      $app.querySelectorAll('.reply-slot').forEach(s => { s.innerHTML = ''; });
      const slot = $app.querySelector(`.reply-slot[data-slot="${CSS.escape(rp.dataset.replyTo)}"]`); if (!slot) return;
      slot.innerHTML = `<form class="reply inline" data-parent="${esc(rp.dataset.replyTo)}"><span class="avatar">${esc((u.penName || '?')[0].toUpperCase())}</span><div class="reply-box"><textarea name="body" required maxlength="4000" placeholder="Reply to ${esc(rp.dataset.replyName)}…"></textarea><p class="reply-actions"><button type="submit" class="btn primary small">Post reply</button><button type="button" class="btn small" data-cancel-reply>Cancel</button></p></div></form>`;
      slot.querySelector('textarea').focus();
      return;
    }
    if (e.target.closest('[data-cancel-reply]')) { e.target.closest('.reply-slot').innerHTML = ''; return; }
    const ed = e.target.closest('[data-edit-comment]');
    if (ed) {   // the comment's text becomes a box in place; Save writes it back, Cancel redraws the list
      const box = ed.closest('.comment'), body = box.querySelector(':scope > .c-body'); if (!body || box.querySelector(':scope > form.edit')) return;
      const text = (await store.listComments(p.id, {moduleId: p.moduleId, blogId: p.blogId})).find(x => x.id === ed.dataset.editComment)?.body ?? '';
      body.hidden = true; box.querySelector(':scope > .c-actions').hidden = true;
      body.insertAdjacentHTML('afterend', `<form class="edit" data-edit="${esc(ed.dataset.editComment)}"><div class="reply-box"><textarea name="body" required maxlength="4000"></textarea><p class="reply-actions"><button type="submit" class="btn primary small">Save</button><button type="button" class="btn small" data-cancel-edit>Cancel</button></p></div></form>`);
      const ta = box.querySelector(':scope > form.edit textarea'); ta.value = text; ta.focus(); ta.setSelectionRange(text.length, text.length);
      return;
    }
    if (e.target.closest('[data-cancel-edit]')) { await refreshComments(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    try {
      if (act === 'delete') { if (!confirm('Delete this post permanently?')) return; try { await store.deletePost(p.id); } catch (err) { return toast(err.message, 'error'); } toast('Post deleted.'); navigate('/'); return; }
      if (act === 'publish') {
        if (p.status === 'draft' && !can(u,'approve',p,context)) {
          const current = await store.getQuestionnaires(p.blogId);
          if (current?.preBlog?.enabled || current?.postBlog?.enabled) {
            navigate('/edit/' + encodeURIComponent(p.id)); return;
          }
        }
        await store.savePost({...p, status: 'published'}, u);
      }
      toast('Updated.'); render();
    } catch (err) { toast(err.message, 'error'); }
  };
}
// The comment box: the reader's avatar beside it and, underneath, the blog's reply rules
// (its own, or the site default) folded behind a toggle.
function commentFormHtml(u, blog) {
  const name = blog?.title || 'UCD blog';
  return `<form class="reply"><span class="avatar">${esc((u.penName || '?')[0].toUpperCase())}</span><div class="reply-box"><textarea name="body" required maxlength="4000" placeholder="Write a comment…"></textarea>
    <details class="reply-rules"><summary>${esc(name)} reply rules</summary><div class="rules-box"><b>${esc(name)} reply rules</b><p>${esc(replyRulesOf(blog))}</p></div></details>
    <p class="reply-actions"><button type="submit" class="btn primary">Post comment</button></p></div></form>`;
}
// Threads: a comment and, indented beneath it, the replies to it. A reply to a reply joins the
// same thread (one level), and a reply whose first comment is gone stands on its own.
function threadsHtml(cs, ctx) {
  const ids = new Set(cs.map(c => c.id));
  const tops = cs.filter(c => !c.parentId || !ids.has(c.parentId)).sort((a, b) => a.createdAt - b.createdAt);
  const replies = groupBy(cs.filter(c => c.parentId && ids.has(c.parentId)), c => c.parentId);
  return tops.map(c => commentHtml(c, ctx, (replies[c.id] || []).sort((a, b) => a.createdAt - b.createdAt))).join('') || (ctx.canReply || ctx.u ? '' : '<p class="muted">The discussion is for the author’s classmates and their instructors. Log in to read it.</p>');
}
function commentHtml(c, {u, p, blog, canReply, canLike}, replies = null) {
  const likedBy = c.likedBy || [], liked = !!u && likedBy.includes(u.uid), saved = !!u && (u.bookmarkedComments || []).includes(c.id);
  const byAuthor = p && c.authorId !== p.authorId && likedBy.includes(p.authorId);   // the post's author liked this comment
  const thread = replies ? c.id : c.parentId;   // an orphaned reply starts a new thread
  return `<div class="comment${replies ? '' : ' is-reply'}" id="c-${esc(c.id)}">
    <div class="who"><span class="avatar">${esc((c.authorName || '?')[0].toUpperCase())}</span><div><b>${esc(c.authorName)}</b> <span class="when">${fmtDateTime(c.createdAt)}</span>${byAuthor ? `<span class="liked-by">${ICON.heart} Liked by ${esc(p.authorName)}</span>` : ''}</div></div>
    <p class="c-body">${esc(c.body)}${c.editedAt ? ' <span class="edited" title="Edited ' + esc(fmtDateTime(c.editedAt)) + '">(edited)</span>' : ''}</p>
    <div class="c-actions">
      <button type="button" class="c-act${liked ? ' on' : ''}" data-like-comment="${esc(c.id)}" aria-pressed="${liked}" ${canLike ? '' : 'disabled'}>${ICON.heart}<span>Like${likedBy.length ? ` (${likedBy.length})` : ''}</span></button>
      ${canReply ? `<button type="button" class="c-act" data-reply-to="${esc(thread)}" data-reply-name="${esc(c.authorName)}">${ICON.comment}<span>Reply${replies?.length ? ` (${replies.length})` : ''}</span></button>` : replies?.length ? `<span class="c-act muted">${ICON.comment}<span>${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}</span></span>` : ''}
      <button type="button" class="c-act star${saved ? ' on' : ''}" data-bookmark-comment="${esc(c.id)}" aria-pressed="${saved}" ${u && !u.preview ? '' : 'disabled'} title="${saved ? 'Bookmarked: find it on your profile' : 'Bookmark this comment'}">${ICON.star}<span>${saved ? 'Saved' : 'Save'}</span></button>
      <div class="c-tools">
        ${u && can(u, 'editComment', c, S) ? `<button type="button" class="c-act" data-edit-comment="${esc(c.id)}">Edit</button>` : ''}
        ${u && can(u, 'deleteComment', {...c, blogId: p?.blogId}, S) ? `<button type="button" class="c-act danger" data-del-comment="${esc(c.id)}">Delete</button>` : ''}
        <button type="button" class="c-act" data-share-comment="${esc(c.id)}">${ICON.share}<span>Share</span></button>
      </div>
    </div>
    ${replies ? `<div class="reply-slot" data-slot="${esc(c.id)}"></div>${replies.length ? `<div class="replies">${replies.map(r => commentHtml(r, {u, p, blog, canReply, canLike})).join('')}</div>` : ''}` : ''}
  </div>`;
}

// ---------- the writer (laid out like Substack's post editor) ----------
document.addEventListener('click', e => { const pop = document.getElementById('info-pop'); if (pop && !pop.hidden && !e.target.closest('.info-wrap')) { pop.hidden = true; document.getElementById('post-info')?.setAttribute('aria-expanded', 'false'); } });
// Top bar: ‹ back · Saved chip … Preview · Continue. Toolbar. A centred column with
// Title, subtitle, byline and the text. Drafts autosave two seconds after a change.
// The featured image is a card: the canvas thumbnail and the share sheet, never the post itself.
const FEATURED_MAX = 800;
// Continue opens the details step (featured image, category, organisation(s), industries,
// tags, word target, checklist) whose button is Publish: every one of those is needed
// before a post goes live; Preview shows the post as readers
// see it on a phone or a desktop, with Share and Done.
async function editorView(id, moduleId) {
  const entryRoute = route();
  const u = user();
  if (!u) { $app.innerHTML = `<p class="empty">Log in to write a post.</p>`; if (store.mode === 'firebase') openAuthModal(); return; }
  let p = id ? await store.getPost(id) : null;
  if (id && !p) { $app.innerHTML = `<p class="empty">That post does not exist.</p>`; return; }
  moduleId = p?.moduleId || moduleId;
  if (!moduleId) {
    // No module named: a student with one module goes straight to it, otherwise choose.
    const mine = (await store.listMyModules()).filter(m => m.blogId);
    if (mine.length === 1) { navigate('/write/' + mine[0].id, {replace: true}); return; }
    await myModules(); return;
  }
  const module = await store.getModule(moduleId);
  if (!module) { $app.innerHTML = '<p class="empty">Module not found.</p>'; return; }
  const blog = (await store.getBlog(module.blogId)) || {title: 'Blog', categories: [], checklist: []};
  const context = {...S, ...module, allowComments: blog.allowComments !== false};
  if (p && !can(u, 'edit', p, context)) { $app.innerHTML = `<p class="empty">${p.status === 'published' && pastDeadline(context) ? `This post is published and the module deadline (${fmtDeadline(context.deadline)}) has passed, so it stays as it is. <a href="${postPath(p)}">Read it</a>` : 'You cannot edit this post.'}</p>`; return; }
  if (!p && !can(u, 'write', {moduleId, blogId: module.blogId}, context)) { $app.innerHTML = `<p class="empty">Submissions are closed for ${esc(module.title)}.</p>`; return; }
  if (store.mode === 'firebase' && !u.emailVerified) { $app.innerHTML='<p class="empty">Verify your sign-in email before writing. Use the account menu to resend or refresh verification.</p>';return; }
  if (!p && rank(u.role) < 1) {
    const joined = (await store.listMyModules()).some(m=>m.id===moduleId);
    if(!joined){$app.innerHTML=`<p class="empty">Join this module before writing. <a href="/${esc(module.blogId)}">Open the blog</a></p>`;return;}
  }
  const studentAuthor = !can(u,'approve',{moduleId,blogId:module.blogId},context);
  async function beforeWriting(current, showCanvas) {
    if (!current?.preBlog?.enabled || (!u.preview && await store.hasResponse(module.blogId,'preBlog'))) return true;
    if (showCanvas) {
      liveView = 'questionnaire';
      renderHeader(route(),blog);
      await blogCanvas(module.blogId,blog);
    }
    const {askQuestionnaire} = await import('./questionnaires.js');
    if (showCanvas && route() !== entryRoute) return false;
    const confirmed = await askQuestionnaire('preBlog',current.preBlog,
      u.preview ? null : data=>store.submitPreBlog(moduleId,module.blogId,data),'Submit and start writing');
    return confirmed || !!u.preview;
  }
  if (studentAuthor && (!p || p.status === 'draft')) {
    const current = await store.getQuestionnaires(module.blogId,['preBlog']);
    if (!current || !await beforeWriting(current,true)) {
      if (route() === entryRoute) navigate('/'+module.blogId,{replace:true});
      return;
    }
    if (route() !== entryRoute) return;
    if (liveView === 'questionnaire') renderHeader();
  }
  p = p || {moduleId, title: '', body: '', category: '', organisation: '', industries: [], tags: [], featuredImage: '', status: 'draft', excerpt: ''};
  const draft = {...p, title: p.title === 'Untitled draft' ? '' : (p.title || ''), tags: [...(p.tags || [])], industries: (p.industries || []).filter(s => INDUSTRIES.some(i => i.slug === s))};   // the placeholder title is for the database only
  // Every author's own post is tracked, the admin's and an instructor's included (the rules admit a module's staff as well as its members).
  // Not in a preview: the store refuses every write there, the post's saves included, so there is nothing to record.
  const trackTime=store.mode==='firebase'&&!u.preview&&(!p.authorId||p.authorId===u.uid);
  if(trackTime&&!p.id){p.id=newId();draft.id=p.id;}
  const previousWritingSeconds=0;
  let writingTimer;
  const approver = can(u, 'approve', draft, context), needsReview = context.requireApproval && !approver;
  const hasCats = (blog.categories || []).length > 0, catLabel = blog.categoryLabel || 'Category', orgLabel = blog.organisationLabel || '';
  let dirty = false, saving = false, ed, saveTimer = null, revision = 0, pendingStatus = null;
  const targetText = blog.minWords && blog.maxWords ? `${blog.minWords}–${blog.maxWords}` : `up to ${blog.maxWords}`;
  const req = '<abbr class="req" title="Needed before you publish">*</abbr>';   // marks the details a post must have to be published
  liveView = 'editor';

  $app.innerHTML = `<div class="writer">
    <div class="writer-bar">
      <a class="icon-btn" href="/${esc(module.blogId)}" aria-label="Back to the blog" title="Back to the blog"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg></a>
      <span class="save-chip" id="save-chip" data-state="${id ? (draft.status === 'published' ? 'published' : 'saved') : 'new'}"><i></i><span>${id ? (draft.status === 'published' ? 'Published' : draft.status === 'pending' ? 'Submitted' : 'Saved') : 'New draft'}</span></span>
      <span class="grow"></span>
      <button type="button" class="btn ghost" id="preview">Preview</button>
      <button type="button" class="btn accent" id="continue">${draft.status === 'published' ? 'Update' : 'Continue'}</button>
    </div>
    <div id="editor"></div>
    <div class="writer-foot"><div class="info-wrap"><button type="button" class="icon-btn boxed" id="post-info" aria-label="Post info" title="Post info" aria-expanded="false"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg></button><div class="info-pop" id="info-pop" hidden></div></div><span class="wc-line" id="wc-line"></span><span class="grow"></span><button type="button" class="btn ghost small" id="details">Post details</button></div>
  </div>
  <dialog class="sheet" id="sheet"><form method="dialog" class="sheet-form" onsubmit="return false"><button type="button" class="close" data-close aria-label="Close">×</button>
    <h2>${draft.status === 'published' ? 'Update your post' : needsReview ? 'Submit for review' : 'Ready to publish?'}</h2>
    <p class="muted small">${esc(blog.title)} · ${esc(module.code || module.title)}${module.deadline ? ' · deadline ' + fmtDeadline(module.deadline) : ''}</p>
    <div class="sheet-grid">
      <div>
        <h3>Featured image${req}</h3>
        <img class="thumb-preview" id="thumb" src="${esc(draft.featuredImage || '')}" alt="" ${draft.featuredImage ? '' : 'hidden'}>
        <div class="actions"><button type="button" class="btn small" id="pick-image">Upload image</button><button type="button" class="btn small" id="remove-image" ${draft.featuredImage ? '' : 'hidden'}>Remove</button></div>
        <input type="file" id="image-file" accept="image/*" hidden>
        <p class="hint">Shown on the blog canvas card only; it is not added to the post itself.</p>
        ${hasCats ? `<label class="field">${esc(catLabel)}${req}<select id="category"><option value="">Choose…</option>${blog.categories.map(c => `<option value="${esc(c.slug)}" ${draft.category === c.slug ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
        ${orgLabel ? `<label class="field">${esc(orgLabel)}${req}<input id="organisation" maxlength="160" value="${esc(draft.organisation || '')}" placeholder="e.g. Ryanair, or Ryanair, Aer Lingus"><p class="hint">Separate several organisations with commas.</p></label>` : ''}
        <div class="field industries-field"><label for="industry-pick">Industries${req}</label><select id="industry-pick" aria-label="Add an industry"></select><div class="industry-chips" id="industry-chips" role="list" aria-label="Selected industries"></div><p class="hint">Pick up to ${MAX_INDUSTRIES} industries your post relates to. Readers can filter the blog by industry.</p></div>
        <label class="field">Tags${req}<input id="tags" value="${esc(draft.tags.join(', '))}" placeholder="Climate Action, ESG, Supply Chain"><p class="hint">Comma-separated keywords readers browse by.</p></label>
        <p class="hint"><abbr class="req" title="Needed before you publish">*</abbr> needed before you publish. A draft saves without them.</p>
      </div>
      <div>
        ${blog.maxWords ? `<h3>Length</h3><div class="wc"><span><b id="wc">0</b> words</span><span class="muted">target ${targetText}</span></div><div class="meter" id="meter"><i style="width:0"></i></div><p class="hint" id="wc-hint"></p>` : ''}
        ${(blog.checklist || []).length ? `<h3>Before you publish</h3><ul class="checklist">${blog.checklist.map((t, i) => `<li><input type="checkbox" id="chk${i}"><label for="chk${i}">${esc(t)}</label></li>`).join('')}</ul>` : ''}
        ${blog.brief ? `<p class="hint"><a href="/${esc(blog.id)}/brief" target="_blank">Read the brief</a></p>` : ''}
      </div>
    </div>
    <div class="actions sheet-actions"><button type="button" class="btn accent" id="publish">${draft.status === 'published' ? 'Update post' : needsReview ? 'Submit for review' : 'Publish'}</button><button type="button" class="btn" id="save-draft">${draft.status === 'published' ? 'Unpublish to draft' : 'Save draft'}</button><button type="button" class="btn ghost" data-close>Back to editing</button></div>
    <p class="status-line" id="status-line"></p></form></dialog>`;

  const $ = sel => document.getElementById(sel);
  const {mountEditor, fillOutline} = await import('./editor.js');
  const extras = blog.outline ? [{label: 'Insert the outline', run: api => { if (!api.isEmpty() && !confirm('Insert the outline at the end of what you have written?')) return; api.appendHTML(fillOutline(blog.outline, orgPhrase(draft.organisation) || 'the organisation', draft.category ? catName(draft.category, {blogId: blog.id}).toLowerCase() : 'the ' + (catLabel || 'topic').toLowerCase())); }}] : [];
  ed = mountEditor($('editor'), {html: draft.body, placeholder: 'Start writing…', extras, onChange: html => { if (html !== draft.body) writingTimer?.activity(); draft.body = html; touched(); }});
  // Title, subtitle and byline sit between the toolbar and the text, as on Substack.
  const authorName = draft.authorName || u.penName || 'student';
  const head = document.createElement('div'); head.className = 'writer-head';
  head.innerHTML = `<textarea class="w-title" id="title" rows="1" placeholder="Title" maxlength="160" aria-label="Title">${esc(draft.title)}</textarea>
    <textarea class="w-subtitle" id="excerpt" rows="1" placeholder="Add a subtitle…" maxlength="300" aria-label="Subtitle">${esc(draft.excerpt || '')}</textarea>
    <div class="w-byline"><span class="avatar">${esc(authorName[0].toUpperCase())}</span><span><b>${esc(authorName)}</b> · ${esc(module.code || module.title)} · ${esc(blog.title)}</span></div>`;
  $('editor').insertBefore(head, $('editor').querySelector('.surface'));
  const grow = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  for (const t of [$('title'), $('excerpt')]) { grow(t); t.addEventListener('input', () => grow(t)); t.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); (t.id === 'title' ? $('excerpt') : ed).focus(); } }); }
  // Reflow after rotation, a font load or returning from the detached preview.
  const fitHead = () => { if (head.isConnected) head.querySelectorAll('textarea').forEach(grow); };
  let headWidth;
  const headSize = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === headWidth) return;
    headWidth = entry.contentRect.width;
    requestAnimationFrame(fitHead);
  });
  headSize.observe(head);
  document.fonts.ready.then(fitHead);
  $('title').oninput = e => { writingTimer?.activity(); draft.title = e.target.value; touched(); };
  $('excerpt').oninput = e => { writingTimer?.activity(); draft.excerpt = e.target.value; touched(); };
  $('category') && ($('category').onchange = e => { draft.category = e.target.value; touched(); });
  $('organisation') && ($('organisation').oninput = e => { draft.organisation = e.target.value; touched(); });
  $('organisation') && ($('organisation').onchange = e => { const v = orgList(e.target.value).join(', '); e.target.value = v; if (v !== draft.organisation) { draft.organisation = v; touched(); } });
  // Industries: a drop-down adds one at a time; each picked industry is a chip with a × to remove it.
  const drawIndustries = () => {
    const full = draft.industries.length >= MAX_INDUSTRIES;
    $('industry-pick').innerHTML = `<option value="">${full ? `Up to ${MAX_INDUSTRIES} industries` : draft.industries.length ? 'Add another industry…' : 'Choose an industry…'}</option>${INDUSTRIES.filter(i => !draft.industries.includes(i.slug)).map(i => `<option value="${i.slug}">${esc(i.name)}</option>`).join('')}`;
    $('industry-pick').disabled = full;
    $('industry-chips').innerHTML = draft.industries.map(s => `<span class="industry-chip" role="listitem">${esc(industryName(s))}<button type="button" data-drop-industry="${s}" aria-label="Remove ${esc(industryName(s))}">×</button></span>`).join('');
  };
  drawIndustries();
  $('industry-pick').onchange = e => { const s = e.target.value; if (s && !draft.industries.includes(s) && draft.industries.length < MAX_INDUSTRIES) { draft.industries = [...draft.industries, s]; touched(); } drawIndustries(); };
  $('industry-chips').onclick = e => { const b = e.target.closest('[data-drop-industry]'); if (!b) return; draft.industries = draft.industries.filter(s => s !== b.dataset.dropIndustry); touched(); drawIndustries(); };
  $('tags').oninput = e => {
    const seen = new Set();
    draft.tags = e.target.value.split(/[,;]/).map(t => t.trim()).filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, 12);
    touched();
  };
  $('tags').onchange = e => { e.target.value = draft.tags.join(', '); };
  $('pick-image').onclick = () => $('image-file').click();
  $('image-file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { draft.featuredImage = await shrinkImage(f, FEATURED_MAX); $('thumb').src = draft.featuredImage; $('thumb').hidden = false; $('remove-image').hidden = false; touched(); } catch (err) { toast(err.message, 'error'); } };
  $('remove-image').onclick = () => { draft.featuredImage = ''; $('thumb').hidden = true; $('remove-image').hidden = true; touched(); };
  $('continue').onclick = $('details').onclick = () => { writingTimer?.pause(); updateMeter(); $('status-line').textContent = ''; $('sheet').showModal(); };
  const settle = async () => { clearTimeout(saveTimer); while (saving) await new Promise(r => setTimeout(r, 100)); };
  $('save-draft').onclick = async () => {
    const wasLive = draft.status === 'published', sheet = $('sheet');
    await settle();
    if (!await save(draft.status === 'pending' ? 'pending' : 'draft') || !sheet.isConnected) return;
    sheet.close();
    toast(wasLive ? 'Saved as a draft. The post is no longer public.' : 'Draft saved.');
    // Returning an older publication to draft can make a new pre-blog form apply.
    if (wasLive && studentAuthor) render();
  };
  $('publish').onclick = async () => {
    const words = wordCount(draft.body);
    if (!draft.title.trim()) return problem('Give your post a title first.', 'title');
    if (!draft.featuredImage) return problem('Upload a featured image for your post\'s card on the blog.', 'pick-image');
    if (hasCats && !draft.category) return problem(`Choose the ${catLabel.toLowerCase()} your post is about.`, 'category');
    if (orgLabel && !orgList(draft.organisation).length) return problem(`Name at least one organisation under “${orgLabel}”.`, 'organisation');
    if (!draft.industries.length) return problem('Pick at least one industry your post relates to.', 'industry-pick');
    if (!draft.tags.length) return problem('Add at least one tag so readers can find your post.', 'tags');
    if (blog.minWords && words < blog.minWords * 0.5 && draft.status !== 'published' && !confirm(`Your post has only ${words} words; the target is ${blog.minWords}–${blog.maxWords}. Publish anyway?`)) return;
    const wasLive = draft.status === 'published';
    const sheet = $('sheet'), publish = $('publish'), saveDraft = $('save-draft');
    const status = needsReview ? 'pending' : 'published';
    publish.disabled = saveDraft.disabled = true;
    try {
      await settle();
      const current = studentAuthor && draft.status === 'draft' ? await store.getQuestionnaires(module.blogId) : null;
      if (!sheet.open) return;
      if (current && !await beforeWriting(current,false)) return;
      const askPost = current?.postBlog?.enabled && (u.preview || !await store.hasResponse(module.blogId,'postBlog'));
      if (!sheet.open) return;
      if (askPost) {
        // Keep the draft safe if the student cancels or the final batch fails.
        if (!u.preview && (dirty || !draft.createdAt && !draft.updatedAt) && !await save('draft')) return;
        const {askQuestionnaire} = await import('./questionnaires.js');
        if (!sheet.open) return;
        const ok = await askQuestionnaire('postBlog',current.postBlog,
          u.preview ? null : data=>save(status,false,data), needsReview ? 'Submit answers and post for review' : 'Submit answers and publish');
        if (!ok) return;
      } else if (!await save(status)) return;
      if (!sheet.isConnected) return;
      sheet.close();
      if (draft.status === 'published') { toast(wasLive ? 'Updated.' : 'Published! Your post is live.'); navigate(postPath(draft)); }
      else { toast('Submitted for review.'); navigate('/mine'); }
    } catch (error) {
      if (sheet.isConnected) problem(error.message);
    } finally {
      publish.disabled = saveDraft.disabled = false;
      if (dirty && draft.status !== 'published' && sheet.isConnected) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(()=>save(draft.status === 'pending' ? 'pending' : 'draft',true),2000);
      }
    }
  };
  $('preview').onclick = () => showPreview();
  // Post info (characters, words, sentences, reading and speaking time), as on Substack.
  const fmtTime = secs => secs < 60 ? `${Math.max(1, Math.round(secs))}s` : `${Math.floor(secs / 60)}m ${Math.round(secs % 60)}s`;
  $('post-info').onclick = () => {
    const pop = $('info-pop'), open = pop.hidden;
    if (!open) { pop.hidden = true; $('post-info').setAttribute('aria-expanded', 'false'); return; }
    const text = plainText(draft.body), words = wordCount(draft.body), sentences = (text.match(/[^.!?…]+[.!?…]+(\s|$)/g) || []).length || (text.trim() ? 1 : 0);
    const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
    pop.innerHTML = `<h4>Post info</h4>${row('Characters', text.length.toLocaleString('en-IE'))}${row('Words', words.toLocaleString('en-IE'))}${row('Sentences', sentences)}<hr>${row('Reading time', fmtTime(words / 220 * 60))}${row('Speaking time', fmtTime(words / 150 * 60))}${blog.maxWords ? `<hr>${row('Target', `${blog.minWords}–${blog.maxWords} words`)}${row('Remaining', words >= blog.minWords ? 'reached' : blog.minWords - words)}` : ''}`;
    pop.hidden = false; $('post-info').setAttribute('aria-expanded', 'true');
  };
  $('sheet').querySelectorAll('[data-close]').forEach(b => b.onclick = () => $('sheet').close());
  function problem(msg, focusId) { $('status-line').textContent = msg; const el = focusId && $(focusId); if (el) { if (!$('sheet').contains(el)) $('sheet').close(); el.focus(); } toast(msg, 'error'); }

  function chip(state, text) { const c = $('save-chip'); if (!c) return; c.dataset.state = state; c.querySelector('span').textContent = text; if (state === 'saved') { c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash'); } }
  function touched() {
    dirty = true; revision++; updateMeter();
    // Published posts are not edited live: changes wait for Update. Drafts autosave after 2 s.
    if (draft.status === 'published') { chip('unsaved', 'Unsaved changes'); return; }
    chip('unsaved', 'Unsaved'); clearTimeout(saveTimer); saveTimer = setTimeout(() => save(draft.status === 'pending' ? 'pending' : 'draft', true), 2000);
  }
  function updateMeter() {
    const w = wordCount(draft.body);
    $('wc-line').textContent = blog.maxWords ? `${w} words · target ${targetText}` : `${w} words`;
    if ($('wc')) {
      const m = $('meter'), pct = Math.min(100, w / blog.maxWords * 100);
      $('wc').textContent = w; m.querySelector('i').style.width = pct + '%';
      m.className = 'meter ' + (w > blog.maxWords ? 'over' : w >= blog.minWords ? 'ok' : '');
      $('wc-hint').textContent = w > blog.maxWords ? `${w - blog.maxWords} over the limit` : w >= blog.minWords ? 'Within the target range' : `${blog.minWords - w} more to reach the minimum`;
    }
  }
  updateMeter();
  async function save(status, quiet = false, postResponse) {
    if (postResponse && saving) throw Error('A save is in progress. Please try again.');
    if (saving) { pendingStatus = status; return false; }   // queued: runs as soon as the current save lands
    saving = true; chip('saving', 'Saving…');
    writingTimer?.sample();
    if (status === 'published' || status === 'pending') { writingTimer?.pause(); void writingTimer?.flush(); }
    const rev = revision; let ok = false;
    try {
      if ((draft.featuredImage || '').length > 160000) { try { draft.featuredImage = await shrinkImage(draft.featuredImage, FEATURED_MAX); if ($('thumb')) $('thumb').src = draft.featuredImage; } catch {} }   // a full-size image from before the card-only change shrinks on its next save
      const saved = await store.savePost({...draft, id: p.id, status, title: draft.title.trim() || 'Untitled draft', excerpt: (draft.excerpt || '').trim()}, u, postResponse);
      p = saved; Object.assign(draft, {id: saved.id, slug: saved.slug, status: saved.status, publishedAt: saved.publishedAt, updatedAt: saved.updatedAt, blogId: saved.blogId, academicYear: saved.academicYear}); if (revision === rev) dirty = false; ok = true;
      chip(status === 'published' ? 'published' : 'saved', status === 'published' ? 'Published' : status === 'pending' ? 'Submitted' : 'Saved');
      if (liveView !== 'editor') return ok;   // the save landed after the writer was left: nothing to repaint, and never rewrite another page's URL
      if ($('continue')) $('continue').textContent = status === 'published' ? 'Update' : 'Continue';
      if (!id && !route().startsWith('/edit/')) rewrite('/edit/' + saved.id);   // the new draft's own address, without re-rendering
      if ($('publish')) $('publish').textContent = draft.status === 'published' ? 'Update post' : needsReview ? 'Submit for review' : 'Publish';
      if ($('save-draft')) $('save-draft').textContent = draft.status === 'published' ? 'Unpublish to draft' : 'Save draft';
      if (revision !== rev) { chip('unsaved', 'Unsaved'); if (draft.status !== 'published') { clearTimeout(saveTimer); saveTimer = setTimeout(() => save(draft.status === 'pending' ? 'pending' : 'draft', true), 1500); } }
    } catch (e) {
      chip('error', 'Not saved');
      if (postResponse) throw e;
      if (!quiet && $('status-line')) $('status-line').textContent = e.message;
      toast(e.message, 'error');
    }
    finally { saving = false; }
    if (pendingStatus) { const next = pendingStatus; pendingStatus = null; return save(next, true); }
    return ok;
  }
  // Preview: the post as readers will see it, on a phone or a desktop. The editor
  // is detached while the preview shows and put back untouched on Done.
  function showPreview() {
    const editorRoot = $app.firstElementChild, sheet = $('sheet');
    const words = wordCount(draft.body);
    const shell = document.createElement('div'); shell.className = 'preview-shell';
    shell.innerHTML = `<div class="preview-bar"><div class="seg" role="tablist"><button type="button" role="tab" data-dev="mobile" aria-selected="true">Mobile</button><button type="button" role="tab" data-dev="desktop" aria-selected="false">Desktop</button></div><span class="muted small">This is how readers will see your post.</span><span class="grow"></span><button type="button" class="btn ghost" id="pv-share">Share</button><button type="button" class="btn accent" id="pv-done">Done</button></div>
      <div class="preview-stage mobile"><div class="device"><div class="device-bar"><span>9:41</span><i></i><span>●●●</span></div><div class="device-chrome"><span class="dots"><i></i><i></i><i></i></span><span class="url">${esc(location.host + location.pathname)}</span></div><div class="device-screen"><div class="mini-mast">${esc(S.title)}</div><article class="post">${articleHtml({...draft, authorName, authorId: draft.authorId || u.uid, publishedAt: draft.publishedAt || Date.now()}, {blog, words, me: u, preview: true})}</article></div></div></div>`;
    $app.replaceChildren(shell, sheet);
    enhance(shell.querySelector('.post .body'), {preview: true, post: draft});
    shell.querySelectorAll('[data-dev]').forEach(b => b.onclick = () => { shell.querySelectorAll('[data-dev]').forEach(x => x.setAttribute('aria-selected', x === b)); shell.querySelector('.preview-stage').className = 'preview-stage ' + b.dataset.dev; });
    shell.querySelector('#pv-done').onclick = () => $app.replaceChildren(editorRoot, sheet);
    shell.querySelector('#pv-share').onclick = async () => draft.status === 'published' && draft.slug ? openShare(draft, {blog: blogOf(draft.blogId), module: draft.moduleId ? await store.getModule(draft.moduleId) : null}) : toast('Publish first, then share the public link.');
  }
  const leave = e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  addEventListener('beforeunload', leave);
  const stop = () => { headSize.disconnect(); writingTimer?.stop();clearTimeout(saveTimer); removeEventListener('beforeunload', leave);removeEventListener('pagehide',stop); removeEventListener('routechange', stop); liveView = null; };
  addEventListener('routechange', stop);   // in-page anchors (#comments, #fn-3) change the hash, not the route, so they keep the editor
  addEventListener('pagehide',stop);
  if(trackTime)writingTimer=startWritingTimer({uid:u.uid,postId:p.id,moduleId,store,baseSeconds:previousWritingSeconds,isEditing:()=>!!document.getElementById('editor')&&!document.getElementById('sheet')?.open});
}

// ---------- my posts ----------
async function mine() {
  const u = user();
  if (!u) { $app.innerHTML = `<p class="empty">Log in to see your posts.</p>`; return; }
  const posts = (await store.listPosts({authorId: u.uid})).sort(by('updatedAt'));
  $app.innerHTML = `<h1 class="page-title">My posts &amp; drafts</h1><p class="page-sub">Writing as <b>${esc(u.penName)}</b>. <a href="/profile">Edit profile</a></p>
    <p class="actions"><a class="btn primary" href="/write">Write a new post</a><a class="btn" href="/my-modules">My modules</a></p>
    ${posts.length ? `<table class="list"><thead><tr><th>Title</th><th>Blog</th><th>Status</th><th>Words</th><th>Megatrend</th><th>Updated</th><th></th></tr></thead><tbody>
      ${posts.map(p => `<tr><td><a href="/edit/${encodeURIComponent(p.id)}">${esc(p.title)}</a></td><td>${esc(blogOf(p)?.title || '')}</td><td><span class="badge ${p.status}">${p.status}</span></td><td>${postWords(p)}</td><td>${esc(catName(p.category, p))}</td><td>${fmtDateTime(p.updatedAt)}</td>
        <td class="actions"><a href="/edit/${encodeURIComponent(p.id)}">Edit</a>${p.status === 'published' ? ` <a href="${postPath(p)}">View</a>` : ''}${can(u, 'delete', p, S) ? ` <button class="linkish danger" data-del="${esc(p.id)}">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table>` : `<p class="empty">You have not written anything yet.</p>`}`;
  $app.onclick = async e => { const b = e.target.closest('[data-del]'); if (b && confirm('Delete this post?')) { try { await store.deletePost(b.dataset.del); } catch (err) { return toast(err.message, 'error'); } toast('Deleted.'); mine(); } };
}

async function profileView() {
  const u = user();
  if (!u) { $app.innerHTML = `<p class="empty">Log in to edit your profile.</p>`; return; }
  const student = u.registrationKind !== 'teacher' && u.registrationKind !== 'instructor' && u.role === 'student';
  const f = (name, label, hint = '', type = 'text') => `<label class="field">${label}<input name="${name}" type="${type}" value="${esc(u[name] || '')}" maxlength="${name === 'studentId' ? 40 : 120}" ${student && (name === 'studentId' || name === 'contactEmail' || name === 'firstName' || name === 'lastName' || name === 'affiliation') ? 'required' : ''}>${hint ? `<p class="hint">${hint}</p>` : ''}</label>`;
  if (u.preview) { $app.innerHTML = `<p class="empty">Your profile is not part of a preview. <button class="btn small" data-exit-preview>Return to your own view</button></p>`; return; }
  $app.innerHTML = `<div class="guide"><p class="page-sub crumb"><a href="/my-modules">My modules</a></p><h1 class="page-title">Your profile</h1><p class="page-sub">Role: <b>${esc(roleLabel(u.role))}</b>${u.email ? ` · signed in as ${esc(u.email)}` : ''}</p>
    <form id="profile" class="two-col">
      <div>${f('firstName', 'First name')}${f('lastName', 'Last name')}</div>
      <div>${f('contactEmail', 'University email', 'Your university contact address, separate from your Google sign-in email.', 'email')}${u.registrationKind !== 'teacher' && u.role === 'student' ? f('studentId', 'University ID', 'Seen only by you and your module teachers.') : ''}${f('affiliation', 'School / university')}${f('website', 'Website (optional)', '', 'url')}<label class="field">LinkedIn profile (optional)<span class="field-row"><input name="linkedin" value="${esc(u.linkedin || '')}" maxlength="200" placeholder="linkedin.com/in/your-name" autocomplete="off"><button type="button" class="btn small" id="linkedin-btn">${u.linkedin ? 'Open profile' : 'Connect LinkedIn'}</button></span><p class="hint">Connect opens your own LinkedIn profile in a new tab: copy its address into this field and save. Once saved, the button opens your profile.</p></label><label class="field">Short bio (optional)<textarea name="bio" maxlength="400" rows="3">${esc(u.bio || '')}</textarea></label></div>
      <div class="actions"><button class="btn primary">Save profile</button></div></form>
    <section class="bookmarks" id="bookmarks" aria-live="polite"><h2>Bookmarks</h2><p class="muted">Loading your bookmarks…</p></section></div>`;
  const badLinkedin = () => toast('That is not a LinkedIn profile address. It should look like linkedin.com/in/your-name.', 'error');
  const li = $app.querySelector('[name=linkedin]'), liBtn = $app.querySelector('#linkedin-btn');
  li.oninput = () => { liBtn.textContent = li.value.trim() ? 'Open profile' : 'Connect LinkedIn'; };
  liBtn.onclick = () => {   // with an address: open that profile; without one: LinkedIn's own shortcut to the signed-in member's profile, to copy the address from
    const url = linkedinUrl(li.value); if (url === null) return badLinkedin();
    if (url) li.value = url;
    window.open(url || 'https://www.linkedin.com/in/me/', '_blank', 'noopener');
  };
  document.getElementById('profile').onsubmit = async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    d.linkedin = linkedinUrl(d.linkedin); if (d.linkedin === null) return badLinkedin();
    delete d.penName;   // the pen name is generated by the site when the account is created and is never edited here
    try { await store.saveProfile(u.uid, d); toast('Profile saved.'); renderHeader(); } catch (err) { toast(err.message, 'error'); }
  };
  bookmarksSection($app.querySelector('#bookmarks'), u);
}

// ---------- bookmarks ----------
// The posts and comments a reader starred (two id lists on their profile), shown with the
// people who wrote them: a row of person chips narrows both lists to one author. A post that
// was unpublished, deleted or is out of the reader's reach is left out, as are its comments.
async function bookmarksSection(el, u) {
  let picked = '';   // a person's uid, or '' for everyone
  const [posts, comments] = await Promise.all([
    Promise.all((u.bookmarkedPosts || []).map(id => store.getPost(id, {light: true}).catch(() => null))).then(rows => rows.filter(p => p && p.status === 'published')),
    Promise.all((u.bookmarkedComments || []).map(id => store.getComment(id).catch(() => null))).then(rows => rows.filter(Boolean)),
  ]);
  const postsOf = Object.fromEntries(posts.map(p => [p.id, p]));
  await Promise.all([...new Set(comments.map(c => c.postId))].filter(id => !postsOf[id]).map(async id => { postsOf[id] = await store.getPost(id, {light: true}).catch(() => null); }));
  const data = {posts, comments: comments.filter(c => postsOf[c.postId]?.status === 'published')};
  const count = s => [s.posts ? `${s.posts} post${s.posts === 1 ? '' : 's'}` : '', s.comments ? `${s.comments} comment${s.comments === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  const draw = () => {
    const people = {};
    const add = (uid, name, k) => { if (!uid) return; const x = people[uid] ||= {uid, name: name || 'student', posts: 0, comments: 0}; x[k]++; };
    data.posts.forEach(p => add(p.authorId, p.authorName, 'posts')); data.comments.forEach(c => add(c.authorId, c.authorName, 'comments'));
    const who = Object.values(people).sort((a, b) => (b.posts + b.comments) - (a.posts + a.comments) || a.name.localeCompare(b.name));
    if (picked && !people[picked]) picked = '';
    const ps = data.posts.filter(p => !picked || p.authorId === picked).sort(by('publishedAt'));
    const cs = data.comments.filter(c => !picked || c.authorId === picked).sort(by('createdAt'));
    const byPost = groupBy(cs, c => c.postId);
    el.innerHTML = `<h2>Bookmarks</h2><p class="page-sub">The posts and comments you starred, and the people who wrote them.</p>
      ${!data.posts.length && !data.comments.length ? `<p class="muted empty-bm">Nothing bookmarked yet. The ${ICON.star} on a post, or <b>Save</b> under a comment, keeps it here.</p>` : `
      <div class="bm-people" role="group" aria-label="People"><button type="button" class="chip${picked ? '' : ' on'}" data-person="" aria-pressed="${!picked}">Everyone <span class="n">${count({posts: data.posts.length, comments: data.comments.length})}</span></button>${who.map(x => `<button type="button" class="chip${picked === x.uid ? ' on' : ''}" data-person="${esc(x.uid)}" aria-pressed="${picked === x.uid}"><span class="avatar">${esc((x.name || '?')[0].toUpperCase())}</span>${esc(x.name)} <span class="n">${count(x)}</span></button>`).join('')}</div>
      ${picked ? `<p class="muted bm-pick">Showing what <a href="/author/${esc(picked)}"><b>${esc(people[picked].name)}</b></a> wrote. <button type="button" class="linkish" data-person="">Show everyone</button></p>` : ''}
      ${ps.length ? `<h3>Posts <span class="n">${ps.length}</span></h3><ul class="bm-list">${ps.map(p => `<li><a class="t" href="${postPath(p)}">${esc(p.title || 'Untitled')}</a><span class="muted">by <a href="/author/${esc(p.authorId || '')}">${esc(p.authorName || 'student')}</a>${blogOf(p) ? ` · ${esc(blogOf(p).title)}` : ''} · ${fmtDate(p.publishedAt || p.updatedAt)}</span><span class="grow"></span><button type="button" class="linkish" data-unstar-post="${esc(p.id)}">Remove</button></li>`).join('')}</ul>` : ''}
      ${cs.length ? `<h3>Comments <span class="n">${cs.length}</span></h3>${Object.entries(byPost).map(([pid, rows]) => { const p = postsOf[pid]; return `<p class="bm-on">On <a href="${postPath(p)}">${esc(p.title || 'Untitled')}</a> <span class="muted">by ${esc(p.authorName || 'student')}</span></p><ul class="bm-list">${rows.map(c => `<li><span class="avatar">${esc((c.authorName || '?')[0].toUpperCase())}</span><a href="/author/${esc(c.authorId || '')}"><b>${esc(c.authorName || 'student')}</b></a><span class="muted">${fmtDateTime(c.createdAt)}</span><span class="grow"></span><a href="${postPath(p)}#c-${esc(c.id)}">Open</a><button type="button" class="linkish" data-unstar-comment="${esc(c.id)}">Remove</button><p class="c-body">${esc(c.body.length > 280 ? c.body.slice(0, 280).trimEnd() + '…' : c.body)}</p></li>`).join('')}</ul>`; }).join('')}` : ''}`}`;
  };
  draw();
  if (location.hash === '#bookmarks') el.scrollIntoView();
  el.onclick = async e => {
    const who = e.target.closest('[data-person]'); if (who) { picked = who.dataset.person; draw(); return; }
    const up = e.target.closest('[data-unstar-post]'), uc = e.target.closest('[data-unstar-comment]'); if (!up && !uc) return;
    try { await store.toggleBookmark(up ? 'post' : 'comment', up ? up.dataset.unstarPost : uc.dataset.unstarComment); } catch (err) { return toast(err.message, 'error'); }
    if (up) data.posts = data.posts.filter(p => p.id !== up.dataset.unstarPost); else data.comments = data.comments.filter(c => c.id !== uc.dataset.unstarComment);
    toast('Bookmark removed.'); draw();
  };
}

// ---------- instructor area ----------
// One page at /instructor: the counts, posts by module and academic year, what the
// blog stores (for the admin) and the roster and invitation records of the modules
// an instructor teaches and the blogs they own, narrowed by blog, module and
// academic year (?blog=&module=&year=). The old /review address and its tabs redirect here.
async function lecturer(_tab = '', query = '') {
  const u = user();
  const q = new URLSearchParams(query || ''), moduleId = q.get('module') || '', blogId = q.get('blog') || '', year = q.get('year') || '';
  if (!u || rank(u.role) < 1) { $app.innerHTML = `<p class="empty">Instructor access required.</p>`; return; }
  if (_tab === 'peer') {
    if (u.role !== 'lecturer' || !u.peerAccess || u.preview) { $app.innerHTML = '<p class="empty">Page unavailable.</p>'; return; }
    await (await import('./peer-review.js')).renderInstructorPeer($app); return;
  }
  if (_tab === 'grading') {
    if (u.role !== 'admin' && (!u.aiGrading || u.preview)) { $app.innerHTML = '<p class="empty">Page unavailable.</p>'; return; }
    liveView = 'grading'; await renderGrading($app,{moduleId,embedded:true}); return;
  }
  const canRoster = !moduleId || u.role === 'admin' || (u.managedModuleIds || []).includes(moduleId);   // blog owners see posts of guest modules, not their rosters
  const liveRoster = store.mode === 'firebase';   // the live roster and invitation records (people.js) load their own data
  let [posts, users, allModules] = await Promise.all([store.listAllPosts(), canRoster ? store.listUsers(moduleId) : Promise.resolve([]), store.listModules()]);
  const teachingModules = allModules.filter(m => u.role === 'admin' || m.teacherIds.includes(u.uid) || (u.managedBlogIds || []).includes(m.blogId));
  const myBlogs = BLOGS.filter(b => u.role === 'admin' || b.teacherIds.includes(u.uid) || teachingModules.some(m => m.blogId === b.id));
  const modOf = id => allModules.find(m => m.id === id);
  const years = [...new Set(posts.map(p => p.academicYear).filter(Boolean))].sort().reverse();
  const scope = posts.filter(p => (!blogId || p.blogId === blogId) && (!moduleId || p.moduleId === moduleId));
  posts = scope.filter(p => !year || p.academicYear === year);
  const qs = patch => { const o = {blog: blogId, module: moduleId, year, ...patch}; const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString(); return s ? '?' + s : ''; };
  const pending = posts.filter(p => p.status === 'pending');
  const reviewPosts = `<section id="posts"><h2>Posts</h2>${posts.length ? `<table class="list"><thead><tr><th>Post</th><th>Status</th></tr></thead><tbody>${posts.map(p => `<tr><td><a href="${esc(p.status === 'published' ? postPath(p) : '/edit/' + p.id)}">${esc(p.title || 'Untitled draft')}</a></td><td>${esc(p.status)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No posts match these filters.</p>'}</section>`;
  const stats = `<div class="stats"><div class="stat"><b>${posts.filter(p => p.status === 'published').length}</b><span>published</span></div><div class="stat"><b>${posts.filter(p => p.status === 'draft').length}</b><span>drafts</span></div><div class="stat"><b>${pending.length}</b><span>awaiting review</span></div><div class="stat"><b>${users.filter(x => x.role === 'student' || !x.role).length}</b><span>students</span></div><div class="stat"><b>${Math.round(posts.filter(p => p.status === 'published').reduce((s, p) => s + postWords(p), 0) / Math.max(1, posts.filter(p => p.status === 'published').length))}</b><span>avg words</span></div></div>`;
  // Posts per module and academic year, for the whole scope (before the year filter).
  const cells = groupBy(scope, p => (p.moduleId || '?') + '|' + (p.academicYear || '—'));
  const summaryYears = [...new Set(scope.map(p => p.academicYear || '—'))].sort().reverse();
  const summaryModules = [...new Set(scope.map(p => p.moduleId))];
  const summary = summaryModules.length ? `<table class="list compact"><thead><tr><th>Posts by module and year</th>${summaryYears.map(y => `<th><a href="/instructor${qs({year: y === '—' ? '' : y})}">${esc(y)}</a></th>`).join('')}<th>Total</th></tr></thead><tbody>${summaryModules.map(mid => { const m = modOf(mid); return `<tr><td><a href="/instructor${qs({module: mid})}">${esc(m ? [m.code, m.title].filter(Boolean).join(' ') : mid)}</a></td>${summaryYears.map(y => `<td>${(cells[mid + '|' + y] || []).filter(p => p.status === 'published').length}<span class="muted small"> / ${(cells[mid + '|' + y] || []).length}</span></td>`).join('')}<td><b>${scope.filter(p => p.moduleId === mid && p.status === 'published').length}</b><span class="muted small"> / ${scope.filter(p => p.moduleId === mid).length}</span></td></tr>`; }).join('')}</tbody></table><p class="hint">published / all posts</p>` : '';
  // The roster. On the live site people.js draws the roster and invitation records into #roster;
  // the local prototype has no such records and lists the students of the scope instead.
  let roster = '';
  if (!liveRoster && blogId && !moduleId && canRoster) { const lists = await Promise.all(teachingModules.filter(m => m.blogId === blogId && (u.role === 'admin' || (u.managedModuleIds || []).includes(m.id))).map(m => store.listUsers(m.id))); users = [...new Map(lists.flat().map(x => [x.uid, x])).values()]; }
  if (!liveRoster) { const students = users.filter(x => rank(x.role || 'student') === 0); const count = groupBy(posts, p => p.authorId); roster = pageHead('Module roster', 'Who is behind each pen name.', true) + `<table class="list sortable"><thead><tr><th>Pen name</th><th>Name</th><th>Student no.</th><th>E-mail</th><th>Programme</th><th>Role</th><th>Posts</th><th data-nosort>Delete</th></tr></thead><tbody>${students.sort((a, b) => rank(b.role) - rank(a.role) || (a.penName || '').localeCompare(b.penName || '')).map(x => `<tr><td><b>${esc(x.penName || '—')}</b></td><td>${esc([x.firstName, x.lastName].filter(Boolean).join(' '))}</td><td>${esc(x.studentId || '')}</td><td>${esc(x.email || x.contactEmail || '')}</td><td>${esc(x.affiliation || '')}</td><td>${esc(roleLabel(x.role || 'student'))}</td><td>${(count[x.uid] || []).filter(p => p.status === 'published').length} / ${(count[x.uid] || []).length}</td><td><button type="button" class="linkish danger" data-del-member="${esc(x.uid)}" data-label="${esc([x.firstName, x.lastName].filter(Boolean).join(' ') || x.penName || '')}">Delete</button></td></tr>`).join('')}</tbody></table>`; }
  const sel = (id, label, rows, value, all) => `<label class="field">${label}<select id="${id}"><option value="">${all}</option>${rows.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  $app.innerHTML = `<div class="area-head"><h1 class="page-title">Instructor area</h1><p class="page-sub">Posts and rosters for your modules, by blog, module and academic year.</p>
    ${u.peerAccess && u.role==='lecturer' ? '<a class="btn" href="/instructor/peer">Peer review</a>' : ''}
    ${u.aiGrading && !u.preview ? '<p><a class="btn" href="/instructor/grading">AI grading</a></p>' : ''}
    <div class="review-filters">${sel('review-blog', 'Blog', myBlogs.map(b => [b.id, b.title]), blogId, 'All my blogs')}${sel('review-module', 'Module', teachingModules.filter(m => !blogId || m.blogId === blogId).map(m => [m.id, [m.code, m.title].filter(Boolean).join(' ') + (m.academicYear ? ` (${m.academicYear})` : '')]), moduleId, 'All modules')}${sel('review-year', 'Academic year', years.map(y => [y, y]), year, 'All years')}</div></div>
    <div class="area-body">${stats}${summary}${reviewPosts}${u.role === 'admin' ? '<div id="storage" class="storage muted">Measuring what the blog stores…</div>' : ''}<div id="roster">${roster}</div></div>`;
  const go = patch => { navigate('/instructor' + qs(patch)); };
  $app.querySelector('#review-blog').onchange = e => go({blog: e.target.value, module: ''});
  $app.querySelector('#review-module').onchange = e => go({module: e.target.value});
  $app.querySelector('#review-year').onchange = e => go({year: e.target.value});
  if (u.role === 'admin') showStorage($app.querySelector('#storage'));
  const slot = $app.querySelector('#roster');
  if (!canRoster) { slot.innerHTML = '<p class="empty">This module writes on your blog, but its roster is private to its own instructor.</p>'; return; }
  if (liveRoster) { await renderPeople(slot, {moduleId, admin: false, embedded: true, moduleFilter: false}); return; }
  makeTablesSortable(slot);
  // Delete on a roster row (the prototype's table; people.js has its own): the student leaves the module(s) in view that this instructor teaches
  slot.querySelectorAll('[data-del-member]').forEach(b => b.onclick = async () => {
    const mods = teachingModules.filter(m => (u.role === 'admin' || (u.managedModuleIds || []).includes(m.id)) && (!moduleId || m.id === moduleId) && (!blogId || m.blogId === blogId));
    if (!confirm(deleteWording.member(b.dataset.label, mods.map(m => m.title)))) return;
    b.disabled = true;
    try { for (const m of mods) await store.removeMember(m.id, b.dataset.delMember); toast('Removed from the module.'); } catch (err) { toast(err.message, 'error'); b.disabled = false; }
  });
}

// What the blog holds in Firestore, across every module and instructor, against the free
// plan's 1 GiB: a line under the staff stats, for the admin. Measured on each visit of the
// posts tab (one read per record). Posts from before the text split are offered a slimming.
const GIB = 1073741824;
async function showStorage(el) {
  if (!el) return;
  try {
    const s = await store.storageUsage();
    const total = s.posts + s.comments + s.writing, pct = total / GIB * 100;
    el.classList.remove('muted');
    el.innerHTML = `<b>${fmtBytes(total)}</b> stored · <b>${pct < 0.1 ? 'under 0.1' : pct.toFixed(1)}%</b> of the free 1 GiB · posts ${fmtBytes(s.posts)} (card images ${fmtBytes(s.images)}) · comments ${fmtBytes(s.comments)} · writing records ${fmtBytes(s.writing)}
      <span class="muted">${s.count} post${s.count === 1 ? '' : 's'} across all modules and instructors, measured just now.</span>${s.inline ? ` <span class="warn">${s.inline} post${s.inline === 1 ? ' still keeps its' : 's still keep their'} text inside the post record, so every canvas load downloads it.</span> <button type="button" class="linkish" id="slim-posts">Slim ${s.inline === 1 ? 'it' : 'them'}</button>` : ''}`;
    const slim = el.querySelector('#slim-posts');
    if (slim) slim.onclick = async () => {
      slim.disabled = true; slim.textContent = 'Slimming…';
      try { const r = await store.slimPosts(); toast(`${r.done} post${r.done === 1 ? '' : 's'} slimmed${r.failed ? `, ${r.failed} could not be` : ''}.`, r.failed ? 'error' : undefined); showStorage(el); }
      catch (err) { toast(err.message, 'error'); slim.disabled = false; slim.textContent = 'Slim them'; }
    };
  } catch (err) { el.textContent = 'Storage could not be measured: ' + err.message; }
}

// ---------- admin area ----------
// Every admin page is drawn under one head (the title and the tab strip), so the
// tabs stay in place whichever page is open and every other page is one click away.
const ADMIN_TABS = [['guide', 'Admin guide'], ['people', 'People'], ['registrations', 'Registrations'], ['grading', 'AI grading'], ['peer', 'Peer review'], ['feedback', 'Feedback'], ['modules', 'Manage modules'], ['settings', 'Site settings'], ['data', 'Data & backend']];
async function admin(tab = 'users', moduleId = '') {
  const u = user();
  if (!u || rank(u.role) < 2) { $app.innerHTML = `<p class="empty">Admin access required.</p>`; return; }
  if (tab === 'users') { navigate('/admin/people', {replace: true}); return; }   // roles are set on the People page now
  const open = tab === 'invite' ? 'people' : tab;   // /admin/invite: the People page with the invitation form open
  if (!ADMIN_TABS.some(([id]) => id === open)) { navigate('/admin/people', {replace: true}); return; }
  $app.innerHTML = `<div class="area-head"><h1 class="page-title">Admin area</h1><p class="page-sub">Everything an instructor can do, plus roles, site settings and the backend.</p>
    <nav class="tabs" aria-label="Admin area">${ADMIN_TABS.map(([id, label]) => `<a href="/admin/${id}" class="${open === id ? 'active' : ''}">${label}</a>`).join('')}</nav></div><div class="area-body"></div>`;
  const area = $app.querySelector('.area-body');
  if (open === 'registrations') return (await import('./registrations.js')).renderRegistrations(area);
  if (open === 'people') {
    // One page for people: everyone who has signed in (with their role), the invitation
    // form, every invitation with who sent it, and the writing-time records.
    area.innerHTML = `${pageHead('People', 'Everyone who has signed in and their roles, every instructor and student invitation, and each student’s writing time. Instructors see only their own modules, in the Instructor area.', true)}
      <details class="invite-box" ${tab === 'invite' ? 'open' : ''}><summary>Invite an instructor</summary><div class="invite-body"></div></details><div class="people-body"></div>`;
    const invites = area.querySelector('.invite-box'), inviteBody = invites.querySelector('.invite-body');
    const loadInvites = async () => {
      if (!invites.open) return;
      invites.removeEventListener('toggle', loadInvites);
      try { await invitationsPage(inviteBody, true, {heading: false}); }
      catch (err) { inviteBody.textContent = err.message; invites.addEventListener('toggle', loadInvites); }
    };
    invites.addEventListener('toggle', loadInvites);
    void loadInvites();
    const people = area.querySelector('.people-body');
    if (store.mode === 'firebase') {
      // This report owns its container, so another tab can open while it finishes.
      void renderPeople(people, {moduleId, admin: true, embedded: true, roles: true})
        .catch(err => { people.textContent = err.message; });
      return;
    }
    const users = (await store.listUsers()).sort((a, b) => rank(b.role) - rank(a.role) || (a.penName || '').localeCompare(b.penName || ''));
    people.innerHTML = `<h2>Registered users (${users.length})</h2><p class="muted small">Invitation and sign-in records exist only on the live platform. Change a role in the Role column; you cannot change your own.</p>
      <table class="list"><thead><tr><th>Pen name</th><th>Name</th><th>E-mail</th><th>Programme</th><th>Role</th><th>Delete</th></tr></thead><tbody>${users.map(x => `<tr><td><b>${esc(x.penName || '—')}</b></td><td>${esc([x.firstName, x.lastName].filter(Boolean).join(' '))}</td><td>${esc(x.email || x.contactEmail || '')}</td><td>${esc(x.affiliation || '')}</td><td><select data-role="${x.uid}" ${x.uid === u.uid ? 'disabled title="You cannot change your own role."' : ''}>${ROLES.map(r => `<option value="${r}" ${(x.role || 'student') === r ? 'selected' : ''}>${roleLabel(r)}</option>`).join('')}</select>${x.role==='lecturer' ? ['peerAccess','aiGrading'].map(field=>`<label class="check"><input type="checkbox" data-grant="${field}" data-uid="${esc(x.uid)}" ${x[field]?'checked':''}>${field==='peerAccess'?'Peer review':'AI grading'}</label>`).join('') : ''}</td><td>${x.uid === u.uid ? '—' : `<button type="button" class="linkish danger" data-del-account="${esc(x.uid)}" data-label="${esc([x.firstName, x.lastName].filter(Boolean).join(' ') || x.penName || x.email || '')}">Delete</button>`}</td></tr>`).join('')}</tbody></table>`;
    people.querySelectorAll('[data-grant]').forEach(box=>box.onchange=()=>store.setInstructorGrant(box.dataset.uid,box.dataset.grant,box.checked));
    people.querySelectorAll('[data-role]').forEach(sel => sel.onchange = async () => { try { await store.setRole(sel.dataset.role, sel.value); toast('Role updated.'); } catch (e) { toast(e.message, 'error'); } });
    people.querySelectorAll('[data-del-account]').forEach(b => b.onclick = async () => { if (!confirm(deleteWording.account(b.dataset.label))) return; b.disabled = true; try { await store.deleteAccount(b.dataset.delAccount); toast('Account deleted.'); } catch (e) { toast(e.message, 'error'); b.disabled = false; } });
    return;
  }
  if (tab === 'grading') { liveView = 'grading'; await renderGrading(area, {moduleId, embedded: true}); return; }
  if (tab === 'peer') { liveView = 'peer'; await (await import('./peer-review.js')).renderPeerAdmin(area, {moduleId, embedded: true}); return; }   // like the editor: a store notification must not rebuild the page mid-batch
  if (tab === 'feedback') { area.innerHTML = `${pageHead('Feedback inbox', 'What visitors, students and instructors sent with the Feedback button: notes, screenshots and voice notes.', true)}<div id="fb-inbox"></div>`; await renderFeedbackInbox(area.querySelector('#fb-inbox')); return; }
  if (tab === 'modules') { await myModules(area, true); return; }
  let body = '';
  if (tab === 'guide') body = `<div class="admin-guide">${store.mode === 'firebase' ? sanitize(await store.getAdminGuide()) : pageHead('Admin guide', '', true) + '<p>The private admin guide is available on the live Firebase platform.</p>'}</div>`;
  if (tab === 'settings') {
    body = `${pageHead('Site settings', 'The masthead of the whole site. Everything else is set per blog or per module.', true)}<form id="settings" class="two-col">
      <div><label class="field">Blog title (masthead)<input name="title" value="${esc(S.title)}" maxlength="120"></label>
      <label class="field">Tagline<input name="tagline" value="${esc(S.tagline)}" maxlength="160"></label></div>
      <div><p class="muted">Everything about an exercise (the brief, categories such as megatrends, the word target, the outline, the checklist and whether comments are open) is set per blog in <b>Blog settings</b>. Deadlines, the Brightspace link and open/closed submissions are set per module in <b>Module settings</b>. <a href="/admin/modules">Manage modules</a>.</p></div>
      <div class="actions"><button class="btn primary">Save settings</button></div></form>`;
  }
  if (tab === 'data') {
    body = `${pageHead('Data & backend', 'Where the data lives, and a full export.', true)}<div class="two-col"><div class="panel" style="border:1px solid var(--line);border-radius:8px;padding:14px"><h3>Backend</h3>
      <p>Mode: <b>${store.mode === 'firebase' ? 'Firebase (live)' : 'Local prototype'}</b></p>
      ${store.mode === 'local' ? `<p class="muted small">Posts, comments and accounts live in this browser's storage. To go live for the class, create the Firebase project and paste its config into <code>firebase-config.js</code>, then deploy <code>firestore.rules</code>. Steps in <code>_SETUP-FIREBASE.md</code>.</p>` : `<p class="muted small">Security rules live in <code>firestore.rules</code>; the admin is the verified e-mail named there.</p>`}
      </div><div class="panel" style="border:1px solid var(--line);border-radius:8px;padding:14px"><h3>Data</h3>
      <p class="actions"><button class="btn small" id="export-json">Download everything as JSON</button>${store.mode === 'local' ? `<button class="btn small danger" id="reset-demo">Reset sample data</button>` : ''}</p></div></div>`;
  }
  area.innerHTML = body;
  $app.querySelector('#settings')?.addEventListener('submit', async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    const patch = {title: d.title.trim(), tagline: d.tagline.trim()};
    try { S = await store.saveSettings(patch); toast('Settings saved.'); renderHeader(); } catch (err) { toast(err.message, 'error'); }
  });
  $app.querySelector('#export-json')?.addEventListener('click', async () => { const blob = new Blob([JSON.stringify(await store.exportAll(), null, 2)], {type: 'application/json'}); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ucd-blog-export.json'; a.click(); });
  $app.querySelector('#reset-demo')?.addEventListener('click', async () => { if (confirm('Replace everything in this browser with the sample data?')) { await store.resetDemo(); S = store.settings(); toast('Sample data restored.'); if (!navigate('/')) render(); } });
}

// ---------- boot ----------
(async () => {
  try { await initStore(); S = store.settings(); }
  catch (e) { $app.innerHTML = `<p class="empty">The blog could not start: ${esc(e.message)}</p>`; return; }
  let identity = store.currentUser();
  store.onChange(why => {
    if (why === 'masthead') {
      S = store.settings();
      renderHeader();
      const tagline = $app.querySelector('.welcome [data-tagline]');
      if (tagline) tagline.textContent = S.tagline;
      const loginTitle = $app.querySelector('.welcome-card h3');
      if (loginTitle) loginTitle.textContent = 'Log in to ' + S.title;
      if (!user() && !VISITING) renderFooter();
      return;
    }
    const next = store.currentUser();
    if (identity && (identity.uid !== next?.uid || identity.role !== next?.role || identity.aiGrading !== next?.aiGrading || identity.peerAccess !== next?.peerAccess)) {
      document.querySelectorAll('dialog[open]').forEach(d => d.close());
      $app.replaceChildren(); $header.replaceChildren();
      location.reload();
      return;
    }
    identity = next;
    S = store.settings(); renderHeader(); if (!liveView) render(why);
  });   // 'refresh': the first page caught up with the server, redrawn where it stands
  startRouter(render);
  render();
})();
