const TOP_TOLERANCE = 1;
const DIRECTION_SLOP = 8;

/* Bind to one scroll container. The header is its sibling, content is its child.
   Call the returned cleanup function when unmounting. */
export function attachCavePullToRefresh({
  scroller, content, header, loader, status, onRefresh,
  threshold = 140, resistance = 0.9, hold = 108, minLoadingMs = 650, settleMs = 180,
  onState = () => {}, canRefresh = () => true, onError = () => {}
}) {
  if (!scroller || !content || !header || !loader || typeof onRefresh !== 'function')
    throw new TypeError('scroller, content, header, loader and onRefresh are required');
  if (!(threshold > 0) || !(resistance > 0) || !(hold >= 0) || !(minLoadingMs >= 0) || !(settleMs >= 0))
    throw new RangeError('Invalid pull-to-refresh options');
  let start = null, pulling = false, progress = 0, busy = false, disposed = false;
  let waitTimer = null, finishWait = null;
  const events = new AbortController();
  const request = new AbortController();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const original = { contentTransform:content.style.transform, contentTransition:content.style.transition,
    headerHeight:header.style.height, headerTransition:header.style.transition, busy:scroller.getAttribute('aria-busy') };
  const announce = text => { if (status && status.textContent !== text) status.textContent = text; };
  const state = (name, p = progress) => { if (!disposed) onState(name, p); };
  function display(distance, animate = false) {
    const transition = animate && !reduced.matches ? '240ms cubic-bezier(.2,.8,.2,1)' : 'none';
    content.style.transition = transition === 'none' ? 'none' : `transform ${transition}`;
    header.style.transition = transition === 'none' ? 'none' : `height ${transition}`;
    content.style.transform = `translateY(${distance}px)`;
    header.style.height = `${distance}px`;
  }
  function resetIndicator() {
    pulling = false; progress = 0;
    loader.setProgress(0); display(0, true);
    announce(''); state('idle');
  }
  function begin(x, y, target) {
    if (busy || disposed || !canRefresh() ||
      target.closest('input,select,textarea,[contenteditable],label,[role="slider"],[data-no-pull]')) return;
    // A horizontal list can still pass a vertical drag to the page.
    for (let node = target; node && node !== scroller; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight + TOP_TOLERANCE &&
          /^(auto|scroll)$/.test(getComputedStyle(node).overflowY)) return;
    }
    const remaining = scroller.scrollTop > TOP_TOLERANCE ? scroller.scrollTop : 0;
    start = { x, y, lastY: y, edgeY: y + remaining, vertical: false };
  }
  function move(x, y, event) {
    if (!start || busy) return;
    if (!start.vertical) {
      const dx = Math.abs(x - start.x);
      const dy = Math.abs(y - start.y);
      if (Math.max(dx, dy) < DIRECTION_SLOP) return;
      if (dx > dy) { start = null; return; }
      start.vertical = true;
    }
    const lastY = start.lastY;
    start.lastY = y;
    if (scroller.scrollTop > TOP_TOLERANCE) {
      // The browser can apply a move's native scroll before or after this
      // listener. Count at most the part of that move needed to reach the top.
      const consumedThrough = Math.min(y, lastY + scroller.scrollTop);
      start.edgeY = Math.max(start.edgeY, consumedThrough);
      if (pulling) resetIndicator();
      return;
    }
    const dy = y - start.edgeY;
    if (!pulling && dy < DIRECTION_SLOP) return;
    if (!canRefresh()) {
      start = null;
      resetIndicator();
      return;
    }
    pulling = true;
    // Once native scrolling has begun, moves may be non-cancelable. The
    // scroller's overscroll-behavior keeps the viewport at the edge.
    if (event.cancelable) event.preventDefault();
    const distance = Math.min(hold*1.6, Math.max(0,dy)*resistance);
    progress = Math.min(1,Math.max(0,dy)/threshold);
    loader.setProgress(progress); display(distance);
    announce(progress >= 1 ? 'Loslassen zum Aktualisieren' : 'Zum Aktualisieren herunterziehen');
    state(progress >= 1 ? 'armed' : 'pulling');
  }
  function delay(ms) {
    return new Promise(resolve => { finishWait = resolve; waitTimer = setTimeout(() => { finishWait = null; resolve(); },ms); });
  }
  async function refresh() {
    if (busy || disposed || !canRefresh()) return;
    start = null; pulling = false; busy = true;
    display(hold,true); loader.setLoading();
    scroller.setAttribute('aria-busy','true');
    announce('Wird aktualisiert …'); state('loading',1);
    const loadingStarted = performance.now();
    try {
      // Fetch immediately; only fast successes wait for a brief visible turn.
      await onRefresh({signal:request.signal});
      if (disposed) return;
      const remaining = reduced.matches ? 0 : minLoadingMs - (performance.now() - loadingStarted);
      if (remaining > 0) await delay(remaining);
      if (disposed) return;
      loader.setComplete(); announce('Aktualisiert'); state('complete',1);
      await delay(settleMs);
    } catch(error) {
      if (disposed) return;
      announce('Aktualisieren fehlgeschlagen. Erneut versuchen.'); state('error',1);
      onError(error);
      scroller.dispatchEvent(new CustomEvent('cave-refresh-error',{detail:error}));
    } finally {
      if (!disposed) { busy = false; scroller.setAttribute('aria-busy','false'); resetIndicator(); }
    }
  }
  function end(cancelled = false) {
    if (!start) return;
    start = null;
    if (pulling && progress >= 1 && !cancelled && scroller.scrollTop <= TOP_TOLERANCE && canRefresh()) refresh();
    else if (pulling && !busy) resetIndicator();
    pulling = false;
  }
  function on(type,fn,options = {}) { scroller.addEventListener(type,fn,{...options,signal:events.signal}); }
  on('touchstart',e => {
    if (e.touches.length !== 1) { end(true); return; }
    const t=e.touches[0]; begin(t.clientX,t.clientY,e.target);
  },{passive:true});
  on('touchmove',e => {
    if(e.touches.length !== 1){end(true);return;}
    const t=e.touches[0]; move(t.clientX,t.clientY,e);
  },{passive:false});
  on('touchend',e => {
    if (e.touches.length) { end(true); return; }
    if (start?.vertical && e.changedTouches.length) {
      const t = e.changedTouches[0];
      move(t.clientX, t.clientY, e);
    }
    end();
  });
  on('touchcancel',() => end(true));
  resetIndicator();
  function cleanup() {
    disposed = true; events.abort(); request.abort(); clearTimeout(waitTimer);
    if(finishWait) finishWait();
    loader.setProgress(0);
    content.style.transform=original.contentTransform; content.style.transition=original.contentTransition;
    header.style.height=original.headerHeight; header.style.transition=original.headerTransition;
    if(original.busy === null) scroller.removeAttribute('aria-busy'); else scroller.setAttribute('aria-busy',original.busy);
  }
  cleanup.refresh = refresh;
  return cleanup;
};
