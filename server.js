/*
 * EMS Quiz Challenge — server
 * Node.js + Express + Socket.IO
 */
const express = require('express');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ems2026';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');

// ---------------------------------------------------------------- persistence
fs.mkdirSync(DATA_DIR, { recursive: true });
const QFILE = path.join(DATA_DIR, 'questions.json');
const SFILE = path.join(DATA_DIR, 'state.json');
const SAMPLE = path.join(__dirname, 'questions.sample.json');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(QFILE, JSON.stringify(questions, null, 2));
      fs.writeFileSync(SFILE, JSON.stringify({
        settings,
        teams: teams.map(({ id, name, color, score, token, members }) => ({ id, name, color, score, token, members })),
        participants,
        teamNames,
        played: game.played,
      }, null, 2));
    } catch (e) { console.error('Errore salvataggio:', e.message); }
  }, 300);
}

const uid = (n = 8) => crypto.randomBytes(n).toString('hex').slice(0, n);
const PALETTE = ['#ff3b5c', '#2d8cff', '#22c55e', '#ffc300', '#a855f7', '#ff8a00', '#14d3c9', '#ff5fd2'];
const DEFAULT_NAMES = ['Squadra Rossa', 'Squadra Blu', 'Squadra Verde', 'Squadra Gialla', 'Squadra Viola', 'Squadra Arancio', 'Squadra Turchese', 'Squadra Rosa'];

function makeTeam(i) {
  return { id: uid(6), name: DEFAULT_NAMES[i % DEFAULT_NAMES.length], color: PALETTE[i % PALETTE.length], score: 0, token: uid(16), members: [] };
}

function sanitizeQuestion(q) {
  const type = q.type === 'buzzer' ? 'buzzer' : 'multipla';
  const out = {
    id: String(q.id || uid(8)),
    type,
    category: String(q.category || '').slice(0, 40),
    text: String(q.text || '').slice(0, 400),
    image: String(q.image || '').slice(0, 500),
    points: Math.max(0, Math.min(10000, parseInt(q.points, 10) || 100)),
    time: Math.max(5, Math.min(300, parseInt(q.time, 10) || 20)),
  };
  if (type === 'multipla') {
    out.options = (Array.isArray(q.options) ? q.options : []).map(o => String(o || '').slice(0, 120)).filter(o => o.trim()).slice(0, 4);
    if (out.options.length < 2) out.options = ['Vero', 'Falso'];
    out.correct = Math.max(0, Math.min(out.options.length - 1, parseInt(q.correct, 10) || 0));
  } else {
    out.answer = String(q.answer || '').slice(0, 200);
  }
  return out;
}

let questions = (readJson(QFILE, null) || readJson(SAMPLE, [])).map(sanitizeQuestion);
const saved = readJson(SFILE, {});
let settings = Object.assign({
  title: 'EMS Quiz Challenge',
  speedBonus: true,        // bonus fino al +50% per le risposte veloci (domande a scelta multipla)
  buzzPenalty: 0,          // punti tolti per una risposta sbagliata al buzzer
  allowTeamRename: true,   // le squadre possono rinominarsi dalla lobby
  autoCloseWhenAll: true,  // chiudi la domanda quando tutte le squadre collegate hanno risposto
  logoPlate: true,         // riquadro bianco dietro il logo aziendale (utile per loghi scuri)
}, saved.settings || {});
let teams = (Array.isArray(saved.teams) && saved.teams.length ? saved.teams : Array.from({ length: 6 }, (_, i) => makeTeam(i)))
  .map(t => ({ ...t, token: t.token || uid(16), members: Array.isArray(t.members) ? t.members : [], socketId: null }));
const cleanNames = list => (Array.isArray(list) ? list : []).map(x => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean).slice(0, 300);
let teamNames = cleanNames(Array.isArray(saved.teamNames) ? saved.teamNames : readJson(path.join(__dirname, 'team-names.sample.json'), [])).map(n => n.slice(0, 24));
let participants = cleanNames(Array.isArray(saved.participants) ? saved.participants : readJson(path.join(__dirname, 'participants.sample.json'), []));

// ---------------------------------------------------------------- game state
// phases: lobby | preview | question | buzzed | closed | reveal | leaderboard | podium
const game = { phase: 'lobby', qIndex: -1, played: Array.isArray(saved.played) ? saved.played : [] };
let round = null;
let timer = null;

const currentQ = () => (game.qIndex >= 0 ? questions[game.qIndex] : null);
const teamById = id => teams.find(t => t.id === id);
const isConnected = t => !!(t.socketId && io.sockets.sockets.get(t.socketId));

