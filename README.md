# NULLSIGNAL — Deployment Guide

## What this is
Multiplayer 3D browser game. Dark cyberpunk city. Players are rogue data entities racing to reconnect a dying AI grid before it flatlines.

## Files
- `index.html` — The entire game frontend (Three.js 3D)
- `server.js` — Node.js + Socket.io multiplayer backend
- `package.json` — Backend dependencies

---

## Deploy the BACKEND (server.js) to Railway

1. Go to https://railway.app → New Project → Deploy from GitHub
2. Push just the backend files:
   - server.js
   - package.json
3. Railway auto-detects Node.js and runs `npm start`
4. Copy your Railway URL (e.g. `https://nullsignal-production.up.railway.app`)

### Alternative: Render.com
1. New Web Service → Connect GitHub
2. Build command: `npm install`
3. Start command: `node server.js`
4. Free tier works fine

---

## Deploy the FRONTEND (index.html) to Vercel

1. Put `index.html` in a folder
2. Run: `npx vercel --prod`
3. Or drag the folder to vercel.com

---

## Connect them

In the game title screen, paste your Railway/Render backend URL:
```
https://your-server.railway.app
```
Click "JACK IN" — you're in.

---

## Play

| Key | Action |
|-----|--------|
| WASD | Move |
| Mouse | Aim camera |
| E | Hack nearby node |
| F | Toggle wireframe mode |
| Shift | Sprint |
| ESC | Cancel hack |
| Click canvas | Lock mouse |

## Rules
- 12 nodes scattered across the city
- Hack nodes to bring them online (hold position near node, press E)
- Live nodes drain power over time — you must defend or re-hack
- STEAL nodes from other players for bonus points
- Win: 10/12 nodes live simultaneously
- Lose: Grid flatlines (timer hits 0 with < 6 nodes live)

## Solo mode
Click "play solo / offline demo" on title screen — no server needed.
