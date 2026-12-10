# Collaborative Code Editor

A real-time editor where multiple people can work on the same project. Each person can open a different file or edit the same file together. Projects are saved to MongoDB and restored when someone rejoins the room.

[Open the live editor](https://himanshu-collaborative-editor.onrender.com)

## Try it in two tabs

1. Open the live editor in two browser tabs and enter the same room ID in both.
2. Create `Utils.java` in the first tab. The file appears in the second tab, which can continue editing `Main.java`.
3. Open `Utils.java` in both tabs and type in either one. Both copies update as you edit.
4. Rename the file while the other tab has it open. Both tabs see the new name and can continue editing the same contents.

## How it works

- **React and CodeMirror** render the file list and editor. Each tab tracks its own selected file.
- **Socket.IO** groups connections by room and delivers edits to other participants in that room.
- **Yjs** merges concurrent edits. Each file has a stable ID, so changing its name preserves its contents and active editing sessions.
- **MongoDB Atlas** stores one Yjs snapshot per room. The Node.js server serializes saves for each room so an older write cannot overwrite a newer one.
- **Express** serves the built frontend and the Socket.IO backend from one Render web service.

## Benchmark

I ran two Node.js clients on my laptop against the deployed editor. After both clients joined the room, they took turns making edits. Each measurement started when one client edited its local document and ended when the other client applied that edit.

| Edits delivered | Median propagation latency | p95 propagation latency |
|---|---:|---:|
| 100/100 | 92.2 ms | 95.4 ms |

These timings measure synchronization between connected clients. Browser rendering, server startup, and database writes are outside the measurement.

To reproduce the benchmark, run these commands from the repository root:

```sh
npm ci --prefix client
node client/scripts/benchmark.mjs
```

## Run locally

Use Node.js 24 and a MongoDB connection string. Run these commands from the repository root:

```sh
npm ci --prefix client
npm ci --prefix server
npm run build --prefix client
```

Create `server/.env` with your own connection string:

```env
MONGODB_URI=your_mongodb_connection_string
```

Start the server:

```sh
cd server
node --env-file=.env server.js
```

Open `http://localhost:5001` and join a room.