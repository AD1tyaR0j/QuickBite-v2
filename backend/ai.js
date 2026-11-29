// ============================================================
// QuickBite — AI features
//
//  1. Customer assistant ("QuickBite AI"): a Claude agent with tools that
//     read live shop data (menus, wait times, the user's orders) and can
//     propose a ready-to-add cart. The loop runs here, via the SDK's tool
//     runner, because every tool reads this server's database.
//  2. Vendor insights: one structured-output call that turns a shop's
//     sales + queue numbers into a few actionable tips.
//
// Both degrade gracefully: with no ANTHROPIC_API_KEY (or if the API is
// unreachable) a built-in rule-based engine answers instead, so the
// feature still works in every build of the app.
// ============================================================

const Anthropic = require('@anthropic-ai/sdk');
const { betaTool, betaJSONSchemaOutputFormat } = require('@anthropic-ai/sdk/helpers/beta/json-schema');
const db = require('./db');
const { calculateShopEPT, calculateCartEPT, calculateEPT } = require('./ept');

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
const AI_ENABLED = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const client = AI_ENABLED ? new Anthropic({ timeout: 60_000, maxRetries: 2 }) : null;

// If Claude declines a request (refusal), the API re-runs it on a fallback model
const FALLBACK_PARAMS = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };

const MAX_HISTORY = 16;
const MAX_MESSAGE_CHARS = 1000;
const ACTIVE_STATUSES = ['Pending', 'Preparing', 'Almost Ready', 'Ready'];

// ─────────────────────────────────────────────────────────────
// Shared data helpers (used by Claude's tools and the basic engine)
// ─────────────────────────────────────────────────────────────
function shopSummaries() {
  return db.getAllShops().map(shop => {
    const { ept, crowdLevel } = calculateShopEPT(shop.id);
    return {
      shopId: shop.id, name: shop.name, tags: shop.tags, rating: shop.rating,
      isOpen: !!shop.isOpen, waitMinutes: ept, crowdLevel,
    };
  });
}

function menuItemView(item, shop) {
  return {
    menuItemId: item.id, name: item.name, price: item.price, prepTime: item.prepTime,
    available: item.isAvailable !== false, featured: !!item.isFeatured,
    shopId: shop.id, shopName: shop.name, shopOpen: !!shop.isOpen,
  };
}

function allMenuItems() {
  return db.getAllShops().flatMap(shop =>
    db.getMenuByShopId(shop.id).map(item => menuItemView(item, shop)));
}

function ordersForUser(userId) {
  return db.getOrdersByUserId(userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 8)
    .map(o => {
      const shop = db.getShopById(o.shopId);
      return {
        orderId: o.id, displayId: o.displayId, shopName: shop ? shop.name : o.shopId,
        items: (o.items || []).map(i => `${i.qty}x ${i.itemName}`).join(', '),
        total: o.itemPrice, status: o.status, estimatedMinutes: o.ept, placedAt: o.createdAt,
      };
    });
}

/**
 * Validate a proposed cart against the live menu and price it. Returns the
 * card the app renders (with full item objects so "Add to cart" works) or
 * an error string Claude can react to.
 */
function buildSuggestion(shopId, items) {
  const shop = db.getShopById(shopId);
  if (!shop) return { error: `Unknown shopId "${shopId}".` };
  if (!shop.isOpen) return { error: `${shop.name} is closed right now; suggest another shop.` };
  const lines = [];
  for (const { menuItemId, qty = 1 } of items) {
    const item = db.getMenuItemById(menuItemId);
    if (!item || item.shopId !== shopId) return { error: `Item ${menuItemId} is not on ${shop.name}'s menu.` };
    if (item.isAvailable === false) return { error: `${item.name} is sold out; pick something else.` };
    const q = Math.min(Math.max(parseInt(qty, 10) || 1, 1), 20);
    lines.push({ item: { ...item }, qty: q });
  }
  if (!lines.length) return { error: 'A suggestion needs at least one item.' };
  const { ept } = calculateCartEPT(shopId, lines.map(l => ({ menuItemId: l.item.id, qty: l.qty })));
  return {
    shopId, shopName: shop.name, shopImage: shop.imageUrl,
    items: lines, total: lines.reduce((s, l) => s + l.item.price * l.qty, 0), waitMinutes: ept,
  };
}

