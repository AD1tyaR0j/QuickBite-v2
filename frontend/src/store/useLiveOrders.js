import { useEffect, useRef } from 'react';
import { API_BASE_URL, IS_NATIVE } from '../config.js';

// Resolve the same backend the fetch() interceptor in main.jsx uses
function apiBase() {
  const override = localStorage.getItem('quickbite-api-base-url');
  if (override) return override;
  return IS_NATIVE ? API_BASE_URL : '';
}

/**
 * Subscribe to live order events from the backend (Server-Sent Events).
 * Vendors receive events for their shop, customers for their own orders.
 * EventSource reconnects on its own, so callers should keep a slow poll
 * as a safety net rather than relying on this alone.
 *
 * @param {string|null} token  JWT of the logged-in user
 * @param {(event: {type: string, orderId: string, displayId: string, shopId: string, status: string, itemName: string}) => void} onOrder
 */
export function useLiveOrders(token, onOrder) {
  const handlerRef = useRef(onOrder);
  handlerRef.current = onOrder;

  useEffect(() => {
    if (!token || typeof EventSource === 'undefined') return undefined;
    const source = new EventSource(`${apiBase()}/api/events?token=${encodeURIComponent(token)}`);
    source.addEventListener('order', (e) => {
      try {
        handlerRef.current?.(JSON.parse(e.data));
      } catch (err) {
        console.error('Bad live event:', err);
      }
    });
    return () => source.close();
  }, [token]);
}
