/* Bind to one scroll container. The header is its sibling, content is its child.
   Call the returned cleanup function when unmounting. */
window.attachCavePullToRefresh = function ({
  scroller, content, header, loader, status, onRefresh,
  threshold = 140, resistance = 0.55, hold = 124, settleMs = 380,
  onState = () => {}
}) {
  if (!scroller || !content || !header || !loader || typeof onRefresh !== 'function')
    throw new TypeError('scroller, content, header, loader and onRefresh are required');
  if (!(threshold > 0) || !(resistance > 0) || !(hold >= 0) || !(settleMs >= 0))
    throw new RangeError('Invalid pull-to-refresh options');
  let start = null, pulling = false, progress = 0, busy = false, disposed = false;
  let mouseId = null, waitTimer = null, finishWait = null;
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
  function reset() {
    start = null; pulling = false; progress = 0;
    loader.setProgress(0); display(0, true);
    announce('Zum Aktualisieren herunterziehen'); state('idle');
  }
  function begin(x,y,target) {
    if (busy || disposed || scroller.scrollTop > 0 || target.closest('button,a,input,select,textarea,[contenteditable="true"],[data-no-pull]')) return false;
    start = {x,y}; pulling = false; return true;
  }
  function move(x,y,event) {
    if (!start || busy) return;
    const dy = y-start.y, dx = x-start.x;
    if (!pulling) {
      if (dy < 0 || Math.abs(dx) > Math.max(8,dy) || scroller.scrollTop > 0) { start = null; return; }
      // Cancel from the first downward event, before the browser takes scrolling.
      if (dy <= 0) return;
      if (!event.cancelable) { reset(); return; }
      pulling = true;
    }
    if (!event.cancelable) { reset(); return; }
    event.preventDefault();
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
    if (busy || disposed) return;
    start = null; pulling = false; busy = true;
    display(hold,true); loader.setLoading();
    scroller.setAttribute('aria-busy','true');
    announce('Wird aktualisiert …'); state('loading',1);
    try {
      // Resolve only when the app's real request has completed.
      await onRefresh({signal:request.signal});
      if (disposed) return;
      loader.setComplete(); announce('Aktualisiert'); state('complete',1);
      await delay(settleMs);
    } catch(error) {
      if (disposed) return;
      announce('Aktualisieren fehlgeschlagen. Erneut versuchen.'); state('error',1);
      scroller.dispatchEvent(new CustomEvent('cave-refresh-error',{detail:error}));
      await delay(1800);
    } finally {
      if (!disposed) { busy = false; scroller.setAttribute('aria-busy','false'); reset(); }
    }
  }
  function end(cancelled = false) {
    if (!start) return;
    start = null;
    if (pulling && progress >= 1 && !cancelled) refresh();
    else if (!busy) reset();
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
  on('touchend',() => end());
  on('touchcancel',() => end(true));
  // Mouse support is useful for desktop previews. Touch uses the handlers above.
  on('pointerdown',e => {
    if(e.pointerType !== 'mouse' || e.button !== 0) return;
    if(begin(e.clientX,e.clientY,e.target)) { mouseId=e.pointerId; scroller.setPointerCapture(mouseId); }
  });
  on('pointermove',e => {if(e.pointerId === mouseId) move(e.clientX,e.clientY,e);});
  on('pointerup',e => {if(e.pointerId === mouseId){mouseId=null;end();}});
  on('pointercancel',e => {if(e.pointerId === mouseId){mouseId=null;end(true);}});
  on('lostpointercapture',() => {mouseId=null;end(true);});
  reset();
  function cleanup() {
    disposed = true; events.abort(); request.abort(); clearTimeout(waitTimer);
    if(finishWait) finishWait();
    if(mouseId !== null && scroller.hasPointerCapture(mouseId)) scroller.releasePointerCapture(mouseId);
    loader.setProgress(0);
    content.style.transform=original.contentTransform; content.style.transition=original.contentTransition;
    header.style.height=original.headerHeight; header.style.transition=original.headerTransition;
    if(original.busy === null) scroller.removeAttribute('aria-busy'); else scroller.setAttribute('aria-busy',original.busy);
  }
  cleanup.refresh = refresh;
  return cleanup;
};