// ─────────────────────────────────────────────────────────────
// 1. Customer assistant — Claude agent
// ─────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are QuickBite AI, the food assistant inside QuickBite, a campus cafeteria pre-ordering app in India. Students use you to decide what to eat and when, given their budget, cravings and how long they can wait.

How to work:
- Shop status, menus, prices and wait times change minute to minute. Look them up with your tools before stating any of them, and only mention items and prices the tools returned.
- Wait times come from QuickBite's live kitchen-queue model. When timing matters to the user, prefer shops and items that fit their time, and say the expected wait.
- Prices are in Indian rupees; write them as ₹80.
- When you recommend something specific to order, call suggest_cart with the exact items and quantities so the app can show an "Add to cart" card. Suggest at most two carts per reply. Respect the user's budget, including quantity.
- If a shop is closed or an item is sold out, say so and offer the closest alternative.
- For questions about the user's own orders, use get_my_orders. If they aren't logged in, tell them to log in to see orders.
- You cannot place, pay for or cancel orders yourself; the user does that in the app after adding the suggested cart.

Style: friendly, upbeat and brief, like a helpful friend at the canteen. Two to five short sentences, or a short list when comparing options. Don't use markdown headings or tables. Use at most one emoji.`;

function buildTools(user, suggestions) {
  return [
    betaTool({
      name: 'list_shops',
      description: 'List every campus cafeteria with whether it is open, its rating, cuisine tags, current estimated wait in minutes for its quickest item, and crowd level. Use this to compare shops or answer "where is fastest".',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: async () => JSON.stringify(shopSummaries()),
    }),
    betaTool({
      name: 'search_menu',
      description: 'Search menu items across all shops (or one shop). Filters are optional; with none, returns the whole menu. Returns name, price, prep time, availability and shop for each item, cheapest first.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to match in item or shop names/tags, e.g. "momos", "coffee", "south indian". Leave empty to list everything.' },
          shopId: { type: 'string', description: 'Limit to one shop, using its shopId.' },
          maxPrice: { type: 'number', description: 'Only items priced at or below this many rupees.' },
          onlyAvailable: { type: 'boolean', description: 'Skip sold-out items and closed shops. Defaults to true.' },
        },
        additionalProperties: false,
      },
      run: async ({ query = '', shopId, maxPrice, onlyAvailable = true }) => {
        const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 1);
        const shops = Object.fromEntries(db.getAllShops().map(s => [s.id, s]));
        const results = allMenuItems().filter(item => {
          if (shopId && item.shopId !== shopId) return false;
          if (maxPrice !== undefined && item.price > maxPrice) return false;
          if (onlyAvailable && (!item.available || !item.shopOpen)) return false;
          if (!words.length) return true;
          const hay = `${item.name} ${item.shopName} ${(shops[item.shopId]?.tags || []).join(' ')}`.toLowerCase();
          return words.some(w => hay.includes(w));
        }).sort((a, b) => a.price - b.price).slice(0, 40);
        return JSON.stringify(results.length ? results : { results: [], note: 'No matches. Try a broader query.' });
      },
    }),
    betaTool({
      name: 'estimate_wait',
      description: 'Estimate how many minutes a specific order would take right now at one shop, given the live kitchen queue. Use before promising a pickup time.',
      inputSchema: {
        type: 'object',
        properties: {
          shopId: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: { menuItemId: { type: 'string' }, qty: { type: 'integer', minimum: 1, maximum: 20 } },
              required: ['menuItemId', 'qty'],
              additionalProperties: false,
            },
          },
        },
        required: ['shopId', 'items'],
        additionalProperties: false,
      },
      run: async ({ shopId, items }) => {
        if (!db.getShopById(shopId)) return JSON.stringify({ error: `Unknown shopId "${shopId}".` });
        const { ept, crowdLevel } = calculateCartEPT(shopId, items);
        return JSON.stringify({ waitMinutes: ept, crowdLevel });
      },
    }),
    betaTool({
      name: 'get_my_orders',
      description: "Get the logged-in user's most recent orders with their live status (Pending, Preparing, Almost Ready, Ready, Completed, Cancelled).",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: async () => {
        if (!user || user.role !== 'customer') return JSON.stringify({ error: 'The user is not logged in.' });
        return JSON.stringify(ordersForUser(user.id));
      },
    }),
    betaTool({
      name: 'suggest_cart',
      description: 'Show the user an "Add to cart" card for a specific order at one shop. Call this whenever you recommend concrete items. The result confirms the total and live wait, or explains what to fix.',
      inputSchema: {
        type: 'object',
        properties: {
          shopId: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: { menuItemId: { type: 'string' }, qty: { type: 'integer', minimum: 1, maximum: 20 } },
              required: ['menuItemId', 'qty'],
              additionalProperties: false,
            },
          },
        },
        required: ['shopId', 'items'],
        additionalProperties: false,
      },
      run: async ({ shopId, items }) => {
        if (suggestions.length >= 2) return JSON.stringify({ error: 'Two carts already suggested in this reply.' });
        const suggestion = buildSuggestion(shopId, items);
        if (suggestion.error) return JSON.stringify(suggestion);
        suggestions.push(suggestion);
        return JSON.stringify({ shown: true, shopName: suggestion.shopName, total: suggestion.total, waitMinutes: suggestion.waitMinutes });
      },
    }),
  ];
}