function clearTimer() { if (timer) clearTimeout(timer); timer = null; }
function armTimer() {
  clearTimer();
  if (!round || round.paused) return;
  timer = setTimeout(onTimeUp, Math.max(0, round.endsAt - Date.now()));
}
function onTimeUp() {
  if (game.phase !== 'question') return;
  game.phase = 'closed';
  round.endsAt = Date.now();
  sfx('timeup');
  broadcast();
}
function remainingMs() {
  if (!round) return 0;
  return round.paused ? round.remaining : Math.max(0, round.endsAt - Date.now());
}
function pauseTimer() {
  if (!round || round.paused) return;
  round.remaining = Math.max(0, round.endsAt - Date.now());
  round.paused = true;
  clearTimer();
}
function resumeTimer() {
  if (!round || !round.paused) return;
  round.endsAt = Date.now() + round.remaining;
  round.paused = false;
  armTimer();
}

function loadQuestion(index, startNow) {
  const q = questions[index];
  if (!q) return;
  clearTimer();
  game.qIndex = index;
  const duration = q.time * 1000;
  round = {
    qid: q.id, type: q.type, duration,
    endsAt: Date.now() + duration, paused: true, remaining: duration,
    answers: {},            // teamId -> { choice, frac }
    results: {},            // teamId -> { choice?, correct, points }
    buzz: { current: null, queue: [], lockedOut: [] },
    scored: false,
  };
  game.phase = 'preview';
  if (!game.played.includes(q.id)) game.played.push(q.id);
  persist();
  sfx('preview');
  if (startNow) startCountdown(); else broadcast();
}

function startCountdown() {
  if (!round || game.phase !== 'preview') return;
  game.phase = 'question';
  resumeTimer();
  sfx('start');
  broadcast();
}

function closeAnswers() {
  if (!['question', 'buzzed'].includes(game.phase)) return;
  pauseTimer();
  game.phase = 'closed';
  broadcast();
}

function reveal() {
  const q = currentQ();
  if (!round || !q || !['question', 'closed', 'buzzed'].includes(game.phase)) return;
  pauseTimer();
  if (q.type === 'multipla' && !round.scored) {
    for (const t of teams) {
      const a = round.answers[t.id];
      if (!a) continue;
      const correct = a.choice === q.correct;
      const bonus = settings.speedBonus ? Math.round(q.points * 0.5 * a.frac) : 0;
      const points = correct ? q.points + bonus : 0;
      t.score += points;
      round.results[t.id] = { choice: a.choice, correct, points };
    }
  }
  round.scored = true;
  game.phase = 'reveal';
  const anyCorrect = Object.values(round.results).some(r => r.correct);
  sfx(anyCorrect ? 'correct' : 'wrong');
  persist();
  broadcast();
}

function judgeBuzz(correct) {
  const q = currentQ();
  if (!round || !q || q.type !== 'buzzer' || game.phase !== 'buzzed') return;
  const t = teamById(round.buzz.current);
  if (!t) return;
  if (correct) {
    t.score += q.points;
    round.results[t.id] = { correct: true, points: q.points };
    round.scored = true;
    round.buzz.current = null;
    game.phase = 'reveal';
    sfx('correct', t.id);
  } else {
    const pen = Math.max(0, Number(settings.buzzPenalty) || 0);
    t.score -= pen;
    round.results[t.id] = { correct: false, points: -pen };
    round.buzz.lockedOut.push(t.id);
    round.buzz.current = null;
    sfx('wrong', t.id);
    // next in queue?
    round.buzz.queue = round.buzz.queue.filter(id => !round.buzz.lockedOut.includes(id));
    const next = round.buzz.queue.shift();
    if (next) {
      round.buzz.current = next;
      game.phase = 'buzzed';
      sfx('buzz', next);
    } else {
      const left = teams.filter(x => !round.buzz.lockedOut.includes(x.id));
      if (left.length && remainingMs() > 0) { game.phase = 'question'; resumeTimer(); }
      else game.phase = 'closed';
    }
  }
  persist();
  broadcast();
}

// ---------------------------------------------------------------- views
function publicQuestion(q, withAnswer) {
  if (!q) return null;
  const o = { id: q.id, type: q.type, category: q.category, text: q.text, image: q.image, points: q.points, time: q.time };
  if (q.type === 'multipla') o.options = q.options;
  if (withAnswer) { if (q.type === 'multipla') o.correct = q.correct; else o.answer = q.answer; }
  return o;
}

function rankedTeams() {
  const sorted = [...teams].sort((a, b) => b.score - a.score);
  let rank = 0, prev = null;
  return sorted.map((t, i) => {
    if (t.score !== prev) { rank = i + 1; prev = t.score; }
    return { id: t.id, name: t.name, color: t.color, score: t.score, members: t.members || [], connected: isConnected(t), rank };
  });
}

