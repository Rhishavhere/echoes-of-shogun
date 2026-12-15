/**
 * Coalesces bursts of incoming sensor samples inside a minimum interval window
 * so the latest valid monotonic sample is always preserved and forwarded as
 * soon as the window opens, instead of dropping newer samples in a burst.
 */
export function createRelayCoalescer({
  minIntervalMs = 10,
  onForward,
  onCoalesce,
  now = () => Date.now(),
}) {
  let lastSentAt = 0;
  let latestTime = -1;
  let latestEpoch = 0;
  let pending = null;
  let timer = null;

  function flush() {
    timer = null;
    if (!pending) return;
    const item = pending;
    pending = null;
    lastSentAt = now();
    onForward(item.values, item.receivedAt);
  }

  function push(values, receivedAt = 0) {
    if (values[1] <= latestTime || values[0] < latestEpoch) {
      return "stale";
    }
    latestTime = values[1];
    latestEpoch = values[0];

    const t = now();
    const elapsed = t - lastSentAt;
    if (elapsed >= minIntervalMs && !timer) {
      lastSentAt = t;
      onForward(values, receivedAt);
      return "forwarded";
    }

    onCoalesce?.(pending !== null);
    pending = { values, receivedAt };
    if (!timer) {
      const waitMs = Math.max(1, minIntervalMs - elapsed);
      timer = setTimeout(flush, waitMs);
    }
    return "coalesced";
  }

  function clear() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  }

  function reset() {
    clear();
    lastSentAt = 0;
    latestTime = -1;
    latestEpoch = 0;
  }

  return { push, clear, reset };
}