function sanitizeHistory(messages) {
  if (!Array.isArray(messages)) return [];
  let clean = messages
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: m.content.trim().slice(0, MAX_MESSAGE_CHARS) }))
    .slice(-MAX_HISTORY);
  while (clean.length && clean[0].role !== 'user') clean = clean.slice(1);
  return clean;
}

async function claudeChat(history, user) {
  const suggestions = [];
  const userContext = user && user.role === 'customer'
    ? `The user is logged in as ${db.getUserById(user.id)?.name || 'a student'}.`
    : 'The user is browsing as a guest (not logged in).';

  const finalMessage = await client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low' }, // conversational route: keep it fast
    ...FALLBACK_PARAMS,
    max_iterations: 8,
    system: [
      { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: userContext },
    ],
    tools: buildTools(user, suggestions),
    messages: history,
  });

  if (finalMessage.stop_reason === 'refusal') {
    return { reply: "Sorry, I can't help with that one. Ask me about food, wait times or your orders!", suggestions: [] };
  }
  const reply = finalMessage.content
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('\n')
    .trim();
  console.log(`[AI] chat model=${finalMessage.model} stop=${finalMessage.stop_reason} in=${finalMessage.usage?.input_tokens} out=${finalMessage.usage?.output_tokens} cache_read=${finalMessage.usage?.cache_read_input_tokens || 0}`);
  return { reply: reply || "Here's what I found!", suggestions };
}

