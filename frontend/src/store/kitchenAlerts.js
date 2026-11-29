// Vendor "Kitchen Alerts" preference + a short new-order chime.
const KEY = 'quickbite-kitchen-alerts';

export function kitchenAlertsEnabled() {
  try {
    return localStorage.getItem(KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setKitchenAlertsEnabled(enabled) {
  try { localStorage.setItem(KEY, String(enabled)); } catch { /* storage unavailable */ }
}

let audioCtx;
/** Two-note "ding-dong" generated with Web Audio (no sound file to ship). */
export function playChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    const now = audioCtx.currentTime;
    [[880, 0], [660, 0.18]].forEach(([freq, offset]) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.35);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.4);
    });
  } catch {
    /* audio blocked until the user interacts with the page; ignore */
  }
}
