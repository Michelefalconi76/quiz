/* Team smartphone */
(function () {
  const { $, esc, LETTERS, syncClock, remainingMs, Sound, brand } = EMS;
  const KEY = 'emsQuizTeam';
  const socket = io({ reconnectionDelayMax: 3000 });
  const app = $('#app');
  let S = null, me = null, key = '', error = '', kickedMsg = '';
  let creds = null;

  // credentials from QR link (?t=ID&k=TOKEN) or local storage
  const params = new URLSearchParams(location.search);
  if (params.get('t')) {
    creds = { teamId: params.get('t'), token: params.get('k') || null };
    history.replaceState(null, '', location.pathname);
  } else {
    try { creds = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { creds = null; }
  }
  const save = c => { creds = c; try { c ? localStorage.setItem(KEY, JSON.stringify(c)) : localStorage.removeItem(KEY); } catch {} };

  function join(teamId, token) {
    socket.emit('team:join', { teamId, token }, res => {
      if (res && res.ok) { save({ teamId: res.teamId, token: res.token }); error = ''; kickedMsg = ''; wakeLock(); }
      else { error = (res && res.error) || 'Impossibile entrare'; if (creds && creds.teamId === teamId) save(null); me = null; key = ''; render(); }
    });
  }

  socket.on('connect', () => { $('#conn').classList.add('hidden'); if (creds) join(creds.teamId, creds.token); });
  socket.on('disconnect', () => $('#conn').classList.remove('hidden'));
  socket.on('state', s => { syncClock(s); S = s; me = s.me || null; render(); });
  socket.on('kicked', msg => { save(null); me = null; kickedMsg = msg; key = ''; render(); });
  socket.on('sfx', ({ name, teamId }) => {
    if (!me) return;
    if (name === 'buzz' && teamId === me.id) vibrate([80, 40, 200]);
    if (name === 'start' || name === 'preview') vibrate(60);
  });

  function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch {} }
  let lock = null;
  async function wakeLock() { try { if ('wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && me) wakeLock(); });

  const myTeam = () => me && S && S.teams.find(t => t.id === me.id);

  function render() {
    if (!S) return;
    document.title = S.title;
    const t = myTeam();
    if (!t) return renderJoin();

    const r = S.round || {};
    const b = r.buzz || {};
    const k = [t.id, S.phase, S.qIndex, S.question && S.question.id, me.answer, JSON.stringify(me.result), b.current, (b.queue || []).indexOf(me.id), (b.lockedOut || []).includes(me.id), r.paused, S.phase === 'lobby' ? t.name + S.logo + S.logoPlate + (t.members || []).join() : ''].join('|');
    if (k !== key) { key = k; app.innerHTML = header() + `<div class="stage">${stage(t)}</div>` + footer(); bind(); }
    // live header update
    const bar = $('.bar');
    if (bar) { bar.style.setProperty('--tc', t.color); $('.nm', bar).textContent = t.name; $('.sc', bar).textContent = t.score; $('.rk', bar).textContent = `${t.rank}° posto`; }
  }

  function renderJoin() {
    const k = 'join|' + S.logo + S.logoPlate + JSON.stringify(S.teams.map(t => t.members)) + S.teams.map(t => t.id + t.connected + t.name).join() + error + kickedMsg;
    if (k === key) return; key = k;
    app.innerHTML = `
      ${S.logo ? `<div style="text-align:center;margin-top:16px">${brand(S, '64px')}</div>` : ''}
      <div class="logo">${esc(S.title.toUpperCase())}</div>
      <div class="sub">Scegli la tua squadra</div>
      ${kickedMsg ? `<div class="err">${esc(kickedMsg)}</div>` : ''}
      ${error ? `<div class="err">${esc(error)}</div>` : ''}
      <div class="teams">${S.teams.map(t => `
        <button class="team-btn" data-id="${esc(t.id)}" style="--tc:${esc(t.color)}" ${t.connected ? 'disabled' : ''}>
          <span style="min-width:0"><span style="display:block">${esc(t.name)}</span>${(t.members || []).length ? `<span style="display:block;font-size:12px;font-weight:700;opacity:.9;white-space:normal;line-height:1.3;margin-top:3px">${esc(t.members.join(', '))}</span>` : ''}</span><span class="st">${t.connected ? 'già collegata' : 'entra ›'}</span></button>`).join('')}</div>
      <div class="foot">Un solo telefono per squadra 📱</div>`;
    app.querySelectorAll('.team-btn').forEach(btn => btn.onclick = () => { Sound.unlock(); error = ''; join(btn.dataset.id, null); });
  }

  const header = () => `<div class="bar"><span class="nm"></span><span class="rk"></span><span class="sc"></span></div>`;
  const footer = () => `<div class="foot"><a href="#" id="leave">Esci dalla squadra</a></div>`;
  const timebar = () => `<div class="timebar" id="tb"><div></div></div><div class="timeinfo"><span>Domanda ${S.qIndex + 1}/${S.total}</span><span id="tsec"></span></div>`;

  function stage(t) {
    const q = S.question, r = S.round || {}, b = r.buzz || {};
    switch (S.phase) {
      case 'lobby':
        return `${S.logo ? `<div style="text-align:center;margin-bottom:18px">${brand(S, '56px')}</div>` : ''}<div class="msg"><div class="big pop">SIETE DENTRO!</div><p>Attendete l'inizio del quiz.<br>Guardate lo schermo principale 👀</p></div>
          ${(t.members || []).length ? `<div class="card" style="padding:12px 14px;margin-top:6px"><div class="muted" style="font-size:12px;font-weight:800;text-transform:uppercase">La vostra squadra</div><div style="font-weight:700;margin-top:6px;line-height:1.5">${t.members.map(esc).join('<br>')}</div></div>` : ''}
          ${S.allowTeamRename ? `<div class="rename"><input id="newName" maxlength="24" placeholder="Cambia nome squadra" value="${esc(t.name)}"><button class="btn gold" id="btnRename">OK</button></div><div class="foot" id="renameMsg"></div>` : ''}`;
      case 'preview':
        return `<div class="msg"><div class="big pop">${q.type === 'buzzer' ? '🔴 DOMANDA BUZZER' : 'NUOVA DOMANDA'}</div><p>${q.points} punti in palio</p></div><div class="qtext">${esc(q.text)}</div><div class="msg"><p>Preparatevi…</p></div>`;
      case 'question':
        if (q.type === 'multipla') {
          if (me.answer != null) return `${timebar()}<div class="msg"><div class="big pop">RISPOSTA ${LETTERS[me.answer]} INVIATA ✓</div><p>${esc(q.options[me.answer])}</p><p>Attendete la soluzione…</p></div>`;
          return `${timebar()}<div class="qtext">${esc(q.text)}</div><div class="answers ${q.options.length === 2 ? 'two' : ''}">${q.options.map((o, i) => `
            <button class="ans opt-${i}" data-i="${i}" ${r.paused ? 'disabled' : ''}><span class="opt-letter">${LETTERS[i]}</span>${esc(o)}</button>`).join('')}</div>`;
        }
        if ((b.lockedOut || []).includes(me.id)) return `${timebar()}<div class="msg"><div class="big">🚫 BLOCCATI</div><p>Avete già risposto a questa domanda.</p></div>`;
        return `${timebar()}<div class="qtext">${esc(q.text)}</div><div class="buzzer-wrap"><button class="buzzer" id="buzz" ${r.paused ? 'disabled' : ''}>${r.paused ? 'PAUSA' : 'BUZZ!'}</button></div>`;
      case 'buzzed': {
        if (b.current === me.id) return `<div class="msg"><div class="big pop" style="font-size:44px">🎤 TOCCA A VOI!</div><p>Rispondete ad alta voce<br>al conduttore</p></div>`;
        const pos = (b.queue || []).indexOf(me.id);
        const who = S.teams.find(x => x.id === b.current);
        if (pos >= 0) return `<div class="msg"><div class="big">IN CODA #${pos + 1}</div><p>Se ${esc(who ? who.name : '')} sbaglia, tocca a voi!</p></div>`;
        if ((b.lockedOut || []).includes(me.id)) return `<div class="msg"><div class="big">🚫 BLOCCATI</div><p>Ha prenotato: <b>${esc(who ? who.name : '')}</b></p></div>`;
        return `<div class="msg"><div class="big">⏸ PRENOTATA DA</div><p style="font-size:24px;color:#fff">${esc(who ? who.name : '')}</p></div>
          <div class="buzzer-wrap"><button class="buzzer" id="buzz" style="width:min(56vw,32dvh);font-size:24px">METTITI IN CODA</button></div>`;
      }
      case 'closed':
        return `<div class="msg"><div class="big pop">⏰ TEMPO SCADUTO!</div><p>${me.answer != null ? `Avete risposto <b>${LETTERS[me.answer]}</b>. ` : ''}Attendete la soluzione…</p></div>`;
      case 'reveal': {
        const res = me.result;
        let html;
        if (res && res.correct) html = `<div class="result ok"><div class="ic">✅</div><div class="t">CORRETTO!</div><div class="p">+${res.points} punti</div></div>`;
        else if (res) html = `<div class="result ko"><div class="ic">❌</div><div class="t">SBAGLIATO</div><div class="p">${res.points < 0 ? res.points + ' punti' : 'Nessun punto'}</div></div>`;
        else html = `<div class="result none"><div class="ic">🤐</div><div class="t">NESSUNA RISPOSTA</div></div>`;
        const ans = q.type === 'multipla' ? `${LETTERS[q.correct]} — ${q.options[q.correct]}` : q.answer;
        if (res && res.correct) vibrate([60, 40, 60, 40, 160]); else if (res) vibrate(300);
        return html + `<div class="correct-ans">Risposta corretta: <b>${esc(ans)}</b></div>`;
      }
      case 'teams':
        return `<div class="msg"><div class="big pop">${esc(t.name)}</div><p>Guardate lo schermo principale 👀</p></div>${(t.members || []).length ? `<div class="card" style="padding:12px 14px"><div style="font-weight:700;line-height:1.6;text-align:center">${t.members.map(esc).join('<br>')}</div></div>` : ''}`;
      case 'leaderboard':
        return `<div class="msg"><p>Siete al</p><div class="rank-big pop">${t.rank}°</div><p>posto con <b style="color:#fff">${t.score}</b> punti</p></div>`;
      case 'podium':
        return `<div class="msg"><div class="big">${t.rank === 1 ? '🏆 CAMPIONI!' : t.rank <= 3 ? '🎉 SUL PODIO!' : 'GRAZIE PER AVER GIOCATO!'}</div><div class="rank-big pop">${t.rank}°</div><p>${t.score} punti</p></div>`;
    }
    return '';
  }

  function bind() {
    app.querySelectorAll('.ans').forEach(btn => btn.onclick = () => { vibrate(40); socket.emit('team:answer', +btn.dataset.i); app.querySelectorAll('.ans').forEach(x => { x.disabled = true; x.style.opacity = x === btn ? 1 : .3; }); });
    const bz = $('#buzz');
    if (bz) bz.onclick = () => { vibrate(120); socket.emit('team:buzz'); bz.disabled = true; };
    const rn = $('#btnRename');
    if (rn) rn.onclick = () => socket.emit('team:rename', $('#newName').value, res => { $('#renameMsg').textContent = res && res.ok ? 'Nome aggiornato ✓' : (res && res.error) || 'Errore'; });
    const lv = $('#leave');
    if (lv) lv.onclick = e => { e.preventDefault(); if (confirm('Uscire dalla squadra? Il telefono non controllerà più la squadra.')) { socket.emit('team:leave'); save(null); me = null; key = ''; S && renderJoin(); } };
  }

  // countdown bar
  (function loop() {
    const tb = document.getElementById('tb');
    if (tb && S && S.round) {
      const ms = remainingMs(S.round);
      tb.firstElementChild.style.width = (S.round.duration ? (ms / S.round.duration) * 100 : 0) + '%';
      tb.classList.toggle('warn', ms <= 5000);
      const ts = document.getElementById('tsec'); if (ts) ts.textContent = S.round.paused ? '⏸ pausa' : Math.ceil(ms / 1000) + 's';
    }
    requestAnimationFrame(loop);
  })();
})();
