import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SplashScreen } from '@capacitor/splash-screen';
import { Network } from '@capacitor/network';
import { LocalNotifications } from '@capacitor/local-notifications';
import { useApp } from '../store/AppContext.jsx';
import { useLiveOrders } from '../store/useLiveOrders.js';
import { IS_NATIVE } from '../config.js';
import { kitchenAlertsEnabled } from '../store/kitchenAlerts.js';

// Customer-facing copy for each status change worth interrupting someone for
const CUSTOMER_MESSAGES = {
  Preparing: (e) => ({ title: 'Order accepted 👨‍🍳', body: `${e.displayId} is being prepared now.` }),
  'Almost Ready': (e) => ({ title: 'Almost ready ⏳', body: `${e.displayId} will be ready in a moment. Head to the counter!` }),
  Ready: (e) => ({ title: 'Your order is ready! 🎉', body: `${e.displayId} (${e.itemName}) is ready for pickup.` }),
  Cancelled: (e) => ({ title: 'Order cancelled', body: `${e.displayId} was cancelled.` }),
};

let notificationId = 1;

async function notify({ title, body, url }) {
  try {
    await LocalNotifications.schedule({
      notifications: [{ id: notificationId++, title, body, extra: { url } }],
    });
  } catch (err) {
    console.warn('Local notification failed:', err);
  }
}

/**
 * Native app integration that sits once at the top of the app:
 *  - hides the splash screen once auth has resolved (no white flash)
 *  - shows an offline banner when the device loses connectivity
 *  - turns live order events into system notifications while the app is
 *    in the background, and opens the right screen when one is tapped
 */
export default function NativeShell() {
  const { token, currentUser, vendorUser, authLoading, addToast } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [online, setOnline] = useState(true);
  const askedPermission = useRef(false);
  const toastRef = useRef(addToast);
  toastRef.current = addToast;

  // Splash: keep the branded splash up until we know who is logged in
  useEffect(() => {
    if (IS_NATIVE && !authLoading) SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {});
  }, [authLoading]);

  // Connectivity banner (works on web too, via navigator.onLine)
  useEffect(() => {
    Network.getStatus().then((s) => setOnline(s.connected)).catch(() => {});
    const handle = Network.addListener('networkStatusChange', (s) => {
      setOnline(s.connected);
      if (s.connected) toastRef.current('Back Online', 'Connection restored.', 'success');
    });
    return () => { handle.then((h) => h.remove()); };
  }, []);

  // Ask for notification permission once someone is logged in
  useEffect(() => {
    if (!IS_NATIVE || askedPermission.current || !(currentUser || vendorUser)) return;
    askedPermission.current = true;
    LocalNotifications.checkPermissions()
      .then((p) => (p.display === 'granted' ? p : LocalNotifications.requestPermissions()))
      .catch(() => {});
  }, [currentUser, vendorUser]);

  // Tapping a notification opens the related screen
  useEffect(() => {
    if (!IS_NATIVE) return undefined;
    const handle = LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const url = action.notification?.extra?.url;
      if (url) navigate(url);
    });
    return () => { handle.then((h) => h.remove()); };
  }, [navigate]);

  useLiveOrders(token, (event) => {
    const inBackground = document.visibilityState !== 'visible';

    if (vendorUser && event.type === 'order.created' && event.status === 'Pending') {
      // The live dashboard already shows an in-app toast while visible
      if (IS_NATIVE && inBackground && kitchenAlertsEnabled()) {
        notify({
          title: 'New order 🛎️',
          body: `${event.displayId} — ${event.itemName}`,
          url: `/vendor/${event.shopId}/live`,
        });
      }
      return;
    }

    if (currentUser && event.type === 'order.updated') {
      const message = CUSTOMER_MESSAGES[event.status]?.(event);
      if (!message) return;
      const url = `/customer/track/${event.orderId}`;
      if (IS_NATIVE && inBackground) {
        notify({ ...message, url });
      } else if (!location.pathname.startsWith('/customer/track') && !location.pathname.startsWith('/customer/orders')) {
        // The tracker shows its own update; elsewhere, surface it as a toast
        addToast(message.title, message.body, event.status === 'Cancelled' ? 'error' : 'success');
      }
    }
  });

  if (online) return null;
  return (
    <div className="fixed top-0 inset-x-0 z-[10000] pt-safe bg-zinc-900 text-white text-xs font-bold flex items-center justify-center gap-2 py-2 shadow-lg">
      <span className="material-symbols-outlined text-[16px]">cloud_off</span>
      You're offline — showing the last loaded data
    </div>
  );
}
