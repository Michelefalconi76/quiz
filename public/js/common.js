/* Shared helpers: socket, server clock, sounds, confetti */
(function () {
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LETTERS = ['A', 'B', 'C', 'D'];

  // --- server clock sync (offset = server - client)
  let offset = 0;
  function syncClock(state) { if (state && state.serverNow) offset = state.serverNow - Date.now(); }
  const now = () => Date.now() + offset;

  function remainingMs(round) {
    if (!round) return 0;
    if (round.paused) return round.remaining;
    return Math.max(0, round.endsAt - now());
  }

  // --- sounds (WebAudio synth, no files needed)
  let ctx = null;
  let muted = false;
  function audio() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function tone(freq, start, dur, type = 'sine', vol = 0.25, slideTo) {
    const a = audio(); if (!a || muted) return;
    const t0 = a.currentTime + start;
    const o = a.createOscillator(); const g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  const Sound = {
    unlock() { audio(); },
    setMuted(m) { muted = m; },
    isMuted() { return muted; },
    play(name) {
      switch (name) {
        case 'buzz': tone(140, 0, .7, 'sawtooth', .35); tone(147, 0, .7, 'square', .15); break;
        case 'tick': tone(1200, 0, .05, 'square', .08); break;
        case 'tickHi': tone(1600, 0, .08, 'square', .14); break;
        case 'answer': tone(880, 0, .08, 'triangle', .15); tone(1320, .06, .1, 'triangle', .12); break;
        case 'start': [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .09, .22, 'triangle', .22)); break;
        case 'preview': tone(392, 0, .25, 'triangle', .2); tone(523, .18, .35, 'triangle', .2); break;
        case 'correct': [523, 659, 784].forEach((f, i) => tone(f, i * .1, .35, 'triangle', .25)); tone(1047, .32, .6, 'triangle', .25); break;
        case 'wrong': tone(330, 0, .3, 'sawtooth', .2, 220); tone(220, .28, .55, 'sawtooth', .2, 140); break;
        case 'timeup': tone(440, 0, .9, 'sawtooth', .22); tone(554, 0, .9, 'sawtooth', .14); tone(659, 0, .9, 'sawtooth', .1); break;
        case 'allin': tone(988, 0, .12, 'triangle', .2); tone(1319, .1, .25, 'triangle', .2); break;
        case 'leaderboard': [392, 494, 587, 784].forEach((f, i) => tone(f, i * .12, .3, 'square', .1)); break;
        case 'fanfare': {
          const seq = [[523, 0, .18], [523, .2, .1], [523, .32, .1], [659, .45, .5], [587, .95, .18], [659, 1.15, .18], [784, 1.35, .9]];
          seq.forEach(([f, s, d]) => { tone(f, s, d, 'square', .12); tone(f / 2, s, d, 'triangle', .14); });
          break;
        }
      }
    },
  };

  // --- confetti
  function confetti(duration = 5000, colors) {
    let cv = document.getElementById('confetti');
    if (!cv) { cv = document.createElement('canvas'); cv.id = 'confetti'; document.body.appendChild(cv); }
    const c = cv.getContext('2d');
    const W = cv.width = innerWidth * devicePixelRatio, H = cv.height = innerHeight * devicePixelRatio;
    cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
    const cols = colors || ['#ffd23f', '#ff3ea5', '#2de2e6', '#22c55e', '#2d8cff', '#ff9f1c', '#fff'];
    const parts = Array.from({ length: 260 }, () => ({
      x: Math.random() * W, y: -Math.random() * H * .6, w: 6 + Math.random() * 10, h: 8 + Math.random() * 14,
      vx: (Math.random() - .5) * 4, vy: 3 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - .5) * .3,
      col: cols[(Math.random() * cols.length) | 0],
    }));
    const end = performance.now() + duration;
    (function frame(t) {
      c.clearRect(0, 0, W, H);
      for (const p of parts) {
        p.x += p.vx * devicePixelRatio; p.y += p.vy * devicePixelRatio; p.r += p.vr; p.vy += .03;
        if (p.y > H && t < end) { p.y = -20; p.x = Math.random() * W; p.vy = 3 + Math.random() * 5; }
        c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.col; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.cos(p.r * 2)); c.restore();
      }
      if (t < end + 4000) requestAnimationFrame(frame); else c.clearRect(0, 0, W, H);
    })(performance.now());
  }

  function ordinal(n) { return n + '°'; }

  function brand(S, height, extraStyle = '') {
    if (!S || !S.logo) return '';
    return `<span class="brand ${S.logoPlate !== false ? 'plate' : ''}" style="height:${height};${extraStyle}"><img src="${esc(S.logo)}" alt="Logo"></span>`;
  }

  window.EMS = { brand, $, esc, LETTERS, syncClock, now, remainingMs, Sound, confetti, ordinal };
})();
