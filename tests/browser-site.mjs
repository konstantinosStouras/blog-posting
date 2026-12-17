// Use the Hosting output in the release checks. Direct runs can still exercise
// the source tree while editing, before the next build or cache stamp.
import {mkdir} from 'node:fs/promises';
export const origin = 'http://127.0.0.1:8787';
const root = process.argv.includes('--built') ? 'dist/hosting/' : '';

export async function serveBlog(page) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({path:root + 'index.html'});
    if (/^\/[a-z0-9-]+\.(js|css)$/.test(url.pathname)) {
      return route.fulfill({path:root + url.pathname.slice(1)});
    }
    return route.abort();
  });
}

export async function saveFailure(page, name) {
  // Only local fixtures appear here. Keep diagnostics outside the public build.
  const dir = 'dist/responsive-failures';
  try {
    await mkdir(dir, {recursive:true});
    const {width, height} = page.viewportSize();
    const path = dir + '/' + name + '-' + width + 'x' + height + '.png';
    await page.screenshot({path, fullPage:true, timeout:5000});
    console.error('Failure screenshot saved to', path);
  } catch (error) {
    console.warn('Could not save failure screenshot', error.message);
  }
}