function publicState() {
  const q = currentQ();
  const showQ = ['preview', 'question', 'buzzed', 'closed', 'reveal'].includes(game.phase);
  const revealed = game.phase === 'reveal';
  let r = null;
  if (round && showQ) {
    r = {
      duration: round.duration,
      endsAt: round.endsAt,
      paused: round.paused,
      remaining: remainingMs(),
      answered: Object.keys(round.answers),
      buzz: round.buzz,
      results: (revealed || round.type === 'buzzer') ? round.results : {},
    };
    if (revealed && round.type === 'multipla') {
      r.choices = {};
      for (const [tid, a] of Object.entries(round.answers)) r.choices[tid] = a.choice;
    }
  }
  return {
    serverNow: Date.now(),
    title: settings.title,
    allowTeamRename: settings.allowTeamRename,
    logo: logoUrl(),
    logoPlate: settings.logoPlate,
    phase: game.phase,
    qIndex: game.qIndex,
    total: questions.length,
    teams: rankedTeams(),
    question: showQ ? publicQuestion(q, revealed) : null,
    round: r,
  };
}

function adminState() {
  const s = publicState();
  s.isAdmin = true;
  s.settings = settings;
  s.questions = questions;
  s.played = game.played;
  s.participants = participants;
  s.teamNames = teamNames;
  s.fullQuestion = currentQ();
  s.liveAnswers = round ? round.answers : {};
  s.adminTeams = teams.map(t => ({ id: t.id, name: t.name, color: t.color, score: t.score, token: t.token, connected: isConnected(t) }));
  return s;
}

function broadcast() {
  const pub = publicState();
  io.to('public').emit('state', pub);
  io.to('admin').emit('state', adminState());
  for (const t of teams) {
    if (!t.socketId) continue;
    const me = { id: t.id };
    if (round) {
      me.answer = round.answers[t.id] ? round.answers[t.id].choice : null;
      me.result = round.results[t.id] || null;
    }
    io.to(t.socketId).emit('state', { ...pub, me });
  }
}

function sfx(name, teamId) { io.emit('sfx', { name, teamId: teamId || null }); }

// ---------------------------------------------------------------- http
const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });

app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('/host', (req, res) => res.sendFile(path.join(__dirname, 'public', 'host.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/squadre', (req, res) => res.sendFile(path.join(__dirname, 'public', 'squadre.html')));
app.get('/healthz', (req, res) => res.send('ok'));

function lanIp() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) return n.address;
  }
  return 'localhost';
}
function baseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return `http://${lanIp()}:${PORT}`;
  return `${proto}://${host}`;
}
function logoUrl() {
  for (const ext of ['svg', 'png', 'webp', 'jpg', 'jpeg']) {
    const f = path.join(__dirname, 'public', 'logo.' + ext);
    if (fs.existsSync(f)) return '/logo.' + ext + '?v=' + Math.floor(fs.statSync(f).mtimeMs);
  }
  return '';
}
app.get('/api/info', (req, res) => res.json({ baseUrl: baseUrl(req), title: settings.title, logo: logoUrl() }));
app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 600);
  if (!text) return res.status(400).end();
  const width = Math.max(100, Math.min(1000, parseInt(req.query.size, 10) || 400));
  try {
    const buf = await QRCode.toBuffer(text, { width, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0830', light: '#ffffff' } });
    res.set('Cache-Control', 'public, max-age=3600').type('png').send(buf);
  } catch { res.status(500).end(); }
});

