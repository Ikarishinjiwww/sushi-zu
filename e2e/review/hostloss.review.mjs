/**
 * レビュー: 進行役のブラウザが使えなくなった（パソコンの電池が切れた・シークレットの窓を閉じた・別のブラウザで開き直した）。
 * 進行役が別の端末で同じリンクを開いても、進行役にもどれない。鍵をかけたあとなら、だれも何も変えられない。
 * 直しの波で決めたふるまい: ふつうの招待リンクでは進行役になれない（それが正しい）。作った端末にある「進行役のリンク」（&h=合いことば）で
 * 開くと、別のブラウザでも進行役にもどれて、鍵を外せる。
 *   node e2e/review/hostloss.review.mjs
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { deleteRoom, encF, fbConfig, key32, launchBrowser, openPerson, roomId, uid, until, withQuietServer } from './rt.mjs';

const room = roomId();
const f = encF(fbConfig());
const k = key32();
const errors = [];
const hk = Array.from({ length: 32 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 56)]).join('');
await withQuietServer(5198, async (base) => {
  const browser = await launchBrowser();
  try {
    const H = await openPerson(browser, base, { room, f, k, who: uid('hostl'), host: true, hostKey: hk, profile: { name: 'しん', avatar: 'maguro', device: 'pc' }, errors });
    await until(H.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    const M = await openPerson(browser, base, { room, f, k, who: uid('memlm'), profile: { name: 'えむ', avatar: 'ebi', device: 'pc' }, errors });
    await until(M.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    await H.page.evaluate(() => { window.__app.store.setMission('shiage'); window.__app.store.setLocked(true); });
    await sleep(1500);
    await H.context.close(); // 進行役のブラウザがなくなる
    // ふつうの招待リンクで入り直しても、進行役にはなれない（招待リンクを知っているメンバーが乗っ取れないため）
    const P = await openPerson(browser, base, { room, f, k, who: uid('hostlplain'), profile: { name: 'しん', avatar: 'maguro', device: 'pc' }, errors });
    await until(P.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    await sleep(1500);
    check('ふつうの招待リンクでは、進行役にならない', (await P.page.evaluate(() => window.__app.store.isHost.value)) === false);
    await P.context.close();
    // 進行役が、別のパソコン（または別のブラウザ）で、進行役のリンク（作った端末の合いことば入り）から入り直す
    const H2 = await openPerson(browser, base, { room, f, k, who: uid('hostlnew'), hash: `&h=${hk}`, profile: { name: 'しん', avatar: 'maguro', device: 'pc' }, errors });
    await until(H2.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    await until(H2.page, () => window.__app.store.isHost.value === true, null, 20000);
    check('進行役のリンクで開くと、アドレス欄から h= が消える', !(await H2.page.evaluate(() => location.hash)).includes('h='));
    // 鍵を外す（進行役の道具・しあげのパネルと同じ口）
    await H2.page.evaluate(() => window.__app.store.setLocked(false));
    await until(M.page, () => window.__app.store.canEdit.value === true, null, 15000);
    const st = await H2.page.evaluate(() => ({ host: window.__app.store.isHost.value, canEdit: window.__app.store.canEdit.value, hostEntry: !!document.querySelector('[data-testid=host-entry]') }));
    const m = await M.page.evaluate(() => ({ canEdit: window.__app.store.canEdit.value }));
    console.log('   new host device:', JSON.stringify(st), ' member:', JSON.stringify(m));
    check('進行役が別の端末から、進行役にもどれる手段がある', st.host || st.hostEntry);
    check('鍵がかかったまま進行役がいなくなっても、だれかが変えられる', st.canEdit || m.canEdit);
  } finally {
    await browser.close();
    await deleteRoom(room).catch(() => {});
  }
});
done();
