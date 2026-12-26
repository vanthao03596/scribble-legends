// Developer helper: open the game in a headless browser (needs Playwright: npm i -D playwright).
import { createRequire } from 'module';

const load = () => {
  const here = createRequire(import.meta.url);
  try { return here('playwright'); } catch { return createRequire(process.execPath.replace(/bin\/node$/, 'lib/node_modules/'))('playwright'); }
};

export async function open(url, w = 1280, h = 720) {
  const b = await load().chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('console', m => { const t = m.text(); if (!/GPU stall|swiftshader/i.test(t)) console.log('[page]', t.slice(0, 1500)); });
  p.on('pageerror', e => console.log('[error]', e.message, (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  await p.goto(url);
  return { b, p };
}
