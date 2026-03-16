// ═══════════════════════════════════════════════
//  NULLSIGNAL — Multiplayer Backend
//  Node.js + Socket.io
//  Deploy: Railway / Render / any Node host
// ═══════════════════════════════════════════════

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 10000,
  pingInterval: 5000,
});

const PORT = process.env.PORT || 3001;

// ── GAME STATE ──
const NODES_COUNT = 12;
const GRID_SIZE = 80;
const FLATLINE_TIME = 300; // seconds until grid dies
const TICK_RATE = 30; // ms

let gameState = {
  phase: 'lobby',      // lobby | playing | flatline | victory
  flatlineTimer: FLATLINE_TIME,
  gridHealth: 100,
  nodes: [],
  players: {},
  scores: {},
  chatLog: [],
  round: 1,
};

// Node positions (fixed, deterministic layout)
function generateNodes() {
  const positions = [
    { x: -30, z: -30 }, { x: 0,   z: -35 }, { x: 30,  z: -30 },
    { x: -35, z:   0 }, { x: 0,   z:   0 }, { x: 35,  z:   0 },
    { x: -30, z:  30 }, { x: 0,   z:  32 }, { x: 30,  z:  30 },
    { x: -15, z: -15 }, { x: 15,  z: -15 }, { x: 0,   z:  15 },
  ];
  return positions.map((p, i) => ({
    id: i,
    x: p.x, z: p.z, y: 0,
    status: 'dead',       // dead | contested | live
    ownerId: null,
    ownerColor: null,
    hackProgress: 0,      // 0-100
    hackerId: null,
    powerLevel: 0,        // 0-100, drains over time when live
    connections: getNodeConnections(i),
    type: i === 4 ? 'core' : (i % 3 === 0 ? 'relay' : 'terminal'),
  }));
}

function getNodeConnections(id) {
  // Adjacency map for the grid layout
  const adj = {
    0:[1,3,9], 1:[0,2,4,10], 2:[1,5,10],
    3:[0,4,6], 4:[1,3,5,7,9,10,11], 5:[2,4,8],
    6:[3,7], 7:[4,6,8,11], 8:[5,7],
    9:[0,4,10], 10:[1,2,4,9], 11:[4,7],
  };
  return adj[id] || [];
}

function resetGame() {
  gameState.nodes = generateNodes();
  gameState.flatlineTimer = FLATLINE_TIME;
  gameState.gridHealth = 100;
  gameState.phase = 'playing';
  // Randomize 3 nodes as 'live' at start
  [0, 5, 8].forEach(i => {
    gameState.nodes[i].status = 'live';
    gameState.nodes[i].powerLevel = 60;
  });
}

// ── TICK LOOP ──
setInterval(() => {
  if (gameState.phase !== 'playing') return;

  const dt = TICK_RATE / 1000;
  gameState.flatlineTimer = Math.max(0, gameState.flatlineTimer - dt);

  // Drain live nodes over time
  let liveCount = 0;
  gameState.nodes.forEach(node => {
    if (node.status === 'live') {
      liveCount++;
      node.powerLevel = Math.max(0, node.powerLevel - dt * 2.5);
      if (node.powerLevel <= 0) {
        node.status = 'dead';
        node.ownerId = null;
        node.powerLevel = 0;
        // Emit node death
        io.emit('node:died', { nodeId: node.id });
      }
    }
    // Progress hacking
    if (node.hackerId && node.hackProgress < 100) {
      node.hackProgress = Math.min(100, node.hackProgress + dt * 18);
      if (node.hackProgress >= 100) {
        const hacker = gameState.players[node.hackerId];
        if (hacker) {
          const prevOwner = node.ownerId;
          node.status = 'live';
          node.ownerId = node.hackerId;
          node.ownerColor = hacker.color;
          node.powerLevel = 100;
          node.hackProgress = 100;
          node.hackerId = null;
          // Score
          gameState.scores[node.hackerId] = (gameState.scores[node.hackerId] || 0) + 
            (prevOwner && prevOwner !== node.hackerId ? 150 : 100);
          io.emit('node:captured', {
            nodeId: node.id,
            playerId: node.ownerId,
            color: node.ownerColor,
            stolen: !!prevOwner && prevOwner !== node.ownerId,
          });
        }
      }
    }
  });

  // Grid health = % of nodes live
  gameState.gridHealth = Math.round((liveCount / NODES_COUNT) * 100);

  // Check win/lose
  if (gameState.flatlineTimer <= 0) {
    if (liveCount < 6) {
      gameState.phase = 'flatline';
      io.emit('game:flatline', { scores: gameState.scores });
    }
  }
  if (liveCount >= 10) {
    gameState.phase = 'victory';
    io.emit('game:victory', { scores: gameState.scores });
  }

  // Broadcast condensed state every tick
  io.emit('game:tick', {
    flatlineTimer: gameState.flatlineTimer,
    gridHealth: gameState.gridHealth,
    nodes: gameState.nodes.map(n => ({
      id: n.id, status: n.status, ownerId: n.ownerId,
      ownerColor: n.ownerColor, powerLevel: n.powerLevel,
      hackProgress: n.hackProgress, hackerId: n.hackerId,
    })),
    players: Object.values(gameState.players).map(p => ({
      id: p.id, x: p.x, y: p.y, z: p.z,
      color: p.color, name: p.name,
      isHacking: p.isHacking, score: gameState.scores[p.id] || 0,
    })),
    scores: gameState.scores,
    phase: gameState.phase,
  });
}, TICK_RATE);

