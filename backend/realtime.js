// ============================================================
// QuickBite — Real-time order events (Server-Sent Events)
//
// Clients open GET /api/events?token=<jwt>. Vendors are subscribed
// to their shop's channel, customers to their own user channel.
// Whenever an order is created or changes status we push a small
// event; clients then re-fetch the data they display. Polling stays
// in place on the client as a fallback.
// ============================================================

const channels = new Map(); // channel key -> Set<res>

const HEARTBEAT_MS = 25000; // keep proxies (Render, nginx) from closing idle streams

function channelFor(user) {
  if (!user) return null;
  if (user.role === 'vendor') return `shop:${user.shopId}`;
  if (user.role === 'customer') return `user:${user.id}`;
  return null;
}

function subscribe(req, res, user) {
  const key = channelFor(user);
  if (!key) {
    res.status(401).json({ success: false, error: 'Authentication required.' });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`retry: 3000\n`);
  res.write(`event: ready\ndata: ${JSON.stringify({ channel: key })}\n\n`);

  if (!channels.has(key)) channels.set(key, new Set());
  channels.get(key).add(res);

  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

  req.on('close', () => {
    clearInterval(heartbeat);
    const set = channels.get(key);
    if (set) {
      set.delete(res);
      if (set.size === 0) channels.delete(key);
    }
  });
}

function send(key, event, payload) {
  const set = channels.get(key);
  if (!set) return;
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  set.forEach(res => res.write(frame));
}

/**
 * Notify the shop's vendor and the ordering customer about an order change.
 * @param {'order.created'|'order.updated'} type
 * @param {object} order
 */
function publishOrder(type, order) {
  if (!order) return;
  const payload = {
    type,
    orderId: order.id,
    displayId: order.displayId,
    shopId: order.shopId,
    status: order.status,
    itemName: order.itemName,
    at: new Date().toISOString(),
  };
  send(`shop:${order.shopId}`, 'order', payload);
  if (order.userId) send(`user:${order.userId}`, 'order', payload);
}

function connectionCount() {
  let n = 0;
  channels.forEach(set => { n += set.size; });
  return n;
}

module.exports = { subscribe, publishOrder, connectionCount };