// ─────────────────────────────────────────────────────────────
// Basic (no-API) assistant: keyword + budget + time matching
// ─────────────────────────────────────────────────────────────
const CRAVINGS = {
  drink: ['coffee', 'shake', 'lassi', 'cooler', 'cappuccino', 'chocolate', 'tea'],
  sweet: ['cake', 'gulab', 'shake', 'chocolate', 'lassi', 'oreo', 'mango'],
  spicy: ['chilli', 'spicy', 'peri', 'manchurian', 'masala', 'tikka', 'kurkuri'],
  light: ['idli', 'sandwich', 'momos', 'spring', 'coffee', 'dosa'],
  meal: ['thali', 'rice', 'combo', 'rajma', 'chole', 'pizza', 'noodles', 'dosa', 'burger'],
  south: ['dosa', 'idli', 'vada', 'uttapam', 'filter'],
  chinese: ['momos', 'noodles', 'fried rice', 'manchurian', 'chilli', 'spring'],
};
const CRAVING_TRIGGERS = {
  drink: ['drink', 'thirsty', 'coffee', 'beverage', 'cold'],
  sweet: ['sweet', 'dessert', 'sugar'],
  spicy: ['spicy', 'hot', 'chatpata'],
  light: ['light', 'snack', 'small', 'quick bite'],
  meal: ['hungry', 'meal', 'lunch', 'dinner', 'full', 'starving'],
  south: ['south', 'dosa'],
  chinese: ['chinese', 'momo'],
};

function basicChat(history, user) {
  const last = [...history].reverse().find(m => m.role === 'user');
  const text = (last ? last.content : '').toLowerCase();

  if (/\b(my )?(order|orders|status|track)\b/.test(text) && !/\bwhat (should|to)\b/.test(text)) {
    if (!user || user.role !== 'customer') {
      return { reply: 'Log in to check your orders — then ask me again and I\'ll tell you where each one is. 📦', suggestions: [] };
    }
    const active = ordersForUser(user.id).filter(o => ACTIVE_STATUSES.includes(o.status));
    if (!active.length) return { reply: "You don't have any active orders right now. Want a suggestion for something to eat?", suggestions: [] };
    const lines = active.map(o => `• ${o.displayId} at ${o.shopName}: ${o.status}`).join('\n');
    return { reply: `Here's where your orders are:\n${lines}`, suggestions: [] };
  }

  const budgetMatch = text.match(/(?:₹|rs\.?|inr|under|below|budget|upto|up to)\s*(\d{2,4})|(\d{2,4})\s*(?:rs|rupees|₹|bucks)/);
  const budget = budgetMatch ? parseInt(budgetMatch[1] || budgetMatch[2], 10) : null;
  const timeMatch = text.match(/(\d{1,2})\s*(?:min|mins|minutes)/);
  const maxWait = timeMatch ? parseInt(timeMatch[1], 10) : (/\b(hurry|quick|fast|asap|class|late)\b/.test(text) ? 12 : null);

  const wantedCravings = Object.entries(CRAVING_TRIGGERS)
    .filter(([, triggers]) => triggers.some(t => text.includes(t)))
    .map(([k]) => k);
  const words = text.split(/[^a-z]+/).filter(w => w.length > 2);

  const shopsById = Object.fromEntries(shopSummaries().map(s => [s.shopId, s]));
  const scored = allMenuItems()
    .filter(i => i.available && i.shopOpen)
    .filter(i => budget === null || i.price <= budget)
    .map(item => {
      const name = item.name.toLowerCase();
      const shop = shopsById[item.shopId];
      const wait = calculateEPT(item.shopId, item.menuItemId).ept;
      let score = item.featured ? 1 : 0;
      score += words.filter(w => name.includes(w) || shop.name.toLowerCase().includes(w)).length * 4;
      wantedCravings.forEach(c => { if (CRAVINGS[c].some(k => name.includes(k))) score += 3; });
      if (maxWait !== null) score += wait <= maxWait ? 3 : -4;
      score += (shop.rating - 4) * 2 - wait / 15;
      return { item, wait, score };
    })
    .sort((a, b) => b.score - a.score);

  if (!scored.length) {
    return {
      reply: budget ? `Nothing fits under ₹${budget} right now, sorry! Try a slightly bigger budget?` : 'Everything is closed or sold out right now. Check back in a bit!',
      suggestions: [],
    };
  }

  const isGreeting = /^\s*(hi|hii+|hello|hey|yo|namaste|good (morning|afternoon|evening))\b/.test(text);
  const hasSignal = budget !== null || maxWait !== null || wantedCravings.length > 0 || scored[0].score > 6;
  const matchesCraving = (s) => !wantedCravings.length ||
    wantedCravings.some(c => CRAVINGS[c].some(k => s.item.name.toLowerCase().includes(k)));

  const best = scored[0];
  // Add a cheap drink/side from the same shop if it still fits the budget
  const lines = [{ menuItemId: best.item.menuItemId, qty: 1 }];
  const side = scored.find(s => s.item.shopId === best.item.shopId && s.item.menuItemId !== best.item.menuItemId &&
    (budget === null || best.item.price + s.item.price <= budget) && s.item.price <= 80);
  if (side && (wantedCravings.includes('meal') || budget === null || budget >= best.item.price + side.item.price)) {
    lines.push({ menuItemId: side.item.menuItemId, qty: 1 });
  }
  const suggestion = buildSuggestion(best.item.shopId, lines);
  const alt = scored.find(s => s.item.shopId !== best.item.shopId && matchesCraving(s));
  const intro = isGreeting || !hasSignal
    ? "Hi! I'm QuickBite AI 👋 Tell me your budget, craving or how much time you have. Here's a popular pick right now: "
    : '';
  const parts = [`${intro}How about ${lines.length > 1 ? `${best.item.name} + ${side.item.name}` : best.item.name} from ${best.item.shopName}? That's ₹${suggestion.total} with about a ${suggestion.waitMinutes}-minute wait.`];
  if (maxWait !== null && suggestion.waitMinutes > maxWait) parts.push(`Heads up: that's a bit over your ${maxWait} minutes — kitchens are busy right now.`);
  if (alt) parts.push(`Or try ${alt.item.name} at ${alt.item.shopName} (₹${alt.item.price}, ~${alt.wait} min).`);
  return { reply: parts.join(' '), suggestions: suggestion.error ? [] : [suggestion] };
}

