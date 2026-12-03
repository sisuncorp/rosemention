/** Counts the time the page is visible; reports once per page via the callback. */
export function startEngagement(onLeave: (engagedMs: number) => void, onHide: () => void) {
  let total = 0;
  let since: number | null = document.visibilityState === 'hidden' ? null : Date.now();
  let sent = false;

  function pause(): void {
    if (since !== null) {
      total += Date.now() - since;
      since = null;
    }
  }
  function leave(): void {
    pause();
    if (!sent) {
      sent = true;
      try {
        onLeave(total);
      } catch {
        /* ignore */
      }
    }
    try {
      onHide();
    } catch {
      /* ignore */
    }
  }
  function onVis(): void {
    if (document.visibilityState === 'hidden') leave();
    else if (since === null) since = Date.now();
  }
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', leave);
}
