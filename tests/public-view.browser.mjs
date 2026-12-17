// Included in npm run test:responsive.
// Every request is intercepted. Only sample data and local files are used.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {origin, serveBlog, saveFailure} from './browser-site.mjs';
import {SEED_BLOGS, SEED_POSTS} from '../seed.js';
import {postPath} from '../util.js';

const browser = await chromium.launch({executablePath: process.env.QA_CHROME || undefined});
const post = SEED_POSTS.find(p => p.id === 'p6');
const blog = '/' + post.blogId;
const data = {
  blogs: SEED_BLOGS, posts: SEED_POSTS,
  comments: [{id: 'demo', postId: post.id, blogId: post.blogId, moduleId: post.moduleId,
    authorName: 'Classmate', authorId: 'u-s2', body: 'Private discussion fixture', createdAt: post.publishedAt}],
  // Compare idle controls. Only the other reader has reacted.
  likes: [{postId: post.id, uid: 'u-s2'}], bookmarks: [{postId: post.id, uid: 'u-s2'}]
};
const common = ['body', '.masthead h1 a', '.tagline', '.site-header .rule', '.fb-fab',
  '.site-footer', '.signature', '.signature a'];
const listing = ['.canvas-controls', '.canvas-search input', '.filter-toggle', '.canvas-sort select',
  '.canvas-count', '.card h2 a', '.card p', '.card .kicker .trend', '.card .tags a', '.card .meta .post-label'];
const article = ['.post h1', '.post .cat .post-label', '.post .cat .industry', '.byline .post-label',
  '.byline .muted', '.byline .avatar', '.post-actions-row', '[data-like]', '[data-bookmark]', '[data-share]',
  '.post .body', '.post .tags .post-label', '.authorbox .post-label', '.post-facts .post-label', '.comments h2'];
const errors = [];
const pages = new Map();
async function open(uid) {
  const page = await browser.newPage({reducedMotion: 'reduce'});
  pages.set(uid || 'guest', page);
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await serveBlog(page);
  await page.addInitScript(({data, uid}) => {
    localStorage.setItem('ucd-blog.v2', JSON.stringify(data));
    if (uid) localStorage.setItem('ucd-blog.viewAs', uid);
  }, {data, uid});
  return page;
}
async function visit(page, path) {
  await page.goto(origin + '/?local&redirect=' + encodeURIComponent(path));
  await page.locator(path === blog ? '.card .meta .post-label' : '.byline .post-label').first().waitFor();
  await page.locator('#site-footer .inner').waitFor();
}
const colours = (page, selectors) => page.evaluate(keys => Object.fromEntries(keys.map(key => {
  const el = document.querySelector(key);
  if (!el) throw Error('Missing ' + key);
  const css = getComputedStyle(el);
  return [key, [css.color, css.backgroundColor, css.borderTopColor, css.borderBottomColor, css.outlineColor]];
})), selectors);
async function checkPublic(page) {
  const hidden = page.locator('a[href^="/author/"], a[href^="/posts"], a[href^="/archive/"], a[href^="/blogs"], a[href$="/brief"], #blog-write, #blog-actions, .side-tools, .comment, form.reply, [data-select-mode], [data-set="module"]');
  assert.equal(await hidden.count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /Private discussion fixture/);
  assert.equal(await page.locator('[data-like] span, [data-bookmark] span, [data-comments] span').evaluateAll(nodes => nodes.map(n => n.textContent).join('')), '');
}
try {
  const guest = await open(), member = await open('u-s1'), staff = await open('u-admin');
  for (const [path, selectors] of [[blog, listing], [postPath(post), article]]) {
    await Promise.all([visit(guest, path), visit(member, path)]);
    await checkPublic(guest);
    assert.ok(await member.locator('a[href^="/author/"]').count());
    if (path === blog) {
      for (const page of [guest, member]) await page.locator('[data-panel="theme"]').click();
      selectors.push('.chips .theme-option');
    } else {
      assert.match(await member.locator('#comment-list').innerText(), /Private discussion fixture/);
      assert.equal(await member.locator('[data-like] span').textContent(), '1');
      assert.equal(await member.locator('[data-bookmark] span').textContent(), '1');
      assert.ok(await guest.locator('.post .tags a[href^="' + blog + '?tag="]').count());
    }
    for (const width of [320, 375, 768, 1250, 1440, 1920]) {
      for (const page of [guest, member]) {
        await page.setViewportSize({width, height: 840});
        await page.mouse.move(1, 1);
        const layout = await page.locator('.site-footer .back-top + #feedback-fab').evaluate(button => {
          const b = button.getBoundingClientRect(), main = document.querySelector('main').getBoundingClientRect();
          const back = button.previousElementSibling.getBoundingClientRect();
          return {inFooter: getComputedStyle(button).position === 'static' && b.top >= main.bottom,
            besideBack: back.width > 0 && back.right <= b.left && Math.abs(back.top - b.top) < 1,
            fits: b.height >= 44 && b.left >= 0 && b.right <= innerWidth};
        });
        assert.ok(layout.inFooter && layout.besideBack && layout.fits, 'Feedback must stay beside Back to top at ' + width);
      }
      const keys = common.concat(selectors);
      assert.deepEqual(await colours(guest, keys), await colours(member, keys));
    }
    console.log('Matching public and member colours on', path);
  }
  const poll = await guest.evaluate(async () => {
    const {enhance} = await import('/blocks.js');
    const root = document.createElement('div');
    root.innerHTML = '<div class="poll"></div>';
    root.firstChild.dataset.poll = JSON.stringify({id: 'poll', options: ['A', 'B'], days: 1});
    let reads = 0;
    await enhance(root, {post: {id: 'post', publishedAt: 1}, user: null, store: {pollVotes() { reads++; }}});
    return {reads, results: root.querySelectorAll('.pct').length};
  });
  assert.deepEqual(poll, {reads: 0, results: 0});
  await visit(staff, blog);
  const account = '.account-menu summary, #account > button';
  const normal = await colours(staff, [account]);
  await staff.locator(account).hover();
  const hover = await colours(staff, [account]);
  await staff.locator(account).click();
  await staff.locator('[data-preview-public]').click();
  await staff.locator('.card .meta span.post-label').first().waitFor();
  await staff.mouse.move(1, 1);
  assert.deepEqual(await colours(staff, [account]), normal);
  await staff.locator(account).hover();
  assert.deepEqual(await colours(staff, [account]), hover);
  await visit(staff, postPath(post));
  await checkPublic(staff);
  await staff.locator('[data-exit-preview]').click();
  await staff.locator('.byline a[href^="/author/"]').waitFor();
  assert.deepEqual(errors, []);
  console.log('Public preview, account colours, private links and discussion visibility passed');
} catch (error) {
  for (const [name, page] of pages) await saveFailure(page, 'public-' + name);
  throw error;
} finally { await browser.close(); }