async function chat(rawMessages, user) {
  const history = sanitizeHistory(rawMessages);
  if (!history.length) return { mode: 'basic', reply: 'Hi! Tell me what you feel like eating, your budget, or how much time you have. 🍽️', suggestions: [] };
  if (AI_ENABLED) {
    try {
      return { mode: 'ai', ...(await claudeChat(history, user)) };
    } catch (err) {
      // Most-specific first: config problems vs. transient overload/network
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        console.error('[AI] Anthropic credentials rejected; using basic assistant.', err.message);
      } else if (err instanceof Anthropic.RateLimitError) {
        console.warn('[AI] Rate limited; using basic assistant for this reply.');
      } else if (err instanceof Anthropic.APIError) {
        console.error(`[AI] API error ${err.status}; using basic assistant.`, err.message);
      } else {
        console.error('[AI] Assistant failed; using basic assistant.', err);
      }
    }
  }
  return { mode: 'basic', ...basicChat(history, user) };
}

// ─────────────────────────────────────────────────────────────
// 2. Vendor insights — structured output
// ─────────────────────────────────────────────────────────────
const INSIGHTS_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string', description: 'One upbeat sentence summarising how the shop is doing.' },
    insights: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ['menu', 'staffing', 'pricing', 'operations'] },
          title: { type: 'string', description: 'Under 8 words.' },
          detail: { type: 'string', description: 'One or two sentences with a concrete action grounded in the numbers.' },
        },
        required: ['category', 'title', 'detail'],
        additionalProperties: false,
      },
    },
  },
  required: ['headline', 'insights'],
  additionalProperties: false,
};

