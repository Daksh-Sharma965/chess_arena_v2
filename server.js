const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Database = require('better-sqlite3');
const { Chess } = require('chess.js');
const { Server } = require('socket.io');
const stockfish = require('stockfish');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'change-this-secret-before-deploying';
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'chess-arena.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, opponent TEXT NOT NULL, result TEXT NOT NULL, pgn TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id));`);
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function tokenFor(user) { return jwt.sign({ id: user.id, username: user.username }, SECRET, { expiresIn: '7d' }); }
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try { req.user = jwt.verify(token, SECRET); next(); }
  catch { res.status(401).json({ error: 'Please sign in again.' }); }
}
app.post('/api/register', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!/^[a-zA-Z0-9_]{3,18}$/.test(username)) return res.status(400).json({ error: 'Username must be 3–18 letters, numbers or underscores.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  try {
    const info = db.prepare('INSERT INTO users(username,password_hash) VALUES(?,?)').run(username, bcrypt.hashSync(password, 12));
    const user = { id: Number(info.lastInsertRowid), username };
    res.json({ token: tokenFor(user), user });
  } catch { res.status(409).json({ error: 'That username is already taken.' }); }
});
app.post('/api/login', (req, res) => {
  const username = String(req.body.username || '').trim();
  const row = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!row || !bcrypt.compareSync(String(req.body.password || ''), row.password_hash)) return res.status(401).json({ error: 'Incorrect username or password.' });
  const user = { id: row.id, username: row.username };
  res.json({ token: tokenFor(user), user });
});
app.get('/api/me', auth, (req, res) => res.json({ user: { id: req.user.id, username: req.user.username } }));
app.get('/api/history', auth, (req, res) => {
  const games = db.prepare('SELECT id,opponent,result,pgn,created_at FROM games WHERE user_id=? ORDER BY id DESC LIMIT 30').all(req.user.id);
  res.json({ games });
});
app.post('/api/history', auth, (req, res) => {
  const { opponent, result, pgn } = req.body;
  if (!['win','loss','draw','unfinished'].includes(result) || typeof pgn !== 'string' || pgn.length > 20000) return res.status(400).json({ error: 'Invalid game record.' });
  db.prepare('INSERT INTO games(user_id,opponent,result,pgn) VALUES(?,?,?,?)').run(req.user.id, String(opponent || 'Local player').slice(0,50), result, pgn);
  res.json({ ok: true });
});

// Stockfish runs from the npm WebAssembly package, so Render does not need a
// separately installed native Stockfish executable.
app.post('/api/engine', async (req, res) => {
  
app.post('/api/engine', (req, res) => {
  const fen = String(req.body.fen || '');

  let position;
  try {
    position = new Chess(fen);
  } catch {
    return res.status(400).json({ error: 'Invalid chess position.' });
  }

  if (position.isGameOver()) {
    return res.status(400).json({ error: 'Game is already over.' });
  }

  const requestedLevel = Number.parseInt(req.body.skillLevel, 10);
  const skillLevel = Number.isFinite(requestedLevel)
    ? Math.max(0, Math.min(20, requestedLevel))
    : 10;

  const depth = skillLevel <= 7 ? 7 : skillLevel <= 12 ? 10 : 13;

  let engine;
  let finished = false;
  let stage = 'uci';
  let outputBuffer = '';

  const timeout = setTimeout(() => {
    finish(504, { error: 'Stockfish timed out.' });
  }, 30000);

  function finish(status, data) {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);

    try {
      engine?.terminate();
    } catch (e) {
      console.error('Stockfish cleanup:', e.message);
    }

    if (!res.headersSent) {
      res.status(status).json(data);
    }
  }

  function sendSearchCommands() {
    stage = 'search';
    engine.processCommand('ucinewgame');
    engine.processCommand(`setoption name Skill Level value ${skillLevel}`);
    engine.processCommand(`position fen ${fen}`);
    engine.processCommand(`go depth ${depth}`);
  }

  try {
    engine = stockfish('lite-single', message => {
      if (finished) return;

      outputBuffer += String(message);
      const lines = outputBuffer.split(/\r?\n/);
      outputBuffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        console.log('Stockfish:', line);

        if (stage === 'uci' && line === 'uciok') {
          stage = 'ready';
          engine.processCommand('isready');
        }

        else if (stage === 'ready' && line === 'readyok') {
          sendSearchCommands();
        }

        else if (stage === 'search' && line.startsWith('bestmove ')) {
          const match = line.match(
            /^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)(?:\s|$)/
          );

          if (!match) {
            finish(422, { error: 'Stockfish returned no legal move.' });
            return;
          }

          const uciMove = match[1];

          try {
            const move = position.move({
              from: uciMove.slice(0, 2),
              to: uciMove.slice(2, 4),
              promotion: uciMove[4] || 'q'
            });

            if (!move) {
              finish(422, { error: 'Stockfish returned an illegal move.' });
              return;
            }

            finish(200, { move: uciMove });
          } catch (error) {
            finish(422, { error: 'Invalid Stockfish move.' });
          }

          return;
        }
      }
    });

    engine.processCommand('uci');

  } catch (error) {
    console.error('Stockfish startup error:', error);
    finish(503, { error: 'Could not start Stockfish.' });
  }
});

