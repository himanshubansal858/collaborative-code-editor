const express = require("express");
const { createServer } = require("node:http");
const { Server } = require("socket.io");
const Y = require("yjs");
const documents = new Map();

const app = express();
const PORT = 5001;
const server = createServer(app);

const io = new Server(server, {
    cors: { origin: "http://localhost:5173" }
});

app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

function sendCount(room) {
    const count = io.sockets.adapter.rooms.get(room)?.size ?? 0;
    io.to(room).emit("participant-count", count);
}

io.on("connection", (socket) => {
    let currentRoom;

    socket.on("join-room", (roomId) => {
        if (typeof roomId !== "string" || !roomId.trim()) return;

        const room = `room:${roomId.trim()}`;

        if (currentRoom && currentRoom !== room) {
            socket.leave(currentRoom);
            sendCount(currentRoom);
        }

        socket.join(room);
        currentRoom = room;

        if (!documents.has(room)) {
            documents.set(room, new Y.Doc());
        }

        const doc = documents.get(room);
        socket.emit("document-sync", Y.encodeStateAsUpdate(doc));
        sendCount(room);
    });
    socket.on("document-update", (data) => {
        if (!currentRoom || !(data instanceof Uint8Array)) return;

        const doc = documents.get(currentRoom);

        try {
            Y.applyUpdate(doc, data);
        } catch {
            return;
        }

        socket.to(currentRoom).emit("document-update", data);
    });
    socket.on("disconnect", () => {
        if (currentRoom) sendCount(currentRoom);
    });
});

server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});