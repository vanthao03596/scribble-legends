// Plays one mission automatically with the built-in test bot. Start the dev server first (npm run dev), then:
//   node tools/play.mjs http://localhost:5173/ firstblood kaze normal
import { open } from './shot.mjs';

const [url = 'http://localhost:5173/', mission = 'firstblood', champ = 'kaze', diff = 'normal', limit = '900'] = process.argv.slice(2);
const { b, p } = await open(`${url}?m=${mission}&c=${champ}&d=${diff}&scale=0.3`, 640, 360);
await p.waitForFunction(() => window.T, null, { timeout: 120000 });

let last = '', r;
for (let i = 0; i < 80; i++) {
  r = await p.evaluate(() => window.T.run(30));
  const { log, stats, ...q } = r;
  for (const l of log) console.log('   ', l);
  console.log(JSON.stringify(q));
  if (r.end > 3 || r.t > +limit) break;
  const key = r.tasks + r.t;
  if (key === last) { console.log('STUCK'); break; }
  last = key;
}
console.log('RESULT', mission, champ, diff, r.state, r.t, JSON.stringify(r.stats));
await b.close();
