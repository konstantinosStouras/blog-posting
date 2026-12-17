// npm run test:responsive runs both engines on the built site.
import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';
import {origin, serveBlog, saveFailure} from './browser-site.mjs';
import {SEED_BLOGS, SEED_MODULES, SEED_POSTS} from '../seed.js';
import {postPath} from '../util.js';

const name = process.argv[2] || process.env.QA_BROWSER || 'chromium';
assert.ok(['chromium', 'webkit'].includes(name), 'Unknown browser ' + name);
const engine = name === 'webkit' ? webkit : chromium;
console.log('Testing responsive layouts in', engine.name());
const browser = await engine.launch({executablePath: engine === chromium && process.env.QA_CHROME || undefined});
const post = SEED_POSTS.find(p => p.id === 'p6');
const base = {postId:post.id, blogId:post.blogId, moduleId:post.moduleId, authorName:'warm-linnet-708',
  authorId:'u-s1', createdAt:post.publishedAt, body:'Sample discussion'};
const data = {
  blogs:SEED_BLOGS, posts:SEED_POSTS, modules:SEED_MODULES.map(m => ({...m, deadline:null})),
  comments:[
    {...base, id:'first', likedBy:Array.from({length:123}, (_, i) => 'reader-' + i)},
    {...base, id:'answer', parentId:'first', body:'https://example.org/' + 'a'.repeat(170)},
    {...base, id:'orphan', parentId:'gone', authorId:'u-s2', authorName:'Another student'}
  ]
};
const widths = [280,320,352,375,390,430,600,700,768,820,901,1024,1440];
const errors = [];
let page;
try {
  page = await browser.newPage({isMobile:true, hasTouch:true, reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await serveBlog(page);
  await page.addInitScript(data => {
    localStorage.setItem('ucd-blog.v2', JSON.stringify(data));
    localStorage.setItem('ucd-blog.viewAs', 'u-s1');
  }, data);
  async function visit(path, selector) {
    await page.goto(origin + '/?local&redirect=' + encodeURIComponent(path));
    await page.locator(selector).first().waitFor();
    await page.addStyleTag({content:'.viewas {display:none} html {scroll-behavior:auto}'});
  }
  async function check(context, sizes = widths) {
    for (const width of sizes) {
      await page.setViewportSize({width, height:width === 820 ? 390 : 820});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const problems = await page.evaluate(() => {
        const issues = [];
        for (const el of document.querySelectorAll('html, .post-actions-row, .c-actions, .reply-box, .writer-bar, .writer-foot, .device-screen, dialog[open], .share-card, .canvas-controls')) {
          if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) issues.push('Overflow in ' + (el.className || el.tagName));
        }
        for (const el of document.querySelectorAll('.c-act, .react, .reply-actions button, .writer-bar .btn, #details')) {
          if (!el.clientWidth) continue;
          const range = document.createRange();
          range.selectNodeContents(el.querySelector('span') || el);
          const lines = [...range.getClientRects()].filter(r => r.width > 0);
          const icon = el.querySelector('svg');
          if (lines.length > 1 || (icon && icon.getBoundingClientRect().width < 13)) issues.push('Crushed control ' + el.outerHTML.slice(0,100));
          if (el.matches('.c-act') && el.offsetHeight < 44) issues.push('Short tap target ' + el.textContent);
        }
        for (const el of document.querySelectorAll('.writer-head textarea')) {
          if (el.scrollHeight > el.clientHeight + 1) issues.push('Clipped ' + el.id);
        }
        return issues;
      });
      assert.deepEqual(problems, [], context + ' at ' + width + 'px: ' + problems.join(', '));
    }
  }

  await visit(postPath(post), '#c-answer');
  assert.equal(await page.locator('#c-answer button.c-act').count(), 6);
  await page.evaluate(() => {
    for (const label of document.querySelectorAll('.post-actions-row .react:not(.wide) span')) label.textContent = '1234';
    const table = document.createElement('table');
    const row = table.insertRow();
    for (let i=0; i<12; ++i) row.insertCell().textContent = 'Measurements';
    document.querySelector('.post .body').append(table);
  });
  await check('post, nested reply, long URL, counts and wide table');
  await page.setViewportSize({width:320,height:640});
  await page.locator('#c-answer [data-reply-to]').click();
  await page.locator('form.reply.inline textarea').fill('In progress');
  await page.locator('#c-answer [data-like-comment]').click();
  assert.equal(await page.locator('form.reply.inline textarea').inputValue(), 'In progress');
  await check('inline reply', [280,320,375]);
  await page.locator('[data-cancel-reply]').click();
  await page.locator('#c-orphan [data-reply-to]').click();
  await page.locator('#c-orphan [data-cancel-reply]').click();
  await page.locator('#c-answer [data-edit-comment]').click();
  await page.locator('form.edit textarea').waitFor();
  await check('edit reply', [280,320,375]);
  await page.locator('[data-cancel-edit]').click();
  await page.locator('#c-answer [data-share-comment]').click();
  await page.locator('.share-sheet[open]').waitFor();
  await check('share reply', [280,320,375,521,768]);
  await page.keyboard.press('Escape');

  await visit('/edit/p1', '.writer-head textarea');
  await check('writer');
  await page.locator('#details').click();
  await check('post settings', [280,320,375,768]);
  await page.keyboard.press('Escape');
  await page.locator('#preview').click();
  await check('phone preview');
  await page.locator('[data-dev=desktop]').click();
  await check('desktop preview', [280,320,390,768]);
  await page.locator('#pv-done').click();
  await check('return to writing', [320,820]);
  for (const [path, ready] of [['/my-modules','.module-card'],['/posts','.card'],['/profile','.guide'],['/project-management','.card']]) {
    await visit(path, ready);
    await check(path, [280,320,375,768,1024]);
  }
  assert.deepEqual(errors, []);
  console.log(engine.name(), 'responsive discussion, writer, previews, modules, profile and browsing passed');
} catch (error) {
  if (page) await saveFailure(page, name);
  throw error;
} finally { await browser.close(); }
