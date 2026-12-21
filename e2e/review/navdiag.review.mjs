// 診断: 部屋を開いたあと、ページが勝手に読みこみ直されるか（どのページが、なぜ）
import { setTimeout as sleep } from 'node:timers/promises';
import { withServer } from '../lib.mjs';
import { deleteRoom, encF, fbConfig, key32, launchBrowser, openPerson, roomId, uid } from './rt.mjs';
const room = roomId(); const f = encF(fbConfig()); const k = key32(); const errors = [];
const SKEW = Number(process.env.SKEW ?? 0);
await withServer(5197, async (base) => {
  const browser = await launchBrowser();
  try {
    const ps = [];
    for (const [i, t] of ['hostn', 'mema', 'memb'].entries()) {
      const o = await openPerson(browser, base, { room, f, k, who: uid(t), host: i === 0, skew: i === 2 ? SKEW : 0, profile: { name: t, avatar: ['maguro', 'ebi', 'tamago'][i], device: 'pc' }, errors });
      o.page.on('framenavigated', (fr) => { if (fr === o.page.mainFrame()) console.log(`${(Date.now()%100000)} NAV ${t} ${fr.url().slice(0, 60)}`); });
      o.page.on('console', (m) => { if (/vite|reload|hmr/i.test(m.text())) console.log(`${t} console: ${m.text().slice(0, 150)}`); });
      ps.push(o);
    }
    await sleep(15000);
    console.log('errors', errors.slice(0, 5));
  } finally { await browser.close(); await deleteRoom(room).catch(() => {}); }
});
