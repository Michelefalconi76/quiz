/* Big screen (projector) */
(function () {
  const { $, esc, LETTERS, syncClock, remainingMs, Sound, confetti, brand } = EMS;
  const socket = io();
  let S = null;
  let key = '';
  let baseUrl = location.origin;
  let lastSec = null;

  fetch('/api/info').then(r => r.json()).then(i => { baseUrl = i.baseUrl; const g = $('#gateBrand'); if (g) g.innerHTML = brand({ logo: i.logo, logoPlate: true }, '14vh'); if (S && S.phase === 'lobby') { key = ''; render(); } });

  $('#audioGate').onclick = () => { Sound.unlock(); $('#audioGate').remove(); };
  $('#btnMute').onclick = () => { Sound.setMuted(!Sound.isMuted()); $('#btnMute').textContent = Sound.isMuted() ? '🔇' : '🔊'; };
  $('#btnFs').onclick = () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); };

  socket.on('state', s => { syncClock(s); S = s; render(); });
  socket.on('sfx', ({ name }) => {
    if (['buzz', 'correct', 'wrong', 'timeup', 'start', 'preview', 'answer', 'allin', 'leaderboard', 'fanfare'].includes(name)) Sound.play(name);
  });

  const teamMap = () => Object.fromEntries((S.teams || []).map(t => [t.id, t]));
  const chip = t => `<span class="chip" style="--tc:${esc(t.color)}">${esc(t.name)}</span>`;

  function render() {
    if (!S) return;
    document.title = S.title + ' — Schermo';
    $('#hdrTitle').textContent = S.title.toUpperCase();
    const hb = $('#hdrBrand'), hbk = S.logo + S.logoPlate;
    if (hb.dataset.k !== hbk) { hb.dataset.k = hbk; hb.innerHTML = brand(S, '6vh'); }
    const inQ = ['preview', 'question', 'buzzed', 'closed', 'reveal'].includes(S.phase);
    $('#counter').textContent = inQ && S.qIndex >= 0 ? `DOMANDA ${S.qIndex + 1} / ${S.total}` : '';
    $('header').style.visibility = S.phase === 'lobby' ? 'hidden' : 'visible';

    const k = [S.phase === 'teams' ? JSON.stringify(S.teams.map(t => [t.name, t.color, t.members])) : '', S.logo, S.logoPlate, S.phase, S.qIndex, S.question && S.question.id, S.round && S.round.buzz && S.round.buzz.current].join('|');
    if (k !== key) {
      key = k;
      const main = $('#main');
      $('#overlay').innerHTML = '';
      switch (S.phase) {
        case 'lobby': main.innerHTML = viewLobby(); break;
        case 'preview': main.innerHTML = viewQuestion(false); break;
        case 'question': case 'closed': main.innerHTML = viewQuestion(true); break;
        case 'buzzed': main.innerHTML = viewQuestion(true); $('#overlay').innerHTML = viewBuzzed(); break;
        case 'reveal': main.innerHTML = viewQuestion(true); break;
        case 'leaderboard': main.innerHTML = viewLeaderboard(); animateBars(); break;
        case 'podium': main.innerHTML = viewPodium(); setTimeout(() => confetti(9000), 2600); break;
        case 'teams': main.innerHTML = viewTeamList(); break;
      }
    }
    update();
  }

  // ---------- views
  function viewLobby() {
    const url = baseUrl + '/';
    const words = S.title.toUpperCase().split(' ');
    const logo = words.length >= 3 ? `${esc(words[0])}<br>${esc(words.slice(1).join(' '))}` : esc(S.title.toUpperCase());
    return `
      <div class="lobby">
        <div style="text-align:center">${S.logo ? `<div style="margin-bottom:3vh">${brand(S, '13vh')}</div>` : ''}<div class="logo pop">${logo}<small>IL GRANDE QUIZ A SQUADRE</small></div>
          <div class="tag">📱 Inquadra il QR code con <b>un solo telefono per squadra</b> e scegli la tua squadra</div></div>
        <div class="qr-box"><img alt="QR" src="/api/qr?size=600&text=${encodeURIComponent(url)}"><div class="url">${esc(url.replace(/^https?:\/\//, ''))}</div></div>
      </div>
      <div class="team-grid" id="lobbyTeams"></div>`;
  }

  function viewQuestion(withOptions) {
    const q = S.question; if (!q) return '';
    const isBuzz = q.type === 'buzzer';
    const pills = `${q.category ? `<span class="pill">${esc(q.category)}</span>` : ''}${isBuzz ? '<span class="pill buzz">🔴 BUZZER</span>' : ''}<span class="pill pts">${q.points} PUNTI</span>`;
    const img = q.image ? `<img class="q-img" src="${esc(q.image)}" alt="">` : '';
    let body = '';
    if (S.phase === 'preview') {
      body = `<div class="banner">${isBuzz ? 'PREPARATE IL BUZZER!' : 'PRONTI?'}</div>`;
    } else if (!isBuzz && withOptions) {
      body = `<div class="opts">${q.options.map((o, i) => `
        <div class="opt opt-${i}" data-i="${i}" style="animation-delay:${i * 0.12}s"><span class="opt-letter">${LETTERS[i]}</span><span>${esc(o)}</span><div class="who"></div></div>`).join('')}</div>`;
    } else if (isBuzz) {
      body = `<div id="buzzArea"></div>`;
    }
    const banner = `<div id="phaseBanner"></div>`;
    return `
      <div class="q-top">${pills}</div>
      <div class="q-row">
        <div><div class="q-text ${S.phase === 'preview' || isBuzz ? 'big' : ''} pop">${esc(q.text)}</div>${img}</div>
        ${S.phase !== 'preview' ? `<div class="ring" id="ring"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52" stroke-dasharray="326.7" stroke-dashoffset="0"/></svg><div class="num">0</div></div>` : ''}
      </div>
      ${body}${banner}`;
  }

  function viewBuzzed() {
    const tm = teamMap();
    const t = tm[S.round.buzz.current]; if (!t) return '';
    const queue = (S.round.buzz.queue || []).map(id => tm[id]).filter(Boolean);
    return `<div class="buzzed" style="--tc:${esc(t.color)}"><div>
      <div class="who">${esc(t.name)}</div>
      <div class="lbl">ha prenotato la risposta!</div>
      <div class="q">${esc(S.question.text)}</div>
      ${queue.length ? `<div class="queue"><span class="muted">In coda:</span> ${queue.map(chip).join('')}</div>` : ''}
    </div></div>`;
  }

  function viewTeamList() {
    const list = [...S.teams].sort((a, b) => S.teams.indexOf(a) - S.teams.indexOf(b));
    const order = list.slice().sort((a, b) => a.name.localeCompare(b.name, 'it'));
    const n = order.length;
    const cols = n <= 2 ? n : n <= 4 ? 2 : n <= 6 ? 3 : 4;
    const maxM = Math.max(1, ...order.map(t => (t.members || []).length));
    const rows = Math.ceil(n / cols);
    // font size so that the longest list fits in the available height
    const avail = 66 / rows - 6; // vh per card for names
    const innerCols = maxM * 2.9 > avail * 1.0 && cols <= 3 ? 2 : 1;
    const fs = Math.max(1.4, Math.min(2.6, avail / Math.ceil(maxM / innerCols) / 1.35));
    return `<div class="lb-title pop" style="margin-bottom:2.4vh">LE SQUADRE</div>
      <div class="tl-grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr));--fs:${fs.toFixed(2)}vh;--cols:${innerCols}">
      ${order.map((t, i) => `<div class="tl-card" style="--tc:${esc(t.color)};animation-delay:${i * 0.15}s">
        <h3>${esc(t.name)} <small>${(t.members || []).length} giocatori</small></h3>
        <ul>${(t.members || []).map(m => `<li>${esc(m)}</li>`).join('') || '<li style="opacity:.6">nessun membro assegnato</li>'}</ul></div>`).join('')}
      </div>`;
  }

  function viewLeaderboard() {
    const max = Math.max(1, ...S.teams.map(t => t.score));
    return `<div class="lb-title pop">CLASSIFICA</div><div class="lb">${S.teams.map((t, i) => `
      <div class="lb-row" style="animation-delay:${i * 0.1}s;--tc:${esc(t.color)}">
        <div class="lb-rank">${t.rank}°</div>
        <div class="lb-bar"><div class="lb-fill" data-w="${Math.max(4, (Math.max(0, t.score) / max) * 100)}"></div>
          <div class="lb-name">${esc(t.name)}</div><div class="lb-score">${t.score}</div></div>
      </div>`).join('')}</div>`;
  }
  function animateBars() {
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll('.lb-fill').forEach(el => { el.style.width = el.dataset.w + '%'; })));
  }

  function viewPodium() {
    const [a, b, c, ...rest] = S.teams;
    const pod = (t, cls, delay) => t ? `<div class="pod ${cls}" style="--tc:${esc(t.color)}">
        ${cls === 'p1' ? `<div class="crown" style="animation-delay:${delay + .9}s">👑</div>` : ''}
        <div class="name" style="animation-delay:${delay + .8}s">${esc(t.name)}</div>
        <div class="pts" style="animation-delay:${delay + 1}s">${t.score} punti</div>
        <div class="block" style="animation-delay:${delay}s">${t.rank}</div></div>` : '<div class="pod"></div>';
    return `${S.logo ? `<div style="text-align:center;margin-bottom:1vh">${brand(S, '8vh')}</div>` : ''}<div class="pod-title pop">🏆 PODIO FINALE 🏆</div>
      <div class="podium">${pod(b, 'p2', .6)}${pod(a, 'p1', 1.4)}${pod(c, 'p3', 0)}</div>
      ${rest.length ? `<div class="others">${rest.map(t => `<span class="chip" style="--tc:${esc(t.color)}">${t.rank}° ${esc(t.name)} — ${t.score}</span>`).join('')}</div>` : ''}`;
  }

  // ---------- incremental updates
  function update() {
    const tm = teamMap();
    // lobby team cards
    const lt = $('#lobbyTeams');
    if (lt) lt.innerHTML = S.teams.map(t => `<div class="team-card ${t.connected ? 'on' : ''}" style="--tc:${esc(t.color)}"><span class="sw"></span>${esc(t.name)}<span class="st">${t.connected ? '✓ pronta' : 'in attesa'}</span></div>`).join('');

    // footer strip
    const strip = $('#strip');
    const showStrip = ['preview', 'question', 'buzzed', 'closed', 'reveal'].includes(S.phase);
    if (showStrip) {
      const r = S.round || {};
      const answered = new Set(r.answered || []);
      const locked = new Set((r.buzz && r.buzz.lockedOut) || []);
      strip.innerHTML = S.teams.slice().sort((x, y) => x.name.localeCompare(y.name)).map(t => {
        const cls = [!t.connected ? 'off' : '', S.question && S.question.type === 'multipla' && answered.has(t.id) && S.phase !== 'reveal' ? 'done' : '', locked.has(t.id) ? 'locked' : ''].join(' ');
        return `<div class="strip-team ${cls}" style="--tc:${esc(t.color)}"><span class="sw"></span>${esc(t.name)} <span class="sc">${t.score}</span></div>`;
      }).join('');
    } else strip.innerHTML = '';

    if (!S.question) return;
    const q = S.question, r = S.round || {};
    const banner = $('#phaseBanner');

    // multiple-choice reveal
    if (q.type === 'multipla' && S.phase === 'reveal') {
      document.querySelectorAll('.opt').forEach(el => {
        const i = +el.dataset.i;
        el.classList.toggle('right', i === q.correct);
        el.classList.toggle('dim', i !== q.correct);
        const who = Object.entries(r.choices || {}).filter(([, c]) => c === i).map(([id]) => tm[id]).filter(Boolean);
        el.querySelector('.who').innerHTML = who.map(chip).join('');
      });
      const winners = Object.entries(r.results || {}).filter(([, x]) => x.correct).sort((a, b) => b[1].points - a[1].points);
      if (banner) banner.innerHTML = winners.length
        ? `<div class="result-line">${winners.map(([id, x]) => tm[id] ? `<span class="chip" style="--tc:${esc(tm[id].color)}">${esc(tm[id].name)} +${x.points}</span>` : '').join('')}</div>`
        : `<div class="banner red">NESSUNA SQUADRA HA INDOVINATO!</div>`;
    } else if (q.type === 'multipla' && banner) {
      banner.innerHTML = S.phase === 'closed' ? `<div class="banner red">⏰ RISPOSTE CHIUSE!</div>` : '';
    }

    // buzzer area
    const ba = $('#buzzArea');
    if (ba) {
      const wrong = Object.entries(r.results || {}).filter(([, x]) => !x.correct).map(([id]) => tm[id]).filter(Boolean);
      const wrongHtml = wrong.length ? `<div class="result-line">${wrong.map(t => `<span class="chip ko">✗ ${esc(t.name)}</span>`).join('')}</div>` : '';
      if (S.phase === 'reveal') {
        const win = Object.entries(r.results || {}).find(([, x]) => x.correct);
        ba.innerHTML = `<div class="answer-box"><small>Risposta corretta</small>${esc(q.answer || '—')}</div>
          ${win && tm[win[0]] ? `<div class="result-line"><span class="chip" style="--tc:${esc(tm[win[0]].color)}">🏅 ${esc(tm[win[0]].name)} +${win[1].points}</span></div>` : ''}${wrongHtml}`;
      } else if (S.phase === 'question') {
        ba.innerHTML = `<div class="buzz-open"><span class="big">${r.paused ? 'IN PAUSA' : 'BUZZER APERTO!'}</span></div>${wrongHtml}`;
      } else if (S.phase === 'closed') {
        ba.innerHTML = `<div class="banner red">⏰ TEMPO SCADUTO!</div>${wrongHtml}`;
      } else ba.innerHTML = wrongHtml;
    }
  }

  // ---------- countdown loop
  function loop() {
    const ring = $('#ring');
    if (ring && S && S.round) {
      const r = S.round;
      const ms = S.phase === 'reveal' ? r.remaining : remainingMs(r);
      const sec = Math.ceil(ms / 1000);
      const frac = r.duration ? ms / r.duration : 0;
      ring.querySelector('.fg').setAttribute('stroke-dashoffset', String(326.7 * (1 - frac)));
      ring.querySelector('.num').textContent = sec;
      ring.classList.toggle('warn', sec <= 5 && S.phase === 'question');
      ring.classList.toggle('paused', !!r.paused);
      if (S.phase === 'question' && !r.paused && sec !== lastSec && sec > 0 && sec <= 10) Sound.play(sec <= 5 ? 'tickHi' : 'tick');
      lastSec = sec;
    }
    requestAnimationFrame(loop);
  }
  loop();
})();