// ── SOCKET EVENTS ──
const COLORS = ['#00ffaa','#ff3366','#ffcc00','#00ccff','#ff6600','#cc44ff','#44ff44','#ff44aa'];
let colorIndex = 0;

io.on('connection', (socket) => {
  console.log(`[+] Player connected: ${socket.id}`);

  // Assign player
  const color = COLORS[colorIndex % COLORS.length];
  colorIndex++;
  const playerName = `AGENT_${socket.id.slice(0,4).toUpperCase()}`;

  gameState.players[socket.id] = {
    id: socket.id,
    name: playerName,
    color,
    x: (Math.random() - 0.5) * 20,
    y: 0,
    z: (Math.random() - 0.5) * 20,
    isHacking: false,
    hackingNodeId: null,
  };
  gameState.scores[socket.id] = 0;

  // Send initial state
  socket.emit('game:init', {
    playerId: socket.id,
    playerName,
    playerColor: color,
    nodes: gameState.nodes,
    phase: gameState.phase,
    players: gameState.players,
    scores: gameState.scores,
    flatlineTimer: gameState.flatlineTimer,
    gridHealth: gameState.gridHealth,
  });

  // Start game if first player
  if (Object.keys(gameState.players).length === 1 && gameState.phase === 'lobby') {
    resetGame();
    io.emit('game:start', { message: 'Grid initializing...' });
  }

  // Broadcast join
  io.emit('player:joined', { id: socket.id, name: playerName, color });
  broadcastChat(`SYSTEM`, `${playerName} has jacked in.`);

  // Player movement
  socket.on('player:move', (data) => {
    const p = gameState.players[socket.id];
    if (!p) return;
    p.x = data.x; p.y = data.y; p.z = data.z;
  });

  // Start hacking a node
  socket.on('node:hack', (data) => {
    if (gameState.phase !== 'playing') return;
    const node = gameState.nodes[data.nodeId];
    const player = gameState.players[socket.id];
    if (!node || !player) return;

    // Check range
    const dx = player.x - node.x, dz = player.z - node.z;
    if (Math.sqrt(dx*dx + dz*dz) > 8) {
      socket.emit('hack:fail', { reason: 'Too far from node' });
      return;
    }
    // Can't hack your own fully-powered node
    if (node.ownerId === socket.id && node.powerLevel > 50) {
      socket.emit('hack:fail', { reason: 'Node already yours' });
      return;
    }

    // Interrupt any previous hack
    if (player.hackingNodeId !== null) {
      const prev = gameState.nodes[player.hackingNodeId];
      if (prev && prev.hackerId === socket.id) {
        prev.hackerId = null;
        prev.hackProgress = 0;
      }
    }

    node.hackerId = socket.id;
    node.hackProgress = 0;
    node.status = 'contested';
    player.isHacking = true;
    player.hackingNodeId = data.nodeId;
    io.emit('node:hacking', { nodeId: data.nodeId, playerId: socket.id, color: player.color });
  });

  // Cancel hack
  socket.on('node:cancel', () => {
    const player = gameState.players[socket.id];
    if (!player || player.hackingNodeId === null) return;
    const node = gameState.nodes[player.hackingNodeId];
    if (node && node.hackerId === socket.id) {
      node.hackerId = null;
      node.hackProgress = 0;
      if (node.ownerId === null) node.status = 'dead';
    }
    player.isHacking = false;
    player.hackingNodeId = null;
  });

  // Chat
  socket.on('chat', (msg) => {
    const player = gameState.players[socket.id];
    if (!player) return;
    const text = String(msg).slice(0, 80);
    broadcastChat(player.name, text, player.color);
  });

  // Disconnect
  socket.on('disconnect', () => {
    console.log(`[-] Player disconnected: ${socket.id}`);
    const player = gameState.players[socket.id];
    if (player) {
      // Cancel any active hack
      if (player.hackingNodeId !== null) {
        const node = gameState.nodes[player.hackingNodeId];
        if (node && node.hackerId === socket.id) {
          node.hackerId = null;
          node.hackProgress = 0;
          if (!node.ownerId) node.status = 'dead';
        }
      }
      broadcastChat('SYSTEM', `${player.name} disconnected.`);
      delete gameState.players[socket.id];
      delete gameState.scores[socket.id];
    }
    io.emit('player:left', { id: socket.id });
    // Reset if no players
    if (Object.keys(gameState.players).length === 0) {
      resetGame();
      gameState.phase = 'lobby';
    }
  });

  // Restart vote
  socket.on('game:restart', () => {
    resetGame();
    io.emit('game:start', { message: 'Grid rebooting...' });
    broadcastChat('SYSTEM', 'Grid rebooted. New round starting.');
  });
});

function broadcastChat(name, msg, color = '#888') {
  const entry = { name, msg, color, ts: Date.now() };
  gameState.chatLog.push(entry);
  if (gameState.chatLog.length > 50) gameState.chatLog.shift();
  io.emit('chat', entry);
}

// Health check
app.get('/', (req, res) => res.json({ status: 'NULLSIGNAL server online', players: Object.keys(gameState.players).length, phase: gameState.phase }));

server.listen(PORT, () => console.log(`NULLSIGNAL server running on :${PORT}`));
