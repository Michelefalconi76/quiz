/* Admin / direction panel */
(function () {
  const { $, esc, LETTERS, syncClock, remainingMs, brand } = EMS;
  const socket = io();
  let S = null;
  let baseUrl = location.origin;
  let editing = -1; // index of question being edited, -1 = new
  const PW = 'emsQuizAdmin';

  fetch('/api/info').then(r => r.json()).then(i => { baseUrl = i.baseUrl; renderTeams(); });

  // ---------- auth
  function login(pw, silent) {
    socket.emit('admin:auth', pw, res => {
      if (res.ok) { sessionStorage.setItem(PW, pw); $('#login').classList.add('hidden'); $('#panel').classList.remove('hidden'); }
      else { sessionStorage.removeItem(PW); if (!silent) $('#loginErr').textContent = res.error; }
    });
  }
  $('#btnLogin').onclick = () => login($('#pw').value);
  $('#pw').onkeydown = e => { if (e.key === 'Enter') login($('#pw').value); };
  socket.on('connect', () => { $('#connInfo').textContent = ''; const pw = sessionStorage.getItem(PW); if (pw) login(pw, true); });
  socket.on('disconnect', () => { $('#connInfo').textContent = '⚠ server non raggiungibile'; });

  const emit = (ev, ...args) => new Promise(res => socket.emit(ev, ...args, r => { if (r && !r.ok && r.error) toast(r.error); res(r); }));
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2500); }

  // ---------- tabs
  document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('section').forEach(s => s.classList.toggle('hidden', s.id !== 'tab-' + b.dataset.tab));
    if (b.dataset.tab === 'impostazioni') fillSettings();
  });

  socket.on('state', s => {
    if (!s.isAdmin) return;
    syncClock(s); S = s;
    renderRegia(); renderQEditList(); renderTeams(); initDraw();
    const nb = $('#navBrand'), nbk = S.logo + S.logoPlate;
    if (nb.dataset.k !== nbk) { nb.dataset.k = nbk; nb.innerHTML = brand(S, '34px', 'margin-right:4px;border-radius:8px;box-shadow:none'); }
  });

  // ---------- REGIA
  const PHASES = { teams: 'Elenco squadre', lobby: 'Lobby', preview: 'Anteprima', question: 'Risposte aperte', buzzed: 'Buzzer prenotato', closed: 'Risposte chiuse', reveal: 'Soluzione', leaderboard: 'Classifica', podium: 'Podio' };
  const teamMap = () => Object.fromEntries(S.adminTeams.map(t => [t.id, t]));

  function nextIndex() {
    if (!S.questions.length) return -1;
    for (let i = S.qIndex + 1; i < S.questions.length; i++) if (!S.played.includes(S.questions[i].id)) return i;
    return S.qIndex + 1 < S.questions.length ? S.qIndex + 1 : -1;
  }

  function renderRegia() {
    $('#phaseLbl').textContent = PHASES[S.phase] || S.phase;
    const q = S.fullQuestion;
    const inQ = ['preview', 'question', 'buzzed', 'closed', 'reveal'].includes(S.phase);
    const tm = teamMap();

    // current question
    let cur = '';
    if (inQ && q) {
      cur = `<div class="cur-meta"><span>Domanda ${S.qIndex + 1}/${S.total}</span><span>${q.type === 'buzzer' ? '🔴 Buzzer' : '🔘 Scelta multipla'}</span><span>${q.points} punti</span><span>${q.time}s</span>${q.category ? `<span>${esc(q.category)}</span>` : ''}</div>
        <div class="cur-q">${esc(q.text)}</div>`;
      if (q.type === 'multipla') cur += `<div class="cur-opts">${q.options.map((o, i) => `<div class="opt-${i} ${i === q.correct ? 'ok' : ''}"><span class="opt-letter">${LETTERS[i]}</span>${esc(o)}</div>`).join('')}</div>`;
      else cur += `<div class="cur-ans">✔ Risposta: ${esc(q.answer || '—')}</div>`;
      if (S.phase === 'buzzed' && S.round) {
        const bt = tm[S.round.buzz.current];
        if (bt) cur += `<div class="buzz-team" style="--tc:${esc(bt.color)}">🔔 ${esc(bt.name)} ha prenotato!</div>`;
        const qq = (S.round.buzz.queue || []).map(id => tm[id]).filter(Boolean);
        if (qq.length) cur += `<div class="muted" style="margin-top:6px">In coda: ${qq.map(t => esc(t.name)).join(', ')}</div>`;
      }
    } else if (S.phase === 'lobby') {
      const online = S.adminTeams.filter(t => t.connected).length;
      cur = `<div class="cur-q">Lobby — ${online}/${S.adminTeams.length} squadre collegate</div><div class="muted">Proietta lo schermo principale: le squadre inquadrano il QR. Quando sono pronte, lancia la prima domanda.</div>`;
    } else {
      cur = `<div class="cur-q">${S.phase === 'podium' ? '🏆 Podio finale in onda' : S.phase === 'teams' ? '👥 Elenco squadre in onda' : '📊 Classifica in onda'}</div>`;
    }
    $('#curBox').innerHTML = cur;

    // controls
    const ni = nextIndex();
    const b = (id, label, cls = '', dis = false) => `<button class="btn ${cls}" data-act="${id}" ${dis ? 'disabled' : ''}>${label}</button>`;
    let c = '';
    const paused = S.round && S.round.paused;
    switch (S.phase) {
      case 'preview': c += b('start', '▶ Avvia countdown', 'gold'); break;
      case 'question':
        c += paused ? b('resume', '▶ Riprendi', 'gold') : b('pause', '⏸ Pausa');
        c += b('add10', '+10 s', 'ghost') + b('close', '⛔ Chiudi risposte', 'ghost') + b('reveal', '👁 Rivela soluzione', 'gold');
        break;
      case 'buzzed':
        c += `<div class="bigjudge" style="width:100%">${b('right', '✓ CORRETTA (C)', 'ok')}${b('wrong', '✗ SBAGLIATA (X)', 'ko')}</div>`;
        c += b('reveal', '👁 Rivela soluzione', 'ghost');
        break;
      case 'closed':
        if (q && q.type === 'buzzer') c += b('reopen', '🔁 Riapri buzzer', 'ghost');
        c += b('add10', '+10 s e riapri', 'ghost') + b('reveal', '👁 Rivela soluzione', 'gold');
        break;
    }
    if (['lobby', 'reveal', 'leaderboard', 'podium', 'closed', 'preview'].includes(S.phase) || !inQ) {
      if (ni >= 0) c += b('next', `⏭ Domanda ${ni + 1} (anteprima)`, S.phase === 'reveal' || S.phase === 'leaderboard' || S.phase === 'lobby' ? 'gold' : 'ghost') + b('nextNow', `⚡ Domanda ${ni + 1} subito`, 'ghost');
    }
    c += `<span style="flex:1"></span>` + b('teams', '👥 Squadre', 'ghost') + b('leaderboard', '📊 Classifica', 'ghost') + b('podium', '🏆 Podio finale', 'ghost') + b('lobby', '🏠 Lobby', 'ghost');
    $('#controls').innerHTML = c;

    // scores
    const live = S.liveAnswers || {};
    const res = (S.round && S.round.results) || {};
    const sorted = [...S.adminTeams].sort((a, b2) => b2.score - a.score);
    $('#scoreBody').innerHTML = sorted.map(t => {
      let ans = '—';
      if (inQ && q) {
        if (q.type === 'multipla' && live[t.id]) {
          const ch = live[t.id].choice;
          ans = `<span class="ansTag ${ch === q.correct ? 'ok' : 'ko'}">${LETTERS[ch]}</span>`;
        } else if (q.type === 'buzzer' && res[t.id]) ans = `<span class="ansTag ${res[t.id].correct ? 'ok' : 'ko'}">${res[t.id].correct ? '✓' : '✗'}</span>`;
        if (res[t.id] && q.type === 'multipla') ans += ` <span class="muted">+${res[t.id].points}</span>`;
      }
      return `<tr><td><span class="sw" style="--tc:${esc(t.color)}"></span><b>${esc(t.name)}</b></td>
        <td><span class="dot ${t.connected ? 'on' : ''}"></span> ${t.connected ? 'online' : 'offline'}</td>
        <td>${ans}</td><td class="score">${t.score}</td>
        <td><div class="adj">${[-50, -10, 10, 50].map(d => `<button class="btn ghost" data-adj="${t.id}" data-d="${d}">${d > 0 ? '+' : ''}${d}</button>`).join('')}<button class="btn ghost" data-set="${t.id}" title="Imposta punteggio">✎</button></div></td></tr>`;
    }).join('');

    // question list
    $('#qlist').innerHTML = S.questions.map((qq, i) => `
      <div class="qitem ${i === S.qIndex ? 'cur' : ''} ${S.played.includes(qq.id) ? 'played' : ''}">
        <div class="n">${i + 1}</div>
        <div style="min-width:0"><div class="t">${esc(qq.text)}</div><div class="m"><span class="tag ${qq.type === 'buzzer' ? 'bz' : ''}">${qq.type}</span>${qq.points} pt · ${qq.time}s ${qq.category ? '· ' + esc(qq.category) : ''} ${S.played.includes(qq.id) ? '· giocata' : ''}</div></div>
        <div class="adj"><button class="btn sm ghost" data-load="${i}">Anteprima</button><button class="btn sm gold" data-loadnow="${i}">Lancia</button></div>
      </div>`).join('') || '<div class="muted">Nessuna domanda. Aggiungile nella scheda Domande.</div>';
  }

  function act(a) {
    const ni = nextIndex();
    switch (a) {
      case 'start': return emit('admin:start');
      case 'pause': return emit('admin:pause');
      case 'resume': return emit('admin:resume');
      case 'add10': return emit('admin:addTime', 10);
      case 'close': return emit('admin:close');
      case 'reveal': return emit('admin:reveal');
      case 'right': return emit('admin:judge', true);
      case 'wrong': return emit('admin:judge', false);
      case 'reopen': return emit('admin:reopenBuzz');
      case 'next': return ni >= 0 && emit('admin:load', ni, false);
      case 'nextNow': return ni >= 0 && emit('admin:load', ni, true);
      case 'teams': case 'leaderboard': case 'podium': case 'lobby': return emit('admin:phase', a);
    }
  }

  $('#tab-regia').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.act) act(t.dataset.act);
    if (t.dataset.adj) emit('admin:score', t.dataset.adj, +t.dataset.d);
    if (t.dataset.set) { const v = prompt('Nuovo punteggio:'); if (v !== null && v.trim() !== '') emit('admin:setScore', t.dataset.set, +v); }
    if (t.dataset.load) emit('admin:load', +t.dataset.load, false);
    if (t.dataset.loadnow) emit('admin:load', +t.dataset.loadnow, true);
  });

  document.addEventListener('keydown', e => {
    if (!S || $('#tab-regia').classList.contains('hidden')) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); if (S.phase === 'preview') act('start'); else if (S.phase === 'question') act(S.round && S.round.paused ? 'resume' : 'pause'); }
    else if (k === 'n') act('next');
    else if (k === 'r') act('reveal');
    else if (k === 'c' && S.phase === 'buzzed') act('right');
    else if (k === 'x' && S.phase === 'buzzed') act('wrong');
    else if (k === 'l') act('leaderboard');
  });

  (function loop() {
    const el = $('#timer');
    if (S && S.round && ['question', 'buzzed', 'closed', 'preview'].includes(S.phase)) {
      el.textContent = Math.ceil(remainingMs(S.round) / 1000) + 's';
      el.classList.toggle('paused', !!S.round.paused);
    } else el.textContent = '';
    requestAnimationFrame(loop);
  })();

  // ---------- QUESTIONS EDITOR
  function renderQEditList() {
    $('#qeditList').innerHTML = S.questions.map((q, i) => `
      <div class="qitem ${editing === i ? 'cur' : ''}">
        <div class="n">${i + 1}</div>
        <div style="min-width:0"><div class="t">${esc(q.text)}</div><div class="m"><span class="tag ${q.type === 'buzzer' ? 'bz' : ''}">${q.type}</span>${q.points} pt · ${q.time}s ${q.category ? '· ' + esc(q.category) : ''}</div></div>
        <div class="adj">
          <button class="btn sm ghost" data-up="${i}" title="Su">▲</button><button class="btn sm ghost" data-down="${i}" title="Giù">▼</button>
          <button class="btn sm ghost" data-dup="${i}" title="Duplica">⧉</button>
          <button class="btn sm" data-edit="${i}">Modifica</button><button class="btn sm ko" data-del="${i}">✕</button>
        </div>
      </div>`).join('') || '<div class="muted">Nessuna domanda.</div>';
  }
  const pushQuestions = list => emit('admin:questions:set', list);

  $('#qeditList').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    const list = S.questions.map(q => ({ ...q }));
    const d = t.dataset;
    if (d.edit != null) return openForm(+d.edit);
    if (d.del != null) { if (confirm('Eliminare questa domanda?')) { list.splice(+d.del, 1); if (editing === +d.del) openForm(-1); pushQuestions(list); } return; }
    if (d.dup != null) { const c = { ...list[+d.dup], id: undefined }; list.splice(+d.dup + 1, 0, c); return pushQuestions(list); }
    if (d.up != null && +d.up > 0) { const i = +d.up; [list[i - 1], list[i]] = [list[i], list[i - 1]]; return pushQuestions(list); }
    if (d.down != null && +d.down < list.length - 1) { const i = +d.down; [list[i + 1], list[i]] = [list[i], list[i + 1]]; return pushQuestions(list); }
  });

  function renderOptInputs(opts = ['', '', '', ''], correct = 0) {
    $('#fOpts').innerHTML = [0, 1, 2, 3].map(i => `
      <div class="optrow opt-${i}"><span class="opt-letter">${LETTERS[i]}</span><input class="fOpt" maxlength="120" value="${esc(opts[i] || '')}" placeholder="Risposta ${LETTERS[i]}${i > 1 ? ' (facoltativa)' : ''}"><input type="radio" name="fCorrect" value="${i}" ${i === correct ? 'checked' : ''} title="Corretta"></div>`).join('');
  }
  function syncType() { const bz = $('#fType').value === 'buzzer'; $('#fOptsBox').classList.toggle('hidden', bz); $('#fAnsBox').classList.toggle('hidden', !bz); }
  $('#fType').onchange = syncType;

  function openForm(i) {
    editing = i;
    const q = i >= 0 ? S.questions[i] : { type: 'multipla', points: 100, time: 20, options: ['', '', '', ''], correct: 0 };
    $('#qformTitle').textContent = i >= 0 ? `Modifica domanda ${i + 1}` : 'Nuova domanda';
    $('#fType').value = q.type; $('#fPoints').value = q.points; $('#fTime').value = q.time;
    $('#fCat').value = q.category || ''; $('#fText').value = q.text || ''; $('#fImage').value = q.image || ''; $('#fAnswer').value = q.answer || '';
    renderOptInputs(q.options || [], q.correct || 0); syncType(); $('#qErr').textContent = '';
    renderQEditList();
    $('#fText').focus();
  }
  $('#btnNewQ').onclick = () => openForm(-1);
  $('#btnCancelQ').onclick = () => openForm(-1);
  $('#btnSaveQ').onclick = () => {
    const type = $('#fType').value;
    const q = { type, points: +$('#fPoints').value, time: +$('#fTime').value, category: $('#fCat').value.trim(), text: $('#fText').value.trim(), image: $('#fImage').value.trim() };
    if (!q.text) return ($('#qErr').textContent = 'Scrivi il testo della domanda');
    if (type === 'multipla') {
      const raw = [...document.querySelectorAll('.fOpt')].map(x => x.value.trim());
      const ci = +(document.querySelector('input[name=fCorrect]:checked') || { value: 0 }).value;
      if (!raw[ci]) return ($('#qErr').textContent = 'La risposta corretta selezionata è vuota');
      const keep = raw.map((v, i) => ({ v, i })).filter(o => o.v);
      if (keep.length < 2) return ($('#qErr').textContent = 'Servono almeno 2 risposte');
      q.options = keep.map(o => o.v); q.correct = keep.findIndex(o => o.i === ci);
    } else {
      q.answer = $('#fAnswer').value.trim();
    }
    const list = S.questions.map(x => ({ ...x }));
    if (editing >= 0) { q.id = list[editing].id; list[editing] = q; } else list.push(q);
    pushQuestions(list).then(() => { toast('Domanda salvata ✓'); openForm(-1); });
  };
  renderOptInputs();

  // import / export
  function download(name, text, type = 'application/json') {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $('#btnExport').onclick = () => download('ems-quiz-domande.json', JSON.stringify(S.questions, null, 2));
  $('#fileImport').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const list = Array.isArray(data) ? data : data.questions;
      if (!Array.isArray(list)) throw new Error();
      const append = S.questions.length && !confirm(`Importare ${list.length} domande.\n\nOK = SOSTITUISCI le domande attuali\nAnnulla = AGGIUNGI in coda`);
      await pushQuestions(append ? [...S.questions, ...list.map(q => ({ ...q, id: undefined }))] : list);
      toast(`${list.length} domande importate ✓`);
    } catch { toast('File JSON non valido'); }
  };

  // CSV: tipo;categoria;domanda;A;B;C;D;corretta;punti;tempo
  function parseCsv(text) {
    const first = text.split(/\r?\n/)[0] || '';
    const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim()));
  }
  $('#fileCsv').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const rows = parseCsv((await f.text()).replace(/^﻿/, ''));
    if (rows.length && /tipo/i.test(rows[0][0])) rows.shift();
    const list = rows.map(r => {
      const [tipo, cat, text, a, b, c, d, corr, pts, time] = r.map(x => (x || '').trim());
      const type = /buzz/i.test(tipo) ? 'buzzer' : 'multipla';
      const q = { type, category: cat, text, points: +pts || 100, time: +time || 20 };
      if (type === 'multipla') {
        q.options = [a, b, c, d].filter(Boolean);
        const L = (corr || 'A').toUpperCase();
        q.correct = Math.max(0, 'ABCD'.indexOf(L[0]));
      } else q.answer = corr || a;
      return q;
    }).filter(q => q.text);
    if (!list.length) return toast('Nessuna domanda trovata nel CSV');
    const append = S.questions.length && !confirm(`Importare ${list.length} domande dal CSV.\n\nOK = SOSTITUISCI le domande attuali\nAnnulla = AGGIUNGI in coda`);
    await pushQuestions(append ? [...S.questions, ...list] : list);
    toast(`${list.length} domande importate ✓`);
  };

  // ---------- TEAMS
  const teamLink = t => `${baseUrl}/?t=${encodeURIComponent(t.id)}&k=${encodeURIComponent(t.token)}`;
  let teamsKey = '';
  function renderTeams() {
    if (!S) return;
    $('#mainQr').src = `/api/qr?size=300&text=${encodeURIComponent(baseUrl + '/')}`;
    $('#mainUrl').textContent = baseUrl + '/';
    const k = JSON.stringify(S.adminTeams) + baseUrl;
    if (k === teamsKey) return; teamsKey = k;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#teamsAdmin')) return; // don't clobber typing
    $('#teamsAdmin').innerHTML = S.adminTeams.map(t => `
      <div class="tcard" style="--tc:${esc(t.color)}">
        <div class="top"><input value="${esc(t.name)}" maxlength="24" data-name="${t.id}"><input type="color" value="${esc(t.color)}" data-color="${t.id}"></div>
        <div class="qr"><img src="/api/qr?size=240&text=${encodeURIComponent(teamLink(t))}" alt="QR">
          <div><div><span class="dot ${t.connected ? 'on' : ''}"></span> <b>${t.connected ? 'Telefono collegato' : 'Nessun telefono'}</b></div>
          <div class="score" style="margin:4px 0">${t.score} punti</div>
          <div class="lnk">${esc(teamLink(t))}</div></div></div>
        <div class="controls" style="margin-top:10px">
          <button class="btn sm ghost" data-copy="${t.id}">📋 Copia link</button>
          <button class="btn sm ghost" data-kick="${t.id}">⏏ Scollega telefono</button>
          <button class="btn sm ko" data-rm="${t.id}">Elimina</button>
        </div>
      </div>`).join('');
  }
  $('#teamsAdmin').addEventListener('change', e => {
    const d = e.target.dataset;
    if (d.name) emit('admin:teams:update', d.name, { name: e.target.value });
    if (d.color) emit('admin:teams:update', d.color, { color: e.target.value });
    e.target.blur();
  });
  $('#teamsAdmin').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    const d = t.dataset, team = S.adminTeams.find(x => x.id === (d.copy || d.kick || d.rm));
    if (d.copy) navigator.clipboard.writeText(teamLink(team)).then(() => toast('Link copiato'));
    if (d.kick && confirm(`Scollegare il telefono di ${team.name}? Il vecchio QR personale smetterà di funzionare (ne verrà generato uno nuovo).`)) emit('admin:teams:kick', d.kick);
    if (d.rm && confirm(`Eliminare la squadra ${team.name}?`)) emit('admin:teams:remove', d.rm);
  });
  $('#btnAddTeam').onclick = () => emit('admin:teams:add');
  $('#btnPrint').onclick = () => {
    const w = window.open('', '_blank');
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cartellini QR</title><style>
      body{font-family:Arial,sans-serif;margin:0;padding:10mm}.g{display:grid;grid-template-columns:1fr 1fr;gap:8mm}
      .c{border:3px solid;border-radius:6mm;padding:6mm;text-align:center;break-inside:avoid}
      h1{margin:0 0 2mm;font-size:22pt}h2{margin:0 0 4mm;font-size:11pt;color:#555;font-weight:normal}img{width:60mm;height:60mm}
      p{font-size:10pt;color:#333;margin:3mm 0 0}</style></head><body><div class="g">
      ${S.adminTeams.map(t => `<div class="c" style="border-color:${esc(t.color)}">${S.logo ? `<img src="${location.origin}${esc(S.logo)}" style="height:14mm;width:auto;margin-bottom:3mm">` : ''}<h1 style="color:${esc(t.color)}">${esc(t.name)}</h1><h2>${esc(S.title)}</h2>
      <img src="${location.origin}/api/qr?size=500&text=${encodeURIComponent(teamLink(t))}"><p>Inquadra con <b>un solo telefono</b> per la squadra</p></div>`).join('')}
      </div><script>window.onload=()=>setTimeout(()=>print(),400)<\/script></body></html>`);
    w.document.close();
  };

  // ---------- SETTINGS
  function fillSettings() {
    if (!S) return;
    $('#sTitle').value = S.settings.title; $('#sSpeed').checked = S.settings.speedBonus; $('#sAuto').checked = S.settings.autoCloseWhenAll;
    $('#sRename').checked = S.settings.allowTeamRename; $('#sPlate').checked = S.settings.logoPlate !== false;
    $('#logoInfo').textContent = S.logo ? '✓ Logo caricato (' + S.logo.split('?')[0] + ')' : 'Nessun logo: carica su GitHub un file public/logo.png (oppure .svg / .jpg / .webp).'; $('#sPenalty').value = S.settings.buzzPenalty;
  }
  $('#btnSaveSettings').onclick = () => emit('admin:settings', {
    title: $('#sTitle').value, speedBonus: $('#sSpeed').checked, autoCloseWhenAll: $('#sAuto').checked,
    allowTeamRename: $('#sRename').checked, logoPlate: $('#sPlate').checked, buzzPenalty: +$('#sPenalty').value,
  }).then(() => toast('Impostazioni salvate ✓'));
  $('#btnReset').onclick = () => { if (confirm('Azzerare tutti i punteggi e ricominciare dalla lobby?')) emit('admin:resetGame').then(() => toast('Nuova partita pronta')); };

  // ---------- SORTEGGIO SQUADRE
  let draft = null;          // array of arrays (preview)
  let reserve = [];          // names left out
  let draftNames = [];       // team names for the draft
  let drawInit = false;
  let perTouched = false;
  const PAL = ['#ff3b5c', '#2d8cff', '#22c55e', '#ffc300', '#a855f7', '#ff8a00', '#14d3c9', '#ff5fd2'];
  const readList = () => $('#pList').value.split(/\r?\n/).map(x => x.replace(/[;,\t]+$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const uniq = arr => [...new Set(arr)];
  const readNames = () => uniq($('#nList').value.split(/\r?\n/).map(x => x.replace(/[;,\t]+$/, '').trim().slice(0, 24)).filter(Boolean));
  function pickNames(k) {
    if (!$('#nRandom').checked) return Array.from({ length: k }, (_, i) => S.adminTeams[i] ? S.adminTeams[i].name : `Squadra ${i + 1}`);
    const pool = shuffle(readNames());
    return Array.from({ length: k }, (_, i) => pool[i] || `Squadra ${i + 1}`);
  }

  function initDraw() {
    if (drawInit || !S) return;
    drawInit = true;
    $('#pList').value = (S.participants || []).join('\n');
    $('#nList').value = (S.teamNames || []).join('\n');
    $('#dTeams').value = S.adminTeams.length || 6;
    const hasMembers = S.adminTeams.some(t => t.members && t.members.length);
    if (hasMembers) {
      draft = S.adminTeams.map(t => [...(t.members || [])]);
      draftNames = S.adminTeams.map(t => t.name);
      const assigned = new Set(draft.flat());
      reserve = readList().filter(n => !assigned.has(n));
      $('#dPer').value = Math.max(...draft.map(g => g.length), 1);
      perTouched = true;
    } else autoPer();
    updInfo(); renderDraft(hasMembers ? 'Squadre attualmente in gioco.' : '');
  }

  function autoPer() {
    const n = readList().length, k = Math.max(1, +$('#dTeams').value || 1);
    if (!perTouched) $('#dPer').value = Math.max(1, Math.ceil(n / k));
  }
  function updInfo() {
    const names = readList(), n = names.length, k = +$('#dTeams').value || 0, per = +$('#dPer').value || 0;
    $('#pCount').textContent = n;
    const dup = names.length - uniq(names).length;
    let msg = `${n} partecipanti → ${k} squadre`;
    if (k > 0 && per > 0) {
      const cap = k * per;
      if (cap >= n) { const base = Math.floor(n / k), extra = n % k; msg += extra ? ` (${extra} da ${base + 1} e ${k - extra} da ${base})` : ` da ${base}`; }
      else msg += ` da ${per} — ⚠ ${n - cap} persone resteranno fuori (riserve)`;
    }
    if (dup) msg += ` · ⚠ ${dup} nomi duplicati`;
    $('#dInfo').textContent = msg;
    const tn = readNames().length;
    $('#nInfo').textContent = $('#nRandom').checked ? (tn >= k ? `${tn} nomi disponibili` : `⚠ solo ${tn} nomi per ${k} squadre: le altre avranno un nome generico`) : 'i nomi attuali restano invariati';
  }

  function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function doDraw() {
    const names = uniq(readList()), k = Math.min(12, Math.max(2, +$('#dTeams').value || 2)), per = Math.max(1, +$('#dPer').value || 1);
    if (!names.length) return toast('Inserisci almeno un partecipante');
    const pool = shuffle(names);
    draft = Array.from({ length: k }, () => []);
    reserve = [];
    pool.forEach((name, i) => {
      const t = i % k;
      if (Math.floor(i / k) < per) draft[t].push(name); else reserve.push(name);
    });
    draftNames = pickNames(k);
    renderDraft('Anteprima del sorteggio: premi "Conferma squadre" per renderla effettiva.');
  }

  function teamLabel(i) { if (draftNames[i]) return draftNames[i]; const t = S.adminTeams[i]; return t ? t.name : `Squadra ${i + 1}`; }
  function teamColor(i) { const t = S.adminTeams[i]; return t ? t.color : PAL[i % PAL.length]; }

  function renderDraft(state) {
    $('#dState').textContent = state || '';
    if (!draft) { $('#dGrid').innerHTML = '<div class="muted">Premi "Sorteggia" per creare le squadre.</div>'; return; }
    const box = (arr, idx, title, color, cls = '') => `
      <div class="dteam ${cls}" data-drop="${idx}" style="--tc:${esc(color)}">
        <h4>${esc(title)} <span>${arr.length} ${arr.length === 1 ? 'persona' : 'persone'}</span></h4>
        ${arr.map(n => `<span class="mem" draggable="true" data-name="${esc(n)}" data-from="${idx}">${esc(n)}</span>`).join('') || '<span class="muted" style="font-size:12px">vuota</span>'}
      </div>`;
    $('#dGrid').innerHTML = draft.map((g, i) => box(g, i, teamLabel(i), teamColor(i))).join('') + (reserve.length ? box(reserve, 'r', 'Riserve / non assegnati', '#777', 'reserve') : '');
  }

  // drag & drop between teams
  let dragging = null;
  $('#dGrid').addEventListener('dragstart', e => { const m = e.target.closest('.mem'); if (!m) return; dragging = { name: m.dataset.name, from: m.dataset.from }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.dataset.name); });
  $('#dGrid').addEventListener('dragover', e => { const d = e.target.closest('[data-drop]'); if (d && dragging) { e.preventDefault(); d.classList.add('over'); } });
  $('#dGrid').addEventListener('dragleave', e => { const d = e.target.closest('[data-drop]'); if (d) d.classList.remove('over'); });
  $('#dGrid').addEventListener('drop', e => {
    const d = e.target.closest('[data-drop]'); if (!d || !dragging) return;
    e.preventDefault();
    const list = k => (k === 'r' ? reserve : draft[+k]);
    const from = list(dragging.from), to = list(d.dataset.drop);
    const i = from.indexOf(dragging.name);
    if (i >= 0 && from !== to) { from.splice(i, 1); to.push(dragging.name); }
    dragging = null;
    renderDraft('Modifica manuale: premi "Conferma squadre" per renderla effettiva.');
  });

  $('#pList').addEventListener('input', () => { autoPer(); updInfo(); });
  $('#dTeams').addEventListener('input', () => { autoPer(); updInfo(); });
  $('#nList').addEventListener('input', updInfo);
  $('#nRandom').addEventListener('change', updInfo);
  $('#dNames').onclick = () => { if (!draft) return toast('Prima fai il sorteggio'); draftNames = pickNames(draft.length); renderDraft('Nomi rimescolati: premi "Conferma squadre" per renderli effettivi.'); };
  $('#dPer').addEventListener('input', () => { perTouched = true; updInfo(); });
  $('#pSave').onclick = () => emit('admin:participants:set', uniq(readList())).then(() => toast('Elenco partecipanti salvato ✓'));
  $('#pFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const rows = (await f.text()).replace(/^﻿/, '').split(/\r?\n/).map(r => r.split(/[;,\t]/).map(c => c.replace(/^"|"$/g, '').trim()).filter(Boolean).join(' ')).filter(Boolean);
    if (rows.length && /^(nome|nominativo|partecipant)/i.test(rows[0])) rows.shift();
    $('#pList').value = rows.join('\n'); perTouched = false; autoPer(); updInfo();
    toast(`${rows.length} nomi importati`);
  };
  $('#dDraw').onclick = doDraw;
  $('#dApply').onclick = async () => {
    if (!draft) return toast('Prima fai il sorteggio');
    const extra = S.adminTeams.length - draft.length;
    let msg = `Confermare ${draft.length} squadre?`;
    if (extra > 0) msg += `\n\nVerranno eliminate ${extra} squadre in eccesso (le ultime dell'elenco).`;
    if (S.adminTeams.some(t => t.score)) msg += '\n\nI punteggi attuali restano invariati: per azzerarli usa Impostazioni → Nuova partita.';
    if (!confirm(msg)) return;
    await emit('admin:participants:set', uniq(readList()));
    await emit('admin:teamNames:set', readNames());
    await emit('admin:teams:apply', draft, draftNames);
    renderDraft('✓ Squadre confermate. Ora puoi mostrarle sullo schermo o aprire la pagina elenco.');
    toast('Squadre create ✓');
  };
  $('#dShow').onclick = () => emit('admin:phase', 'teams').then(() => toast('Elenco squadre sullo schermo principale'));
})();
