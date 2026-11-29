import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useApp } from '../store/AppContext.jsx';
import { haptics } from '../store/haptics.js';
import { getFoodImage } from '../foodImageMap.js';

const STORAGE_KEY = 'quickbite-ai-chat';
const QUICK_PROMPTS = [
  { label: '⚡ Something quick', text: 'I have 10 minutes before class. What can I get fast?' },
  { label: '💸 Under ₹100', text: "I'm hungry, budget ₹100. What should I get?" },
  { label: '🌶️ Spicy', text: 'I want something spicy' },
  { label: '☕ Coffee', text: 'Where can I get coffee with the shortest wait?' },
  { label: '📦 My order', text: 'Where is my order?' },
];

const WELCOME = {
  role: 'assistant',
  content: "Hi! I'm QuickBite AI ✨ Tell me what you're craving, your budget, or how much time you have, and I'll find the best pick with live wait times.",
};

// Hide the launcher where it would cover checkout controls
const HIDDEN_ON = ['/customer/payment', '/customer/confirm', '/customer/track'];

function loadChat() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
    return Array.isArray(saved) && saved.length ? saved : [WELCOME];
  } catch {
    return [WELCOME];
  }
}

function TypingDots() {
  return (
    <div className="flex gap-1 px-4 py-3 bg-white dark:bg-[#1a2d5a] rounded-2xl rounded-bl-md w-fit shadow-sm">
      {[0, 1, 2].map(i => (
        <motion.span
          key={i}
          className="w-2 h-2 rounded-full bg-orange-400"
          animate={{ y: [0, -5, 0], opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 0.8, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
    </div>
  );
}

function SuggestionCard({ suggestion, onAdd, added }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.1 }}
      className="mt-2 bg-white dark:bg-[#1a2d5a] rounded-2xl border border-orange-100 dark:border-[#2e4374] overflow-hidden shadow-sm"
    >
      <div className="flex items-center justify-between px-3 py-2 bg-orange-50 dark:bg-orange-950/20">
        <span className="text-xs font-black text-orange-700 dark:text-orange-300 truncate">{suggestion.shopName}</span>
        <span className="text-[10px] font-bold text-orange-600 dark:text-orange-300 flex items-center gap-0.5 shrink-0">
          <span className="material-symbols-outlined text-[13px]">schedule</span>~{suggestion.waitMinutes} min
        </span>
      </div>
      <div className="px-3 py-2 space-y-1.5">
        {suggestion.items.map(({ item, qty }) => (
          <div key={item.id} className="flex items-center gap-2">
            <img
              src={getFoodImage(item.name, item.imageUrl)}
              alt=""
              className="w-8 h-8 rounded-lg object-cover bg-slate-100"
              onError={(e) => { e.target.style.visibility = 'hidden'; }}
            />
            <span className="flex-1 text-xs font-semibold text-on-surface dark:text-white truncate">{qty}× {item.name}</span>
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-300">₹{item.price * qty}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between px-3 py-2 border-t border-slate-100 dark:border-[#2e4374]">
        <span className="text-sm font-black text-on-surface dark:text-white">₹{suggestion.total}</span>
        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={onAdd}
          disabled={added}
          className={`text-xs font-black px-3 py-1.5 rounded-full flex items-center gap-1 transition-colors ${
            added ? 'bg-green-500 text-white' : 'bg-primary-gradient text-slate-900 shadow-md'
          }`}
        >
          <span className="material-symbols-outlined text-[15px]">{added ? 'check' : 'add_shopping_cart'}</span>
          {added ? 'Added' : 'Add to cart'}
        </motion.button>
      </div>
    </motion.div>
  );
}

export default function AIAssistant() {
  const { fetchApi, addToCart, addToast } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(loadChat);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [mode, setMode] = useState(null);
  const [addedKeys, setAddedKeys] = useState({});
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30))); } catch { /* private mode */ }
  }, [messages]);

  useEffect(() => {
    if (open && mode === null) {
      fetch('/api/ai/status').then(r => r.json()).then(j => j.success && setMode(j.data.mode)).catch(() => {});
    }
  }, [open, mode]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking, open]);

  const hidden = !location.pathname.startsWith('/customer') || HIDDEN_ON.some(p => location.pathname.startsWith(p));

  const send = async (text) => {
    const content = (text ?? input).trim();
    if (!content || thinking) return;
    haptics.light();
    setInput('');
    const next = [...messages, { role: 'user', content }];
    setMessages(next);
    setThinking(true);
    try {
      const res = await fetchApi('/api/ai/chat', {
        method: 'POST',
        // Only plain text turns go to the server; cards stay client-side
        body: JSON.stringify({ messages: next.filter(m => m !== WELCOME).map(({ role, content: c }) => ({ role, content: c })) }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'AI unavailable');
      setMode(json.data.mode);
      setMessages(m => [...m, { role: 'assistant', content: json.data.reply, suggestions: json.data.suggestions }]);
      haptics.success();
    } catch (e) {
      setMessages(m => [...m, { role: 'assistant', content: `Sorry, I couldn't reach the kitchen just now (${e.message}). Try again in a moment!`, error: true }]);
    } finally {
      setThinking(false);
    }
  };

  const addSuggestion = (suggestion, key) => {
    suggestion.items.forEach(({ item, qty }) => addToCart(suggestion.shopId, item, qty));
    setAddedKeys(k => ({ ...k, [key]: true }));
    haptics.medium();
    addToast('Added to cart', `${suggestion.items.length} item(s) from ${suggestion.shopName}`, 'success');
  };

  const reset = () => {
    setMessages([WELCOME]);
    setAddedKeys({});
  };

  if (hidden) return null;

  return (
    <>
      {/* Launcher */}
      <AnimatePresence>
        {!open && (
          <motion.button
            id="ai-assistant-btn"
            aria-label="Open QuickBite AI"
            initial={{ scale: 0, rotate: -90 }}
            animate={{ scale: 1, rotate: 0 }}
            exit={{ scale: 0, rotate: 90 }}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18 }}
            onClick={() => { haptics.light(); setOpen(true); }}
            className="fixed right-4 bottom-28 md:bottom-28 z-[60] w-14 h-14 rounded-full bg-gradient-to-br from-orange-400 via-orange-500 to-pink-500 text-white shadow-xl shadow-orange-500/30 flex items-center justify-center"
          >
            <motion.span
              className="absolute inset-0 rounded-full bg-orange-400"
              animate={{ scale: [1, 1.45], opacity: [0.45, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
            />
            <span className="material-symbols-outlined text-[28px] relative" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Chat sheet */}
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              className="fixed inset-0 z-[70] bg-slate-950/40 backdrop-blur-sm"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <motion.section
              role="dialog"
              aria-label="QuickBite AI"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 260, damping: 30 }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.4 }}
              onDragEnd={(_, info) => { if (info.offset.y > 120) setOpen(false); }}
              className="fixed inset-x-0 bottom-0 z-[80] max-w-xl mx-auto h-[85vh] bg-slate-50 dark:bg-[#0a1128] rounded-t-[28px] shadow-2xl flex flex-col pb-safe"
            >
              {/* Header */}
              <div className="pt-2 pb-3 px-4 border-b border-slate-200/70 dark:border-[#2e4374]/50 bg-white dark:bg-[#101f42] rounded-t-[28px]">
                <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-600 rounded-full mx-auto mb-3" />
                <div className="flex items-center gap-3">
                  <motion.div
                    className="w-10 h-10 rounded-2xl bg-gradient-to-br from-orange-400 to-pink-500 flex items-center justify-center text-white"
                    animate={{ rotate: [0, 8, -8, 0] }}
                    transition={{ duration: 2.5, repeat: Infinity, repeatDelay: 2 }}
                  >
                    <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
                  </motion.div>
                  <div className="flex-1 min-w-0">
                    <h2 className="font-headline font-black text-base text-on-surface dark:text-white leading-tight">QuickBite AI</h2>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                      <span className={`w-1.5 h-1.5 rounded-full ${mode === 'ai' ? 'bg-green-500' : 'bg-amber-400'}`} />
                      {mode === 'basic' ? 'Smart suggestions · live wait times' : 'Powered by Claude · live wait times'}
                    </p>
                  </div>
                  <button onClick={reset} aria-label="New chat" className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-zinc-500">
                    <span className="material-symbols-outlined text-[20px]">restart_alt</span>
                  </button>
                  <button onClick={() => setOpen(false)} aria-label="Close" className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-zinc-500">
                    <span className="material-symbols-outlined text-[22px]">close</span>
                  </button>
                </div>
              </div>

              {/* Messages */}
              <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3 no-scrollbar">
                {messages.map((m, idx) => (
                  <motion.div
                    key={idx}
                    initial={{ opacity: 0, y: 10, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.25 }}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div className={`max-w-[85%] ${m.role === 'user' ? '' : 'w-full'}`}>
                      <div className={`px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line shadow-sm ${
                        m.role === 'user'
                          ? 'bg-gradient-to-br from-orange-500 to-orange-600 text-white rounded-2xl rounded-br-md ml-auto w-fit'
                          : m.error
                            ? 'bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 rounded-2xl rounded-bl-md w-fit'
                            : 'bg-white dark:bg-[#1a2d5a] text-on-surface dark:text-white rounded-2xl rounded-bl-md w-fit'
                      }`}>
                        {m.content}
                      </div>
                      {m.suggestions?.map((s, i) => {
                        const key = `${idx}-${i}`;
                        return <SuggestionCard key={key} suggestion={s} added={!!addedKeys[key]} onAdd={() => addSuggestion(s, key)} />;
                      })}
                      {m.suggestions?.length > 0 && Object.keys(addedKeys).some(k => k.startsWith(`${idx}-`)) && (
                        <motion.button
                          initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                          onClick={() => { setOpen(false); navigate(`/customer/confirm/${m.suggestions[0].shopId}/cart`); }}
                          className="mt-2 text-xs font-black text-orange-600 dark:text-orange-400 flex items-center gap-1"
                        >
                          Go to checkout <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                        </motion.button>
                      )}
                    </div>
                  </motion.div>
                ))}
                {thinking && <TypingDots />}
              </div>

              {/* Quick prompts + input */}
              <div className="border-t border-slate-200/70 dark:border-[#2e4374]/50 bg-white dark:bg-[#101f42] px-3 pt-2 pb-3">
                <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
                  {QUICK_PROMPTS.map((p, i) => (
                    <motion.button
                      key={p.label}
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.15 + i * 0.05 }}
                      whileTap={{ scale: 0.93 }}
                      onClick={() => send(p.text)}
                      disabled={thinking}
                      className="shrink-0 text-xs font-bold px-3 py-1.5 rounded-full bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 border border-orange-100 dark:border-orange-900/40 disabled:opacity-50"
                    >
                      {p.label}
                    </motion.button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => { e.preventDefault(); send(); }}
                  className="flex items-center gap-2 bg-slate-100 dark:bg-[#0a1128] rounded-full pl-4 pr-1.5 py-1.5"
                >
                  <input
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    maxLength={1000}
                    placeholder="Ask for a recommendation…"
                    className="flex-1 bg-transparent border-none focus:ring-0 text-sm dark:text-white placeholder:text-zinc-400 p-0"
                  />
                  <motion.button
                    type="submit"
                    aria-label="Send"
                    whileTap={{ scale: 0.85 }}
                    disabled={!input.trim() || thinking}
                    className="w-9 h-9 rounded-full bg-primary-gradient text-slate-900 flex items-center justify-center disabled:opacity-40"
                  >
                    <span className="material-symbols-outlined text-[20px]">send</span>
                  </motion.button>
                </form>
              </div>
            </motion.section>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
