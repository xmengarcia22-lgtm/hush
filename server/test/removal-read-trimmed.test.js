// A device removal's read stage and a group whose kept copy is the trimmed one (list item 70; VERIFY-DELTA-111 K1 and K4).
// The read stage decides "owner or admin" from the copy of each chat's record it has. Since release 111 it reads a private chat
// fresh only when the connection holds no level for it. A group that is held but whose kept copy is the server's trimmed one
// (no sealed description: what the page's eviction hook keeps when the re-open succeeds at once after the read stage has ended
// the chat watch, so no watch brings the whole record back) was taken as it was: showMeta names no owner and no admins for it,
// the removal filed the person's own group "member", did not change its key and left its owner key with the removed device.
// Now the read stage also reads a group fresh when its kept copy has no description, whatever level is held. Channels are left
// as they are: below admin level their record never carries the description (server/src/store.js forLevel), and they take their
// owner and admins from the roles record. The page's own code against the real server (channel-history-kit.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { mkBuild, world, makeChannel } from './channel-history-kit.js';
import { level, newKeys, removal, oldOf, watchOwn, cut } from './removal-kit.js';

// What rekeyRun's read stage calls beyond the kit's own lift, as removal-read-fresh.test.js stands it in.
const build = mkBuild("const openDevName=async()=>'',deviceName=()=>'Old phone',dmInfo=()=>null,setDmInfo=()=>{},start=()=>{};");
// The page's own eviction hook (onChatEvicted), lifted from app/ui.js and run on the kit page's S
const HOOK = cut('async function onChatEvicted(', '\nconst wrapSynced=');
const hookOf = (X) => new Function('S', 'chatRec', HOOK + '\nreturn onChatEvicted;')(X.S, X.chatRec);
async function until(what, cond, ms = 8000) { const t = Date.now(); while (!(await cond())) { if (Date.now() - t > ms) assert.fail('waited ' + ms + ' ms for ' + what); await new Promise((r) => setTimeout(r, 20)); } }
// A device removal on X's page from its start, stopped at the step after its read stage: its record
async function readStage(X) {
  X.S.me.dev = { id: 'dev' + X.handle, nm: '' }; X.S.vaultOk = true;
  const rec = { stage: 'read', devId: 'lost', name: 'Old phone', key: 'KEY', pw: null }, fails = [];
  await X.rekeyRun(rec, { step: (t) => { if (t === 'Checking your account') throw new Error('stop'); }, retry: async (t) => { throw new Error(t); }, fail: (t) => fails.push(t), done: () => {} });
  assert.deepEqual(fails, ['Couldn’t remove the device (stop). Nothing was changed.'], X.handle + '\'s read stage ran to its end, and nothing changed');
  return rec;
}
// The kept copy made the trimmed one, as the page's eviction hook keeps it once the level is gone: chatRec of the fields the
// server gives a connection holding no level (server/src/store.js PREVIEW_FIELDS); test 6 has the hook make it
const PREVIEW_FIELDS = ['type', 'visibility', 'epoch', 'keys', 'akeys', 'openKeys'];
const trim = (X, cid) => { const whole = X.S.chatDocs.get(cid), bare = {}; for (const f of PREVIEW_FIELDS) if (whole[f] !== undefined) bare[f] = whole[f];
  const c = X.chatRec(cid, bare); X.S.chatDocs.set(cid, c); assert.ok(!c.meta && !c.ometa, 'the trimmed copy has no description'); return c; };
const pick = (rec, cid) => { const x = rec.chats.find((y) => y.cid === cid); assert.ok(x, 'the chat is in the removal\'s record'); return x; };
// Alice's phone (A, the device to be removed) and iPad (A2, the one that runs the removal), Bob (an admin) and Xena; a private
// group of the three, owned by Alice; the iPad and Bob hold it and keep its whole record
async function cast(w, o = {}) {
  const gid = 'g' + randomBytes(6).toString('hex');
  const A = await w.page('alice', { owner: true, build }), A2 = await w.page('alice', { owner: true, id: A.id, build, ...o });
  const B = await w.page('bob', { build }); await w.page('xena', { build });
  await makeChannel(A, gid, ['alice', 'bob', 'xena'], ['bob'], 'group');
  await A2.shown(gid); await B.shown(gid);
  assert.ok(A2.S.chatDocs.get(gid).meta && A2.S.db.chatLevel(gid) === 'owner', 'the iPad holds the group as its owner and keeps its whole record');
  assert.ok(B.S.chatDocs.get(gid).meta && B.S.db.chatLevel(gid) === 'admin', 'Bob holds it as an admin and keeps its whole record');
  return { gid, A, A2, B };
}

test('1. control: a held group with its whole record: the read stage names its owner', async () => {
  await world({}, async (w) => {
    const { gid, A2 } = await cast(w);
    const x = pick(await readStage(A2), gid);
    assert.deepEqual([x.owner, x.admin, x.unlocked, [...x.members].sort(), x.admins], [true, false, true, ['alice', 'bob', 'xena'], ['bob']]);
  });
});

