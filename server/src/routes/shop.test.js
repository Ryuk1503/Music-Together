const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const express = require('express');
const { initAccounts } = require('../utils/accounts');
const { initChristmasEasterEggs } = require('../utils/christmasEasterEgg');

test('shop transactions: authentication, prices, atomic inventory, retries, ID uniqueness, fixed wallet and account isolation', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const schema = 'shop_test_' + Date.now();
  const config = { connectionString: process.env.TEST_DATABASE_URL, ssl: { rejectUnauthorized: true } };
  const admin = new Pool(config);
  const dbModule = require('../config/db');
  const original = dbModule.pool;
  let db, server;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    db = new Pool({ ...config, options: `-c search_path=${schema}` });
    dbModule.pool = db;
    await initAccounts(db);
    await initChristmasEasterEggs(db);
    const auth = require('../middleware/auth');
    process.env.NODE_ENV = 'test';
    const app = express(); app.use(express.json()); app.use(auth.csrfGuard); app.use('/shop', require('./shop'));
    app.use('/announcements', require('./announcements'));
    app.use('/guest', require('./guest'));
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function account(name, notes, fixed = null) {
      const id = randomUUID();
      await db.query('INSERT INTO accounts(id,username,name_key,public_id,password_hash) VALUES($1,$2,$2,$2,$2)', [id, name]);
      await db.query('INSERT INTO account_profiles(id,display_name,notes,fixed_notes) VALUES($1,$2,$3,$4)', [id, name, notes, fixed]);
      return { id, cookie: 'ytm_session=' + await auth.createSession(db, id) };
    }
    const a = await account('alice', 90), b = await account('bob', 60), poor = await account('poor', 0), fixed = await account('fixed', 999, 999);
    async function call(user, path, body, csrf = true) {
      const response = await fetch(base + '/shop' + path, { method: body ? 'POST' : 'GET', headers: {
        'Content-Type': 'application/json', ...(csrf ? { 'X-YTM-Request': '1' } : {}), Cookie: user?.cookie || '',
      }, body: body ? JSON.stringify(body) : undefined });
      return { status: response.status, body: await response.json() };
    }
    const buy = () => ({ itemId: 'id-change-card', requestId: randomUUID() });
    const use = newId => ({ ...buy(), newId });
    const balance = async user => (await db.query('SELECT notes FROM account_profiles WHERE id=$1', [user.id])).rows[0].notes;
    assert.equal((await call(null, '')).status, 401);
    assert.equal((await call(a, '/buy', buy(), false)).status, 403);
    const catalog = await call(a, '');
    assert.equal(catalog.status, 200);
    assert.equal(catalog.body.items.find(item => item.id === 'id-change-card').price, 30);
    assert.equal((await call(poor, '/buy', buy())).status, 400);
    assert.equal((await call(poor, '/use', use('new-poor'))).status, 400);
    const request = { ...buy(), price: 0, accountId: b.id };
    const purchases = await Promise.all([call(a, '/buy', request), call(a, '/buy', request)]);
    assert.ok(purchases.every(r => r.status === 200));
    assert.equal(await balance(a), '60'); assert.equal(await balance(b), '60');
    assert.equal((await call(a, '/inventory')).body.items[0].quantity, 1);
    assert.equal((await call(a, '/use', { ...request, newId: 'new-name' })).status, 409);
    for (const id of ['bob', 'ALICE', 'together99', 'ytmt-99', 'has space', 'admindeptrai', 'lycutihihi']) {
      assert.ok((await call(a, '/use', use(id))).status >= 400);
    }
    assert.equal((await call(a, '/inventory')).body.items[0].quantity, 1);
    const change = use('  New-Alice  ');
    const changes = await Promise.all([call(a, '/use', change), call(a, '/use', change)]);
    assert.ok(changes.every(r => r.status === 200));
    assert.equal(changes[0].body.publicId, 'new-alice');
    assert.equal((await call(a, '/inventory')).body.items.length, 0);
    assert.equal((await call(a, '/inventory')).body.publicId, 'new-alice');
    assert.equal((await db.query('SELECT username FROM accounts WHERE id=$1', [a.id])).rows[0].username, 'alice');
    assert.equal((await call(a, '/use', use('another-id'))).status, 400);
    await call(a, '/buy', buy()); await call(b, '/buy', buy());
    const collision = await Promise.all([call(a, '/use', use('same-target')), call(b, '/use', use('SAME-TARGET'))]);
    assert.deepEqual(collision.map(r => r.status).sort(), [200, 409]);
    const totalCards = (await db.query('SELECT sum(quantity) FROM account_inventory WHERE account_id=ANY($1::uuid[])', [[a.id, b.id]])).rows[0].sum;
    assert.equal(totalCards, '1');
    assert.equal((await call(fixed, '/buy', buy())).status, 200);
    assert.equal(await balance(fixed), '999');
    assert.equal((await call(fixed, '/use', use('new-fixed'))).status, 200);
    assert.equal(await balance(fixed), '999');
    assert.equal((await call(poor, '/inventory')).body.items.length, 0);
    const bulk = await account('bulk', 300);
    const bulkRequest = { ...buy(), quantity: 5, price: 1, total: 1 };
    const bulkResults = await Promise.all([call(bulk, '/buy', bulkRequest), call(bulk, '/buy', bulkRequest)]);
    assert.ok(bulkResults.every(result => result.status === 200));
    assert.equal(bulkResults[0].body.purchased, 5);
    assert.equal(await balance(bulk), '150');
    assert.equal((await call(bulk, '/inventory')).body.items[0].quantity, 5);
    assert.equal((await call(bulk, '/buy', { ...bulkRequest, quantity: 4 })).status, 409);
    assert.equal((await call(bulk, '/buy', { ...buy(), quantity: 6 })).status, 400);
    for (const quantity of [0, -1, 1.5, '5', null, 2147483648]) {
      assert.equal((await call(bulk, '/buy', { ...buy(), quantity })).status, 400);
    }
    assert.equal(await balance(bulk), '150');
    assert.equal((await call(bulk, '/buy', { ...buy(), quantity: 5 })).status, 200);
    assert.equal(await balance(bulk), '0');
    assert.equal((await call(bulk, '/inventory')).body.items[0].quantity, 10);
    assert.equal((await call(fixed, '/buy', { ...buy(), quantity: 50 })).status, 200);
    assert.equal(await balance(fixed), '999');
    const writer = await account('writer', 100), reader = await account('reader', 0);
    const boxBuy = { itemId: 'timebox', quantity: 2, requestId: randomUUID(), price: 0 };
    const boxes = await Promise.all([call(writer, '/buy', boxBuy), call(writer, '/buy', boxBuy)]);
    assert.ok(boxes.every(r => r.status === 200));
    assert.equal(await balance(writer), '80');
    assert.equal((await call(writer, '/inventory')).body.items[0].quantity, 2);
    assert.equal((await call(writer, '/recipients?q=reader')).body.recipients[0].id, reader.id);
    assert.deepEqual((await call(writer, '/recipients?q=writer')).body.recipients, []);
    const letter = { itemId: 'timebox', requestId: randomUUID(), recipientId: reader.id,
      title: 'Memory', content: 'Private words', sender: 'A friend', deliverAt: new Date(Date.now() + 15 * 86400000).toISOString() };
    for (const invalid of [
      { recipientId: writer.id }, { recipientId: writer.id.toUpperCase() }, { recipientId: randomUUID() }, { content: '' }, { title: 'x'.repeat(201) },
      { deliverAt: 'bad-date' }, { deliverAt: new Date(Date.now() + 13 * 86400000).toISOString() },
    ]) assert.ok((await call(writer, '/use', { ...letter, ...invalid })).status >= 400);
    assert.equal((await db.query('SELECT count(*) FROM timebox_letters')).rows[0].count, '0');
    assert.equal((await call(writer, '/inventory')).body.items[0].quantity, 2);
    const sealed = await Promise.all([call(writer, '/use', letter), call(writer, '/use', letter)]);
    assert.ok(sealed.every(r => r.status === 200));
    assert.equal(sealed[0].body.letterId, sealed[1].body.letterId);
    assert.equal((await call(writer, '/inventory')).body.items[0].quantity, 1);
    assert.equal((await call(writer, '/use', { ...letter, content: 'Changed' })).status, 409);
    const inbox = async user => {
      const response = await fetch(base + '/announcements', { headers: { Cookie: user.cookie } });
      assert.equal(response.status, 200);
      return (await response.json()).announcements;
    };
    assert.equal((await inbox(reader)).length, 0, 'recipient cannot read before delivery');
    assert.equal((await inbox(writer)).length, 0, 'scheduled content is not exposed in sender inbox');
    await db.query(`UPDATE timebox_letters SET created_at=now()-interval '15 days', deliver_at=now()-interval '1 second'`);
    // Querying again represents recovery after reconnect/restart: no in-memory scheduler is required.
    const received = await inbox(reader);
    assert.equal(received.length, 1); assert.equal(received[0].content, letter.content);
    assert.equal(received[0].category, 'timebox'); assert.match(received[0].author, /writer/);
    assert.ok(new Date(received[0].received_at) > new Date(received[0].created_at));
    assert.equal((await inbox(writer)).length, 0);
    await db.query('UPDATE accounts SET is_admin=true WHERE id=$1', [fixed.id]);
    assert.equal((await inbox(fixed)).length, 0, 'admin cannot read someone else’s private letter');
    assert.equal((await call(writer, '/use', letter)).body.replayed, true, 'retry after delivery still cannot consume another box');
    assert.equal((await db.query('SELECT count(*) FROM timebox_letters')).rows[0].count, '1');
    assert.equal((await call(poor, '/use', { ...letter, requestId: randomUUID() })).status, 400);
    const lastBox = await Promise.all([call(writer, '/use', { ...letter, requestId: randomUUID() }), call(writer, '/use', { ...letter, requestId: randomUUID() })]);
    assert.deepEqual(lastBox.map(r => r.status).sort(), [200, 400]);
    assert.equal((await call(writer, '/inventory')).body.items.length, 0);
    assert.equal((await db.query('SELECT count(*) FROM timebox_letters')).rows[0].count, '2');
    const collector = await account('collector', 100);
    const badgeBuy = { itemId: 'badge-cat', requestId: randomUUID(), price: 0 };
    assert.equal((await call(poor, '/buy', badgeBuy)).status, 400);
    assert.equal((await call(collector, '/buy', { ...badgeBuy, quantity: 2 })).status, 400);
    const boughtBadge = await Promise.all([call(collector, '/buy', badgeBuy), call(collector, '/buy', badgeBuy)]);
    assert.ok(boughtBadge.every(r => r.status === 200));
    assert.equal(await balance(collector), '80');
    assert.equal((await call(collector, '/buy', { ...badgeBuy, requestId: randomUUID() })).status, 409);
    const badgeItem = (await call(collector, '')).body.items.find(item => item.id === 'badge-cat');
    assert.equal(badgeItem.price, 20); assert.equal(badgeItem.owned, true);
    const equip = { itemId: 'badge-cat', requestId: randomUUID(), equipped: true };
    assert.equal((await call(poor, '/use', equip)).status, 400);
    assert.equal((await call(collector, '/use', { ...equip, equipped: 'yes' })).status, 400);
    assert.equal((await call(collector, '/use', { ...equip, itemId: 'badge-crown' })).status, 400);
    const equipped = await Promise.all([call(collector, '/use', equip), call(collector, '/use', equip)]);
    assert.ok(equipped.every(r => r.status === 200 && r.body.equippedBadge === 'badge-cat'));
    const equippedItem = (await call(collector, '/inventory')).body.items.find(item => item.id === 'badge-cat');
    assert.equal(equippedItem.quantity, 1); assert.equal(equippedItem.equipped, true);
    assert.equal((await call(collector, '/use', { ...equip, equipped: false })).status, 409);
    assert.equal((await call(collector, '/buy', { itemId: 'badge-moon', requestId: randomUUID() })).status, 200);
    assert.equal((await call(collector, '/use', { itemId: 'badge-moon', requestId: randomUUID() })).body.equippedBadge, 'badge-moon');
    assert.equal((await call(collector, '/use', equip)).body.replayed, true);
    assert.equal((await db.query('SELECT equipped_badge FROM accounts WHERE id=$1', [collector.id])).rows[0].equipped_badge, 'badge-moon');
    assert.equal((await call(collector, '/use', { ...equip, requestId: randomUUID(), equipped: false })).body.equippedBadge, 'badge-moon');
    assert.equal((await call(collector, '/use', { itemId: 'badge-moon', requestId: randomUUID(), equipped: false })).body.equippedBadge, null);
    assert.equal((await call(collector, '/inventory')).body.items.length, 2);
    assert.equal(await balance(collector), '60');
    const accountState = (await db.query('SELECT * FROM accounts WHERE id=$1', [collector.id])).rows[0];
    assert.equal(accountState.is_admin, false);
    assert.equal(auth.publicUser({ ...accountState, equipped_badge: 'badge-cat' }).equippedBadge, 'badge-cat');
    const concurrentBadge = await Promise.all([1, 2].map(() => call(collector, '/buy', { itemId: 'badge-whale', requestId: randomUUID() })));
    assert.deepEqual(concurrentBadge.map(r => r.status).sort(), [200, 409]);
    assert.equal(await balance(collector), '40');
    assert.equal((await call(collector, '/buy', { itemId: 'low-tea-table', requestId: randomUUID() })).status, 400);
    assert.equal((await fetch(base + '/guest/private-room', { headers: { Cookie: collector.cookie } })).status, 404);
    const sessionsBefore = (await db.query('SELECT count(*) FROM account_sessions')).rows[0].count;
    await db.query("ALTER TABLE accounts ADD COLUMN private_room_background TEXT, ADD COLUMN private_room_centerpiece TEXT");
    await db.query("UPDATE accounts SET private_room_background='tatami-room',private_room_centerpiece='low-tea-table' WHERE id=$1", [collector.id]);
    await db.query("INSERT INTO account_inventory(account_id,item_id,quantity) VALUES($1,'low-tea-table',1)", [collector.id]);
    await db.query("INSERT INTO account_shop_actions(account_id,request_id,action,payload,result) VALUES($1,$2,'buy','{}',$3)", [collector.id, randomUUID(), JSON.stringify({ itemId: 'low-tea-table' })]);
    await initAccounts(db);
    await initAccounts(db);
    assert.equal((await db.query("SELECT 1 FROM information_schema.columns WHERE table_schema=$1 AND table_name='accounts' AND column_name LIKE 'private_room_%'", [schema])).rowCount, 0);
    assert.equal((await db.query("SELECT 1 FROM account_inventory WHERE item_id='low-tea-table'")).rowCount, 0);
    assert.equal((await db.query("SELECT 1 FROM account_shop_actions WHERE result->>'itemId'='low-tea-table'")).rowCount, 0);
    assert.equal(await balance(collector), '40');
    assert.equal((await db.query('SELECT count(*) FROM account_sessions')).rows[0].count, sessionsBefore);
    assert.ok((await call(collector, '/inventory')).body.items.some(item => item.id === 'badge-whale'));
  } finally {
    await new Promise(resolve => server ? server.close(resolve) : resolve());
    dbModule.pool = original;
    await db?.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});