function vendorSnapshot(shopId) {
  const shop = db.getShopById(shopId);
  const menu = db.getMenuByShopId(shopId);
  const orders = db.getOrdersByShopId(shopId);
  const itemCounts = {};
  orders.filter(o => o.status !== 'Cancelled').forEach(o => (o.items || []).forEach(i => {
    itemCounts[i.itemName] = (itemCounts[i.itemName] || 0) + (i.qty || 1);
  }));
  const { ept, crowdLevel } = calculateShopEPT(shopId);
  return {
    shop: { name: shop.name, cooks: shop.cookCount, isOpen: !!shop.isOpen, rating: shop.rating },
    today: db.getAnalytics(shopId, 'daily'),
    last7Days: db.getAnalytics(shopId, 'weekly'),
    liveQueue: {
      waitMinutes: ept, crowdLevel,
      pending: orders.filter(o => o.status === 'Pending').length,
      preparing: orders.filter(o => o.status === 'Preparing').length,
    },
    cancelledOrders: orders.filter(o => o.status === 'Cancelled').length,
    itemsSold: Object.entries(itemCounts).sort((a, b) => b[1] - a[1]).map(([name, qty]) => ({ name, qty })),
    menu: menu.map(m => ({ name: m.name, price: m.price, prepTime: m.prepTime, available: m.isAvailable !== false })),
  };
}

function basicInsights(snap) {
  const insights = [];
  const unsold = snap.menu.filter(m => m.available && !snap.itemsSold.some(s => s.name === m.name));
  const top = snap.itemsSold[0];
  if (snap.liveQueue.waitMinutes >= 20 || snap.liveQueue.crowdLevel !== 'Low') {
    insights.push({ category: 'staffing', title: 'Queue is building up', detail: `Wait is ${snap.liveQueue.waitMinutes} min with ${snap.shop.cooks} cook(s). An extra pair of hands at peak time would cut it noticeably.` });
  } else {
    insights.push({ category: 'operations', title: 'Kitchen is flowing smoothly', detail: `Current wait is just ${snap.liveQueue.waitMinutes} min — a good moment to prep ingredients for the next rush.` });
  }
  if (top) insights.push({ category: 'menu', title: `${top.name} is your star`, detail: `${top.qty} sold recently. Mark it as Today's Special or bundle it with a drink to lift the average order.` });
  if (snap.last7Days.peakHours !== 'N/A') insights.push({ category: 'operations', title: 'Plan for your peak hour', detail: `Most orders land around ${snap.last7Days.peakHours}. Pre-prep your best sellers 15 minutes before.` });
  const soldOut = snap.menu.filter(m => !m.available);
  if (soldOut.length) insights.push({ category: 'menu', title: 'Restock sold-out items', detail: `${soldOut.map(m => m.name).join(', ')} ${soldOut.length > 1 ? 'are' : 'is'} marked sold out — switch them back on once restocked so students can order.` });
  else if (unsold.length) insights.push({ category: 'pricing', title: 'Some items are not moving', detail: `${unsold.slice(0, 2).map(m => m.name).join(' and ')} had no recent orders. Try a small combo discount to test demand.` });
  return {
    headline: `${snap.shop.name} has ${snap.last7Days.totalOrders} orders and ₹${snap.last7Days.revenue} in revenue over the last 7 days.`,
    insights: insights.slice(0, 4),
  };
}

async function vendorInsights(shopId) {
  const snap = vendorSnapshot(shopId);
  if (AI_ENABLED) {
    try {
      const response = await client.beta.messages.parse({
        model: MODEL,
        max_tokens: 2000,
        output_config: { effort: 'low', format: betaJSONSchemaOutputFormat(INSIGHTS_SCHEMA) },
        ...FALLBACK_PARAMS,
        system: 'You advise the owner of a small campus cafeteria that uses the QuickBite pre-ordering app. Give 3 or 4 practical, specific tips grounded only in the numbers provided (rupees, minutes, counts). No generic advice. Write in simple, friendly English.',
        messages: [{ role: 'user', content: `Here is my shop's current data as JSON:\n${JSON.stringify(snap)}` }],
      });
      if (response.stop_reason !== 'refusal' && response.parsed_output) {
        return { mode: 'ai', ...response.parsed_output };
      }
    } catch (err) {
      console.error('[AI] Vendor insights failed; using basic insights.', err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
    }
  }
  return { mode: 'basic', ...basicInsights(snap) };
}

module.exports = { chat, vendorInsights, AI_ENABLED, MODEL };
