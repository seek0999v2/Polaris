import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sh from '../src/share.ts';

class FakeKV { m = new Map<string, any>(); async get(k: string, t?: string) { const v = this.m.get(k); return v === undefined ? null : t === 'arrayBuffer' ? (v as Uint8Array).buffer : v; } async put(k: string, v: any) { this.m.set(k, v); } async delete(k: string) { this.m.delete(k); } }
// a JPEG start, an APP0 segment, then the frame header with the size: all the check reads
const png = (w = 1200, h = 630) => { const b = new Uint8Array(300); b.set([0xff, 0xd8, 0xff, 0xe0, 0, 16]); b.set([0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255], 20); return btoa(String.fromCharCode(...b)); };
const data = { name: 'Seek<script>0999', ids: ['CID_028_Athena_Commando_F', 'cid_175_athena_commando_m_celestial', 'bad id!', 'cid_028_athena_commando_f'], favs: ['cid_175_athena_commando_m_celestial', 'not_in_locker'], summary: { outfits: 2, rarest: { id: 'cid_028_athena_commando_f', name: 'Renegade <b>Raider</b>', days: 1900 } } };

test('share data is cleaned: items lowercased and deduped, junk dropped, no markup, favourites only from the locker', () => {
  const s = sh.readLocker(data) as sh.LockerShare;
  assert.deepEqual(s.ids, ['cid_028_athena_commando_f', 'cid_175_athena_commando_m_celestial']);
  assert.deepEqual(s.favs, ['cid_175_athena_commando_m_celestial']);
  assert.equal(s.name, 'Seekscript0999');
  assert.equal(s.summary.rarest!.name, 'Renegade bRaider/b');
  assert.equal(s.summary.total, 2);
  assert.equal(sh.readLocker({ ids: [] }), 'bad_items');
  assert.equal((sh.readLocker({ ids: ['cid_x1'] }) as sh.LockerShare).name, null, 'no name unless given');
});
test('the preview card must be a 1200x630 JPEG', () => {
  assert.ok(sh.readCard(png()) instanceof Uint8Array);
  assert.equal(sh.readCard(png(800, 600)), 'bad_image');
  assert.equal(sh.readCard(btoa('GIF89a not a jpeg at all'.padEnd(300, '.'))), 'bad_image');
  assert.equal(sh.readCard(42), 'bad_image');
});
test('a link is made, read without its delete key, capped per account a day, and deleted only with its key', async () => {
  const kv = new FakeKV();
  const r = await sh.create(kv, 'acct', 'locker', data, png()) as { id: string; del: string };
  assert.match(r.id, /^[A-Za-z0-9]{8}$/); assert.equal(r.del.length, 24);
  const got = await sh.read(kv, r.id) as any;
  assert.equal(got.ids.length, 2); assert.equal(got.del, undefined, 'the delete key is never served');
  assert.ok(await sh.card(kv, r.id));
  assert.equal(await sh.read(kv, '../etc'), null);
  assert.equal(await sh.remove(kv, r.id, 'x'.repeat(24)), false);
  assert.equal(await sh.remove(kv, r.id, r.del), true);
  assert.equal(await sh.read(kv, r.id), null);
  for (let i = 0; i < 30; i++) await sh.create(kv, 'busy', 'locker', { ...data, ids: [...data.ids, `cid_${i}_x`] }, png());
  assert.deepEqual(await sh.create(kv, 'busy', 'locker', { ...data, ids: [...data.ids, 'cid_new_x'] }, png()), { error: 'too_many' });
});
test('sharing the same thing again gives back the link it already has, its delete key only to whoever made it', async () => {
  const kv = new FakeKV();
  const a = await sh.create(kv, 'acct', 'locker', data, png()) as any;
  const again = await sh.create(kv, 'acct', 'locker', data, png()) as any;
  assert.equal(again.id, a.id); assert.equal(again.del, a.del); assert.equal(again.reused, true);
  const other = await sh.create(kv, 'someone', 'locker', data, png()) as any;
  assert.equal(other.id, a.id, 'the same locker is one link'); assert.equal(other.del, null, 'but only its maker can delete it');
  const changed = await sh.create(kv, 'acct', 'locker', { ...data, ids: [...data.ids, 'cid_999_new'] }, png()) as any;
  assert.notEqual(changed.id, a.id, 'a changed locker is a new link');
  for (let i = 0; i < 40; i++) await sh.create(kv, 'acct2', 'sprites', { owned: ['Nox_Variant_Base'] }, png());
  assert.ok(!('error' in (await sh.create(kv, 'acct2', 'sprites', { owned: ['Nox_Variant_Base'] }, png()) as any)), 'reusing a link does not count against the daily cap');
  assert.equal(await sh.remove(kv, a.id, a.del), true);
  const after = await sh.create(kv, 'acct', 'locker', data, png()) as any;
  assert.notEqual(after.id, a.id, 'after deleting, sharing it again makes a fresh link');
});

test('a sprite list keeps owned, mastered (only if owned) and the wishlist, counts from the list itself', async () => {
  const s = sh.readSprites({ name: 'Seek', owned: ['Nox_Variant_Base', 'Air_Variant_Gold', 'Nox_Variant_Base', 'bad id!'], mastered: ['Nox_Variant_Base', 'Not_Owned'], want: ['Fire_Variant_Galaxy'], summary: { total: 359, complete: 1, sprites: 78, owned: 9999 } }) as sh.SpritesShare;
  assert.deepEqual(s.owned, ['Nox_Variant_Base', 'Air_Variant_Gold']);
  assert.deepEqual(s.mastered, ['Nox_Variant_Base']);
  assert.deepEqual(s.want, ['Fire_Variant_Galaxy']);
  assert.deepEqual(s.summary, { owned: 2, mastered: 1, total: 359, complete: 1, sprites: 78 });
  assert.equal(sh.readSprites({ owned: [] }), 'bad_items');
  assert.equal(sh.readShare('emotes', {}), 'bad_kind');
  const kv = new FakeKV();
  const r = await sh.create(kv, 'acct', 'sprites', { owned: ['Nox_Variant_Base'] }, png()) as { id: string };
  assert.equal(((await sh.read(kv, r.id)) as any).kind, 'sprites');
});
