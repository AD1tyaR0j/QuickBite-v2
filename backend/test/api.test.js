// Run with: npm test  (uses Node's built-in test runner)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Isolated, freshly seeded database for every run
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickbite-test-'));
process.env.QUICKBITE_DB_PATH = path.join(tmpDir, 'test.db');

const app = require('../server');
let server;
let base;

async function api(method, url, { token, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

const customerLogin = async (email = 'aditya@quickbite.com', password = 'adi@123') =>
  (await api('POST', '/api/auth/login', { body: { email, password } })).json.data.token;
const vendorLogin = async (username, password) =>
  (await api('POST', '/api/auth/vendor-login', { body: { username, password } })).json.data.token;

before(async () => {
  await new Promise(resolve => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('health check responds', async () => {
  const { status, json } = await api('GET', '/api/health');
  assert.equal(status, 200);
  assert.equal(json.success, true);
});

test('shops list includes live EPT and crowd level', async () => {
  const { json } = await api('GET', '/api/shops');
  assert.ok(json.data.length >= 5);
  for (const shop of json.data) {
    assert.equal(typeof shop.ept, 'number');
    assert.ok(['Low', 'Medium', 'High'].includes(shop.crowdLevel));
  }
});

test('EPT rises as orders queue up', async () => {
  const token = await customerLogin();
  const before = (await api('GET', '/api/ept?shopId=millennials-cafe&menuItemId=mi033')).json.data.ept;
  for (let i = 0; i < 3; i++) {
    const r = await api('POST', '/api/orders', {
      token,
      body: { shopId: 'millennials-cafe', items: [{ menuItemId: 'mi036', qty: 2 }] },
    });
    assert.equal(r.status, 201);
  }
  const after = (await api('GET', '/api/ept?shopId=millennials-cafe&menuItemId=mi033')).json.data.ept;
  assert.ok(after > before, `expected EPT to rise (before=${before}, after=${after})`);
});

test('order prices come from the menu, not the client', async () => {
  const token = await customerLogin();
  const { status, json } = await api('POST', '/api/orders', {
    token,
    body: { shopId: 'doctor-dosa', items: [{ menuItemId: 'mi020', qty: 2, price: 1 }] },
  });
  assert.equal(status, 201);
  assert.equal(json.data.itemPrice, 160); // Masala Dosa ₹80 × 2
  assert.equal(json.data.status, 'Pending');
});

test('orders are rejected for items from another shop or bad quantities', async () => {
  const token = await customerLogin();
  const wrongShop = await api('POST', '/api/orders', {
    token, body: { shopId: 'doctor-dosa', items: [{ menuItemId: 'mi001', qty: 1 }] },
  });
  assert.equal(wrongShop.status, 400);
  const tooMany = await api('POST', '/api/orders', {
    token, body: { shopId: 'doctor-dosa', items: [{ menuItemId: 'mi020', qty: 500 }] },
  });
  assert.equal(tooMany.status, 400);
});

test('sold-out items and closed shops cannot be ordered', async () => {
  const customer = await customerLogin();
  const vendor = await vendorLogin('balaji', 'balaji123');

  await api('PUT', '/api/menu/mi055', { token: vendor, body: { isAvailable: false } });
  const soldOut = await api('POST', '/api/orders', {
    token: customer, body: { shopId: 'shree-balaji', items: [{ menuItemId: 'mi055', qty: 1 }] },
  });
  assert.equal(soldOut.status, 409);

  await api('PUT', '/api/shops/shree-balaji', { token: vendor, body: { isOpen: false } });
  const closed = await api('POST', '/api/orders', {
    token: customer, body: { shopId: 'shree-balaji', items: [{ menuItemId: 'mi051', qty: 1 }] },
  });
  assert.equal(closed.status, 409);
  await api('PUT', '/api/shops/shree-balaji', { token: vendor, body: { isOpen: true } });
});

test('order lists are scoped to the caller', async () => {
  assert.equal((await api('GET', '/api/orders')).status, 401);

  const customer = await customerLogin('smriti@quickbite.com', 'smriti123');
  const mine = await api('GET', '/api/orders', { token: customer });
  assert.ok(mine.json.data.every(o => o.userId === 'usr-smriti'));

  const vendor = await vendorLogin('doctordosa', 'dosa123');
  const other = await api('GET', '/api/orders?shopId=kitchen-kukkries', { token: vendor });
  assert.equal(other.status, 403);
});

test('vendors can only manage their own shop', async () => {
  const vendor = await vendorLogin('doctordosa', 'dosa123');
  const r = await api('POST', '/api/orders', {
    token: vendor, body: { shopId: 'kitchen-kukkries', menuItemId: 'mi001' },
  });
  assert.equal(r.status, 403);
  const walkIn = await api('POST', '/api/orders', {
    token: vendor, body: { shopId: 'doctor-dosa', menuItemId: 'mi022', qty: 2 },
  });
  assert.equal(walkIn.status, 201);
  assert.equal(walkIn.json.data.status, 'Preparing');
});

test('password reset requires the registered phone number', async () => {
  const wrong = await api('POST', '/api/auth/forgot-password', {
    body: { email: 'muskan@quickbite.com', phone: '0000000000', newPassword: 'hacked123' },
  });
  assert.equal(wrong.status, 400);
  const right = await api('POST', '/api/auth/forgot-password', {
    body: { email: 'muskan@quickbite.com', phone: '+91 98765 43212', newPassword: 'newpass123' },
  });
  assert.equal(right.status, 200);
  assert.ok(await customerLogin('muskan@quickbite.com', 'newpass123'));
});

test('repeated failed logins are rate limited', async () => {
  let last;
  for (let i = 0; i < 11; i++) {
    last = await api('POST', '/api/auth/login', { body: { email: 'aditi@quickbite.com', password: 'wrong' } });
  }
  assert.equal(last.status, 429);
});

test('vendor receives a live event when a customer orders', async () => {
  const vendor = await vendorLogin('momoshakes', 'momo123');
  const customer = await customerLogin();

  const controller = new AbortController();
  const res = await fetch(`${base}/api/events?token=${vendor}`, { signal: controller.signal });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const received = (async () => {
    while (!buffer.includes('event: order')) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value);
    }
    return buffer;
  })();

  await api('POST', '/api/orders', {
    token: customer, body: { shopId: 'momo-shakes-corner', items: [{ menuItemId: 'mi043', qty: 1 }] },
  });

  const text = await Promise.race([
    received,
    new Promise((_, reject) => setTimeout(() => reject(new Error('no event within 3s')), 3000)),
  ]);
  controller.abort();
  assert.match(text, /"type":"order.created"/);
  assert.match(text, /"shopId":"momo-shakes-corner"/);
});

test('AI assistant suggests an in-budget cart (basic mode)', async () => {
  const { status, json } = await api('POST', '/api/ai/chat', {
    body: { messages: [{ role: 'user', content: 'I want coffee under 80 rupees' }] },
  });
  assert.equal(status, 200);
  assert.ok(json.data.reply.length > 0);
  const [suggestion] = json.data.suggestions;
  assert.ok(suggestion, 'expected a cart suggestion');
  assert.ok(suggestion.total <= 80, `total ${suggestion.total} exceeds budget`);
  assert.ok(suggestion.items.every(l => l.item.isAvailable !== false));
});

test('AI assistant reports active orders for logged-in users', async () => {
  const token = await customerLogin();
  const { json } = await api('POST', '/api/ai/chat', {
    token, body: { messages: [{ role: 'user', content: 'where is my order?' }] },
  });
  assert.match(json.data.reply, /#[A-Z0-9]{4}/);
});

test('vendor insights are scoped to the vendor shop', async () => {
  const vendor = await vendorLogin('kathiroll', 'kathi123');
  const mine = await api('GET', '/api/ai/vendor-insights', { token: vendor });
  assert.equal(mine.status, 200);
  assert.ok(mine.json.data.headline);
  assert.ok(mine.json.data.insights.length >= 1);
  const other = await api('GET', '/api/ai/vendor-insights?shopId=doctor-dosa', { token: vendor });
  assert.equal(other.status, 403);
  const anon = await api('GET', '/api/ai/vendor-insights');
  assert.equal(anon.status, 401);
});