test('2. a held group whose kept copy is the trimmed one: the read stage reads it whole and names its owner; the whole record is kept', async () => {
  await world({}, async (w) => {
    const { gid, A2 } = await cast(w);
    await trim(A2, gid);
    assert.equal(A2.S.db.chatLevel(gid), 'owner', 'still held on this connection');
    const gets = A2.spy.gets, x = pick(await readStage(A2), gid);
    assert.deepEqual([x.owner, x.unlocked, [...x.members].sort(), x.admins, x.name], [true, true, ['alice', 'bob', 'xena'], ['bob'], 'History'],
      'owner false here is the finding: the rotate stage files the group skip:member and the owner key stays with the removed device');
    assert.equal(A2.spy.gets - gets, 1, 'one read of the record');
    assert.ok(A2.S.chatDocs.get(gid).meta, 'the kept copy is the whole record now');
  });
});

test('3. the same for an admin of a group: the read stage names the admin', async () => {
  await world({}, async (w) => {
    const { gid, B } = await cast(w);
    await trim(B, gid);
    const x = pick(await readStage(B), gid);
    assert.deepEqual([x.owner, x.admin, x.unlocked], [false, true, true], 'admin false would leave the admin secret with the removed device (no admin card)');
  });
});

test('4. channels are left as they are: a private channel held at member level with its whole record (which has no description below admin level) is not read again, no pause; an owner\'s trimmed copy of a private channel still takes its owner from the roles record, with no read', async () => {
  await world({}, async (w) => {
    const { cid } = w, A = await w.page('alice', { owner: true, build }), A2 = await w.page('alice', { owner: true, id: A.id, build });
    await w.page('bob', { build }); const X = await w.page('xena', { build });
    await makeChannel(A, cid, ['alice', 'bob', 'xena'], ['bob']);
    for (const P of [A, A2, X]) { await P.shown(cid); await P.rolesQ.get(cid); }
    assert.deepEqual([X.S.db.chatLevel(cid), !!X.S.chatDocs.get(cid).meta], ['member', false], 'Xena holds the channel at member level; her record of it has no description');
    let gets = X.spy.gets, t = Date.now();
    let x = pick(await readStage(X), cid);
    assert.deepEqual([X.spy.gets - gets, x.unlocked, x.owner], [0, true, false], 'no read of the record');
    assert.ok(Date.now() - t < 700, 'and no wait for a read');
    await trim(A2, cid); assert.equal(A2.S.db.chatLevel(cid), 'owner');
    gets = A2.spy.gets; x = pick(await readStage(A2), cid);
    assert.deepEqual([A2.spy.gets - gets, x.owner, x.unlocked], [0, true, true], 'the owner, from the roles record, with no read of the record');
  });
});

test('5. end to end: after the removal the group\'s key has changed, the owner key was sent once and is the new account\'s, and the keys the removed device holds open nothing', async () => {
  await world({}, async (w) => {
    const { gid, A, A2 } = await cast(w);
    const old = await oldOf(A, gid);
    assert.deepEqual([level(w, gid, old.own), level(w, gid, old.adm)], ['owner', 'admin'], 'before: the removed device\'s owner key and admin secret open the group');
    await trim(A2, gid);
    const x = pick(await readStage(A2), gid);
    await newKeys(A2); const o = watchOwn(A2);
    const rec = await removal(A2, [x]);
    assert.ok(rec.rotated[0].ok && !rec.rotated[0].skip && !rec.rotated[0].own, 'the key change and the owner step went through: ' + JSON.stringify(rec.rotated[0]));
    assert.deepEqual(o.seen, [['owner', 'ok']], 'the owner key was sent once, at owner level');
    assert.equal(A2.epochOf(await A2.sync(gid)), 1, 'the group is at key 1');
    assert.deepEqual([level(w, gid, old.own), level(w, gid, old.adm), level(w, gid, await A2.ownerCap(gid))], [null, null, 'owner'], 'the old owner key and admin secret open nothing; the new owner key is the server\'s');
  });
});

test('6. the page\'s own eviction hook: the group is evicted while the read stage runs, before its turn; the hook keeps the trimmed copy and the re-open goes at once; the read stage still names the owner', async () => {
  await world({}, async (w) => {
    const { gid, A, A2 } = await cast(w, { onEvict: (P, cid) => hookOf(P)(cid) });
    const col = A2.S.db.collection; let evicted = false;
    // the inbox read comes before the chats' turns: the lost device's page (an owner device until the removal's own owner write)
    // writes the group's owner key again, which evicts every other connection holding the group
    A2.S.db.collection = (p) => { const q = col(p); if (!/^inbox\//.test(p)) return q; return { ...q, limit: (n) => { const r = q.limit(n); return { ...r, get: async () => {
      await A.S.db.setOwner(gid, await A.ownerCap(gid));
      await until('the eviction, the hook\'s trimmed copy and the re-open', () => { const c = A2.S.chatDocs.get(gid); return !!(c && !c.meta && A2.S.db.chatLevel(gid)); });
      evicted = true; return r.get(); } }; } }; };
    const x = pick(await readStage(A2), gid);
    A2.S.db.collection = col;
    assert.ok(evicted, 'evicted, and held again, before the group\'s turn');
    assert.deepEqual([x.owner, x.unlocked, x.admins], [true, true, ['bob']], 'owner false here is what the real page did (K1)');
  });
});
