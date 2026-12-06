/**
 * Runs `onTick` every `ms` milliseconds. A tick that comes while the previous run is still going is
 * skipped (logged), so slow runs never pile up. Errors are logged and never stop the schedule.
 *
 * @returns {{ stop: () => void, tick: () => Promise<void> }}
 */
function startEvery(ms, onTick, label = 'scheduler') {
  let running = false;
  const tick = async () => {
    if (running) {
      console.log(`[${label}] previous run still going — skipping this one`);
      return;
    }
    running = true;
    try {
      await onTick();
    } catch (err) {
      console.error(`[${label}] scheduled run failed:`, err.message);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, ms);
  timer.unref?.();
  return { stop: () => clearInterval(timer), tick };
}

const DEFAULT_CLEAR_NOTIFICATIONS_MINUTES = 60;

/**
 * Minutes between scheduled `/clear-notification` runs, from CLEAR_NOTIFICATIONS_EVERY_MINUTES.
 * Unset/empty/invalid → 60; `0`/`off`/`false`/`no` → null (schedule off).
 */
function clearNotificationsEveryMinutes(raw = process.env.CLEAR_NOTIFICATIONS_EVERY_MINUTES) {
  const value = (raw || '').trim().toLowerCase();
  if (['0', 'off', 'false', 'no'].includes(value)) return null;
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes > 0 ? minutes : DEFAULT_CLEAR_NOTIFICATIONS_MINUTES;
}

module.exports = { startEvery, clearNotificationsEveryMinutes, DEFAULT_CLEAR_NOTIFICATIONS_MINUTES };
