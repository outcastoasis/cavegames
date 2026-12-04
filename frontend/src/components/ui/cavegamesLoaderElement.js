/* Adapted from public/cavegames-loader; shared by initial loading and refresh. */
/* Cavegames · dependency-free, seekable SVG animation. */
(() => {
  const ARTWORK = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 512 400\" fill=\"none\" aria-hidden=\"true\">\n  <g stroke=\"#1c3540\" stroke-width=\"8\" stroke-linejoin=\"round\" stroke-linecap=\"round\">\n    <g data-part=\"cave\">\n      <path fill=\"#87579b\" d=\"M37 343 57 268Q66 210 100 169L133 106Q146 79 179 67L222 43Q254 23 282 40L322 57Q354 69 369 99L390 119Q413 139 419 177L441 239 459 344Z\"/>\n      <path fill=\"#1c3540\" d=\"M118 342Q132 267 167 211Q192 158 236 135Q257 119 279 130Q326 148 347 195Q373 252 393 343Z\"/>\n      <path d=\"m126 171 35-63m45-23 27-21m48 23q26 10 40 29m11 29q26 13 30 37M202 118l13-10\" stroke=\"#573d71\" stroke-width=\"5\"/>\n    </g>\n    <g data-part=\"sun\"><path fill=\"#f6cf36\" stroke=\"none\" d=\"M166 343Q164 253 183 210Q200 169 248 163Q291 151 315 186Q351 237 364 343Z\"/></g>\n    <g data-part=\"mug\">\n      <path fill=\"#f2cc36\" d=\"M108 254H97Q79 254 80 274V296Q80 316 108 315V298Q96 298 96 291V277H109Z\"/>\n      <path fill=\"#f5d13d\" d=\"M109 244H173L180 326Q180 334 169 334H115Q106 334 107 324Z\"/>\n      <path d=\"M124 270v42m19-48v48m18-40 2 37\" stroke=\"#e69b39\" stroke-width=\"6\"/>\n      <path fill=\"#f5eed1\" d=\"M109 247Q95 246 100 231Q105 217 120 221Q128 208 139 220Q153 207 166 219Q179 217 182 230Q187 243 174 252V270Q174 280 164 279Q153 279 153 268V248Z\"/>\n    </g>\n    <g data-part=\"meeple\"><path fill=\"#42c8bd\" d=\"M245 244Q237 236 242 226Q245 215 256 215Q270 215 272 228Q273 237 267 244L291 255Q307 261 303 270Q301 280 279 278L291 319Q295 330 284 332H273L255 304 238 332H221Q211 331 215 320L230 278Q207 282 204 271Q201 260 217 254Z\"/></g>\n    <g data-part=\"pawn\">\n      <path fill=\"#df3534\" d=\"M320 250Q316 283 302 303Q292 317 296 326Q300 334 330 334Q359 334 365 326Q369 317 360 302Q345 277 345 249Z\"/>\n      <circle fill=\"#e33635\" cx=\"332\" cy=\"223\" r=\"22\"/>\n    </g>\n    <g data-part=\"board\"><g transform=\"rotate(13 414 244)\">\n      <rect fill=\"#e53736\" x=\"357\" y=\"181\" width=\"113\" height=\"125\" rx=\"8\"/>\n      <path fill=\"#e23835\" d=\"M371 195H412V240H371Z\"/>\n      <path fill=\"#278249\" d=\"M412 195H456V240H412Z\"/>\n      <path fill=\"#f4ce36\" d=\"M371 240H412V291H371Z\"/>\n      <path fill=\"#43c8bd\" d=\"M412 240H456V291H412Z\"/>\n    </g></g>\n    <g data-part=\"ground\"><path fill=\"#805195\" d=\"M27 340Q66 327 128 335Q202 333 249 336Q329 332 394 337Q469 334 484 346Q490 355 470 359L367 368Q283 377 206 370L66 362Q13 360 27 340Z\"/>\n      <path d=\"m62 350 16 1m75 1 30 2m83 6 16-2m78-7 13 2m-65-9h12\" stroke=\"#573d71\" stroke-width=\"6\"/>\n    </g>\n    <g data-part=\"bubbles\" opacity=\"0\" fill=\"#f5eed1\" stroke-width=\"3\"><circle data-bubble=\"0\" cx=\"117\" cy=\"202\" r=\"5\"/><circle data-bubble=\"1\" cx=\"146\" cy=\"192\" r=\"7\"/><circle data-bubble=\"2\" cx=\"167\" cy=\"202\" r=\"4\"/></g>\n    <g data-part=\"check\" opacity=\"0\" stroke=\"#42c8bd\" stroke-width=\"12\"><path d=\"m221 191 24 23 48-53\"/></g>\n  </g>\n</svg>\n";
  const clamp = n => Math.min(1, Math.max(0, Number(n) || 0));
  const segment = (p, a, b) => clamp((p - a) / (b - a));
  const ease = n => n * n * (3 - 2 * n);

  class CavegamesLoader extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>
        :host{display:inline-block;width:var(--cave-loader-size,96px);line-height:0}
        svg{display:block;width:100%;height:auto;overflow:visible}
      </style>${ARTWORK}`;
      this.parts = Object.fromEntries([...this.shadowRoot.querySelectorAll('[data-part]')].map(n => [n.dataset.part, n]));
      this.motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
      this.progress = 0;
      this.phase = 'pull';
      this._speed = 1;
      this._time = 0;
      this._raf = 0;
      this._last = null;
      this._motionChange = () => {
        cancelAnimationFrame(this._raf);
        this._raf = 0;
        this._last = null;
        this.render();
        this._startLoop();
      };
    }
    connectedCallback() {
      this.setAttribute('role', 'img');
      this.setAttribute('aria-label', 'Cavegames – zum Aktualisieren ziehen');
      this.motionQuery.addEventListener('change', this._motionChange);
      this.render();
      this._startLoop();
    }
    disconnectedCallback() {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
      this._last = null;
      this.motionQuery.removeEventListener('change', this._motionChange);
    }
    set speed(value) {
      const n = Number(value);
      this._speed = Number.isFinite(n) ? Math.min(4, Math.max(0.1, n)) : 1;
    }
    get speed() { return this._speed; }
    // Pull progress is distance-based; never depends on elapsed time or speed.
    setProgress(value) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
      this.phase = 'pull';
      this.progress = clamp(value);
      this._time = 0;
      this._last = null;
      this.setAttribute('aria-label', this.progress >= 1 ? 'Loslassen zum Aktualisieren' : 'Cavegames – zum Aktualisieren ziehen');
      this.render();
    }
    setLoading(value = true) {
      if (!value) { this.setProgress(0); return; }
      if (this.phase === 'loading') return;
      this.phase = 'loading';
      this.progress = 1;
      this._time = 0;
      this._last = null;
      this.setAttribute('aria-label', 'Cavegames wird aktualisiert');
      this.render();
      this._startLoop();
    }
    setComplete() {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
      this.phase = 'complete';
      this.progress = 1;
      this.setAttribute('aria-label', 'Aktualisiert');
      this.render();
    }
    // Useful for native gesture integrations, previews and deterministic capture.
    seekLoading(milliseconds) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
      this.phase = 'loading';
      this.progress = 1;
      this._time = Math.max(0, Number(milliseconds) || 0);
      this.render();
    }
    _startLoop() {
      if (!this.isConnected || this.phase !== 'loading' || this.motionQuery.matches || this._raf) return;
      this._raf = requestAnimationFrame(now => {
        this._raf = 0;
        if (this._last !== null) this._time += Math.min(64, now - this._last) * this.speed;
        this._last = now;
        this.render();
        this._startLoop();
      });
    }
    render() {
      const p = this.progress;
      const reduced = this.motionQuery.matches;
      const loading = this.phase === 'loading';
      const t = this._time / 1600;
      const tau = Math.PI * 2;
      const hop = offset => loading && !reduced ? Math.max(0, Math.sin(t * tau + offset)) * 17 : 0;
      const show = (name, v) => this.parts[name].setAttribute('opacity', v.toFixed(4));
      const transform = (name, v) => this.parts[name].setAttribute('transform', v);
      const reveal = name => ease(segment(p, ...({mug:[.15,.65],meeple:[.25,.8],pawn:[.4,.9],board:[.15,1]}[name])));
      const c = ease(p);
      transform('cave', reduced ? '' : `translate(256 344) scale(${.84 + .16*c}) translate(-256 -344)`);
      show('cave', .2 + .8*c);
      show('sun', .12 + .88*c);
      transform('sun', loading && !reduced ? `translate(256 344) scale(${1 + .025*Math.sin(t*tau)}) translate(-256 -344)` : '');
      show('ground', .25 + .75*c);
      for (const name of ['mug', 'meeple', 'pawn', 'board']) {
        const v = reveal(name);
        show(name, v);
        if (reduced) { transform(name, ''); continue; }
        if (name === 'board') {
          const angle = loading ? 360*t : -90*(1-v);
          transform(name, `translate(0 ${22*(1-v)}) rotate(${angle} 414 244)`);
        } else {
          const offset = {mug:0,meeple:-1.5,pawn:-3}[name];
          const tilt = name === 'mug' && loading ? Math.sin(t*tau)*4 : 0;
          transform(name, `translate(0 ${40*(1-v)-hop(offset)}) rotate(${tilt} 142 333)`);
        }
      }
      show('bubbles', loading && !reduced ? 1 : 0);
      this.parts.bubbles.querySelectorAll('[data-bubble]').forEach((n,i) => {
        const q = (t + i/3) % 1;
        n.setAttribute('transform', `translate(${Math.sin(q*tau)*4} ${-q*34})`);
        n.setAttribute('opacity', String(Math.sin(q*Math.PI)));
      });
      show('check', this.phase === 'complete' ? 1 : 0);
    }
  }
  if (!customElements.get('cavegames-loader')) customElements.define('cavegames-loader', CavegamesLoader);
})();
