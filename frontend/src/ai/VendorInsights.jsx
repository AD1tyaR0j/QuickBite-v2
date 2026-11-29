import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useApp } from '../store/AppContext.jsx';
import { listVariants, itemVariants } from '../ui/motion.jsx';

const ICONS = { menu: 'restaurant_menu', staffing: 'groups', pricing: 'sell', operations: 'speed' };
const TINTS = {
  menu: 'bg-orange-100 text-orange-600 dark:bg-orange-950/40 dark:text-orange-300',
  staffing: 'bg-sky-100 text-sky-600 dark:bg-sky-950/40 dark:text-sky-300',
  pricing: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-300',
  operations: 'bg-violet-100 text-violet-600 dark:bg-violet-950/40 dark:text-violet-300',
};

/** AI tips for the vendor, generated from the shop's own sales + queue data. */
export default function VendorInsights({ shopId }) {
  const { fetchApi } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApi(`/api/ai/vendor-insights?shopId=${shopId}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      setData(json.data);
    } catch (e) {
      setError(e.message || 'Could not load insights');
    } finally {
      setLoading(false);
    }
  }, [shopId, fetchApi]);

  useEffect(() => { load(); }, [shopId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="mb-8 rounded-3xl p-5 bg-gradient-to-br from-orange-50 via-white to-pink-50 dark:from-[#1a2d5a] dark:via-[#101f42] dark:to-[#2a1640] border border-orange-100 dark:border-[#2e4374] shadow-sm relative overflow-hidden"
    >
      <motion.div
        className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-orange-300/20 blur-2xl"
        animate={{ scale: [1, 1.2, 1] }}
        transition={{ duration: 5, repeat: Infinity }}
      />
      <div className="flex items-center justify-between mb-3 relative">
        <h2 className="font-headline font-black text-base flex items-center gap-2 text-on-surface dark:text-white">
          <span className="material-symbols-outlined text-orange-500" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
          AI Insights
          {data?.mode && (
            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/70 dark:bg-black/20 text-zinc-500">
              {data.mode === 'ai' ? 'Claude' : 'Smart'}
            </span>
          )}
        </h2>
        <motion.button
          whileTap={{ scale: 0.9, rotate: 180 }}
          onClick={load}
          disabled={loading}
          aria-label="Refresh insights"
          className="w-8 h-8 rounded-full bg-white/80 dark:bg-black/20 flex items-center justify-center text-zinc-500 disabled:opacity-50"
        >
          <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>refresh</span>
        </motion.button>
      </div>

      <AnimatePresence mode="wait">
        {loading && !data ? (
          <motion.div key="skeleton" exit={{ opacity: 0 }} className="space-y-2 relative">
            {[0, 1, 2].map(i => <div key={i} className="h-14 rounded-2xl shimmer" />)}
          </motion.div>
        ) : error ? (
          <motion.p key="error" className="text-xs text-red-600 relative">{error}</motion.p>
        ) : data && (
          <motion.div key={data.headline} variants={listVariants} initial="hidden" animate="show" className="space-y-2 relative">
            <motion.p variants={itemVariants} className="text-sm font-semibold text-on-surface dark:text-zinc-200 mb-1">{data.headline}</motion.p>
            {data.insights.map((tip, i) => (
              <motion.div key={i} variants={itemVariants} className="flex gap-3 bg-white/80 dark:bg-black/20 rounded-2xl p-3">
                <span className={`material-symbols-outlined text-[18px] w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${TINTS[tip.category] || TINTS.operations}`}>
                  {ICONS[tip.category] || 'lightbulb'}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-black text-on-surface dark:text-white">{tip.title}</p>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed mt-0.5">{tip.detail}</p>
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