// ---------------------------------------------------------------- sockets
io.on('connection', socket => {
  socket.join('public');
  socket.emit('state', publicState());

  // ---- team
  socket.on('team:join', ({ teamId, token } = {}, cb = () => {}) => {
    const t = teamById(teamId);
    if (!t) return cb({ ok: false, error: 'Squadra non trovata' });
    const tokenOk = token && token === t.token;
    if (!tokenOk && isConnected(t) && t.socketId !== socket.id) {
      return cb({ ok: false, error: 'Questa squadra è già collegata da un altro telefono. Chiedi al conduttore di scollegarla.' });
    }
    if (t.socketId && t.socketId !== socket.id) {
      const old = io.sockets.sockets.get(t.socketId);
      if (old) { old.emit('kicked', 'La squadra è stata aperta su un altro dispositivo.'); old.data.teamId = null; old.join('public'); }
    }
    // a socket can control only one team
    if (socket.data.teamId && socket.data.teamId !== t.id) {
      const prev = teamById(socket.data.teamId);
      if (prev && prev.socketId === socket.id) prev.socketId = null;
    }
    t.socketId = socket.id;
    socket.data.teamId = t.id;
    socket.leave('public');
    cb({ ok: true, teamId: t.id, token: t.token });
    broadcast();
  });

  socket.on('team:leave', () => {
    const t = teamById(socket.data.teamId);
    if (t && t.socketId === socket.id) t.socketId = null;
    socket.data.teamId = null;
    socket.join('public');
    broadcast();
  });

  socket.on('team:rename', (name, cb = () => {}) => {
    const t = teamById(socket.data.teamId);
    if (!t || t.socketId !== socket.id) return cb({ ok: false });
    if (!settings.allowTeamRename || game.phase !== 'lobby') return cb({ ok: false, error: 'Rinomina non consentita ora' });
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!clean) return cb({ ok: false, error: 'Nome non valido' });
    t.name = clean;
    persist(); broadcast(); cb({ ok: true });
  });

  socket.on('team:answer', choice => {
    const t = teamById(socket.data.teamId);
    const q = currentQ();
    if (!t || t.socketId !== socket.id || !round || !q || q.type !== 'multipla') return;
    if (game.phase !== 'question' || round.paused || round.answers[t.id]) return;
    const c = parseInt(choice, 10);
    if (!(c >= 0 && c < q.options.length)) return;
    const frac = Math.max(0, Math.min(1, (round.endsAt - Date.now()) / round.duration));
    round.answers[t.id] = { choice: c, frac };
    sfx('answer', t.id);
    if (settings.autoCloseWhenAll) {
      const online = teams.filter(isConnected);
      if (online.length && online.every(x => round.answers[x.id])) { pauseTimer(); game.phase = 'closed'; sfx('allin'); }
    }
    broadcast();
  });

  socket.on('team:buzz', () => {
    const t = teamById(socket.data.teamId);
    const q = currentQ();
    if (!t || t.socketId !== socket.id || !round || !q || q.type !== 'buzzer') return;
    if (round.buzz.lockedOut.includes(t.id) || round.buzz.current === t.id || round.buzz.queue.includes(t.id)) return;
    if (game.phase === 'question' && !round.paused) {
      round.buzz.current = t.id;
      pauseTimer();
      game.phase = 'buzzed';
      sfx('buzz', t.id);
      broadcast();
    } else if (game.phase === 'buzzed') {
      round.buzz.queue.push(t.id);
      broadcast();
    }
  });

  // ---- admin
  socket.on('admin:auth', (password, cb = () => {}) => {
    const a = Buffer.from(String(password || ''));
    const b = Buffer.from(ADMIN_PASSWORD);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      socket.data.isAdmin = true;
      socket.leave('public');
      socket.join('admin');
      cb({ ok: true });
      socket.emit('state', adminState());
    } else cb({ ok: false, error: 'Password errata' });
  });

  const admin = (event, fn) => socket.on(event, (...args) => {
    if (!socket.data.isAdmin) return;
    const cb = typeof args[args.length - 1] === 'function' ? args.pop() : () => {};
    let res = { ok: true };
    try { fn(...args); } catch (e) { console.error(e); res = { ok: false, error: e.message }; }
    persist();
    broadcast();
    cb(res);
  });

  admin('admin:load', (index, startNow) => loadQuestion(parseInt(index, 10), !!startNow));
  admin('admin:start', () => startCountdown());
  admin('admin:pause', () => { if (game.phase === 'question') pauseTimer(); });
  admin('admin:resume', () => { if (game.phase === 'question') resumeTimer(); });
  admin('admin:addTime', secs => {
    if (!round) return;
    const ms = (parseInt(secs, 10) || 10) * 1000;
    round.duration += ms;
    if (round.paused) round.remaining += ms; else { round.endsAt += ms; armTimer(); }
    if (game.phase === 'closed') { game.phase = 'question'; if (round.paused) resumeTimer(); }
  });
  admin('admin:close', () => closeAnswers());
  admin('admin:reveal', () => reveal());
  admin('admin:judge', correct => judgeBuzz(!!correct));
  admin('admin:reopenBuzz', () => {
    if (!round || round.type !== 'buzzer' || !['closed', 'buzzed'].includes(game.phase)) return;
    round.buzz.current = null; round.buzz.queue = [];
    if (remainingMs() <= 0) { round.remaining = 10000; round.duration = Math.max(round.duration, 10000); }
    game.phase = 'question'; resumeTimer();
  });
  admin('admin:phase', phase => {
    if (!['lobby', 'leaderboard', 'podium', 'teams'].includes(phase)) return;
    pauseTimer(); clearTimer();
    game.phase = phase;
    if (phase === 'podium') sfx('fanfare');
    if (phase === 'leaderboard' || phase === 'teams') sfx('leaderboard');
  });
  admin('admin:score', (teamId, delta) => {
    const t = teamById(teamId);
    if (t) t.score += parseInt(delta, 10) || 0;
  });
  admin('admin:setScore', (teamId, value) => {
    const t = teamById(teamId);
    if (t) t.score = parseInt(value, 10) || 0;
  });
  admin('admin:resetGame', () => {
    clearTimer(); round = null;
    teams.forEach(t => { t.score = 0; });
    game.phase = 'lobby'; game.qIndex = -1; game.played = [];
  });

  admin('admin:participants:set', list => { participants = cleanNames(list); });
  admin('admin:teamNames:set', list => { teamNames = cleanNames(list).map(n => n.slice(0, 24)); });
  admin('admin:teams:apply', (groups, names) => {
    if (!Array.isArray(groups) || groups.length < 1 || groups.length > 12) throw new Error('Numero di squadre non valido (1-12)');
    while (teams.length < groups.length) teams.push(makeTeam(teams.length));
    for (const t of teams.slice(groups.length)) {
      const s = t.socketId && io.sockets.sockets.get(t.socketId);
      if (s) { s.emit('kicked', 'La squadra è stata rimossa.'); s.data.teamId = null; s.join('public'); }
    }
    teams = teams.slice(0, groups.length);
    teams.forEach((t, i) => {
      t.members = cleanNames(groups[i]);
      const nm = Array.isArray(names) && String(names[i] || '').trim();
      if (nm) t.name = nm.slice(0, 24);
    });
  });
  admin('admin:teams:add', () => { if (teams.length < 12) teams.push(makeTeam(teams.length)); });
  admin('admin:teams:update', (id, patch = {}) => {
    const t = teamById(id);
    if (!t) return;
    if (typeof patch.name === 'string' && patch.name.trim()) t.name = patch.name.trim().slice(0, 24);
    if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) t.color = patch.color;
  });
  admin('admin:teams:remove', id => {
    const t = teamById(id);
    if (!t) return;
    const s = t.socketId && io.sockets.sockets.get(t.socketId);
    if (s) { s.emit('kicked', 'La squadra è stata rimossa.'); s.data.teamId = null; s.join('public'); }
    teams = teams.filter(x => x.id !== id);
  });
  admin('admin:teams:kick', id => {
    const t = teamById(id);
    if (!t) return;
    const s = t.socketId && io.sockets.sockets.get(t.socketId);
    if (s) { s.emit('kicked', 'Il conduttore ha scollegato questo telefono.'); s.data.teamId = null; s.join('public'); }
    t.socketId = null;
    t.token = uid(16); // invalidate old links
  });

  admin('admin:questions:set', list => {
    if (!Array.isArray(list)) throw new Error('Formato non valido');
    const prevId = currentQ() && currentQ().id;
    questions = list.slice(0, 500).map(sanitizeQuestion);
    const idx = prevId ? questions.findIndex(q => q.id === prevId) : -1;
    if (idx === -1 && game.qIndex !== -1) {
      clearTimer(); round = null; game.qIndex = -1;
      if (['preview', 'question', 'buzzed', 'closed', 'reveal'].includes(game.phase)) game.phase = 'lobby';
    } else game.qIndex = idx;
  });
  admin('admin:settings', patch => {
    if (!patch || typeof patch !== 'object') return;
    if (typeof patch.title === 'string') settings.title = patch.title.slice(0, 60) || 'EMS Quiz Challenge';
    for (const k of ['speedBonus', 'allowTeamRename', 'autoCloseWhenAll', 'logoPlate']) if (k in patch) settings[k] = !!patch[k];
    if ('buzzPenalty' in patch) settings.buzzPenalty = Math.max(0, parseInt(patch.buzzPenalty, 10) || 0);
  });

  socket.on('disconnect', () => {
    const t = teamById(socket.data.teamId);
    if (t && t.socketId === socket.id) t.socketId = null;
    broadcast();
  });
});

server.listen(PORT, () => {
  console.log(`\n  EMS Quiz Challenge in ascolto sulla porta ${PORT}`);
  console.log(`  Schermo principale: http://localhost:${PORT}/host`);
  console.log(`  Pannello admin:     http://localhost:${PORT}/admin  (password: ${process.env.ADMIN_PASSWORD ? '***' : ADMIN_PASSWORD})`);
  console.log(`  Squadre (LAN):      http://${lanIp()}:${PORT}/\n`);
});