const rooms = new Map();
function roomSnapshot(room) { return { code: room.code, fen: room.game.fen(), pgn: room.game.pgn(), turn: room.game.turn(), players: { w: room.players.w?.username || 'Waiting…', b: room.players.b?.username || 'Waiting…' }, status: room.game.isGameOver() ? (room.game.isCheckmate() ? 'Checkmate' : 'Game drawn') : (room.game.isCheck() ? 'Check' : 'In progress') }; }
io.use((socket, next) => {
  try { socket.user = jwt.verify(socket.handshake.auth?.token, SECRET); next(); }
  catch { next(new Error('Sign in to use online multiplayer.')); }
});
io.on('connection', socket => {
  socket.on('room:create', (_, cb = () => {}) => {
    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    const room = { code, game: new Chess(), players: { w: { id: socket.id, username: socket.user.username }, b: null } };
    rooms.set(code, room); socket.join(code); socket.data.room = code; socket.data.color = 'w';
    cb({ ok: true, color: 'w', ...roomSnapshot(room) });
  });
  socket.on('room:join', (raw, cb = () => {}) => {
    const code = String(raw || '').trim().toUpperCase(); const room = rooms.get(code);
    if (!room) return cb({ error: 'Room not found.' });
    if (room.players.b) return cb({ error: 'This room is already full.' });
    room.players.b = { id: socket.id, username: socket.user.username }; socket.join(code); socket.data.room = code; socket.data.color = 'b';
    io.to(code).emit('room:update', roomSnapshot(room)); cb({ ok: true, color: 'b', ...roomSnapshot(room) });
  });
  socket.on('room:move', (move, cb = () => {}) => {
    const room = rooms.get(socket.data.room); if (!room) return cb({ error: 'Room no longer exists.' });
    if (room.players[socket.data.color]?.id !== socket.id || room.game.turn() !== socket.data.color) return cb({ error: 'It is not your turn.' });
    try { room.game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' }); }
    catch { return cb({ error: 'Illegal move.' }); }
    io.to(room.code).emit('room:update', roomSnapshot(room)); cb({ ok: true });
  });
  socket.on('disconnect', () => {
    const code = socket.data.room, room = rooms.get(code); if (!room) return;
    const color = socket.data.color;
    if (room.players[color]?.id === socket.id) room.players[color] = null;
    io.to(code).emit('room:update', roomSnapshot(room));
    if (!room.players.w && !room.players.b) rooms.delete(code);
  });
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
server.listen(PORT, () => console.log(`Chess Arena running at http://localhost:${PORT}`));
 