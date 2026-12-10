const express = require("express");
const { createServer } = require("node:http");
const { Server } = require("socket.io");
const Y = require("yjs");
const { connectRoomStore, loadRoom, saveRoom } = require("./roomStore");
const path = require("node:path");

const app = express();
const PORT = 5001;
const server = createServer(app);

const io = new Server(server, {
    cors: { origin: "http://localhost:5173" }
});

const documents = new Map();

app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});
app.use(express.static(path.join(__dirname, "../client/dist")));

function sendCount(room) {
    const count = io.sockets.adapter.rooms.get(room)?.size ?? 0;
    io.to(room).emit("participant-count", count);
}

function enableAutosave(room, doc) {
    let dirty = false;
    let saving = false;

    async function saveChanges() {
        if (saving) return;
        saving = true;

        try {
            while (dirty) {
                dirty = false;
                const state = Y.encodeStateAsUpdate(doc);
                await saveRoom(room, state);
            }

            console.log("Saved to MongoDB:", room);
        } catch (error) {
            dirty = true;
            console.error("Room save failed. Retrying:", room, error.name);
            setTimeout(saveChanges, 2000);
        } finally {
            saving = false;
        }
    }

    doc.on("update", () => {
        dirty = true;
        void saveChanges();
    });
}
function initializeProject(doc) {
    const files = doc.getMap("files");

    if (files.size === 0) {
        files.set("code", "Main.java");
    }
}
function getRoomDocument(room) {
    if (!documents.has(room)) {
        const loading = loadRoom(room)
            .then((doc) => {
                enableAutosave(room, doc);
                initializeProject(doc);
                return doc;
            })
            .catch((error) => {
                documents.delete(room);
                throw error;
            });

        documents.set(room, loading);
    }

    return documents.get(room);
}

io.on("connection", (socket) => {
    let currentRoom;
    let currentDoc;
    let joinRequest = 0;

    socket.on("join-room", async (roomId) => {
        if (typeof roomId !== "string" || !roomId.trim()) return;

        const room = `room:${roomId.trim()}`;
        const request = ++joinRequest;

        try {
            const doc = await getRoomDocument(room);

            if (!socket.connected || request !== joinRequest) return;

            if (currentRoom && currentRoom !== room) {
                socket.leave(currentRoom);
                sendCount(currentRoom);
            }

            socket.join(room);
            currentRoom = room;
            currentDoc = doc;

            socket.emit("document-sync", Y.encodeStateAsUpdate(doc));
            sendCount(room);
        } catch (error) {
            console.error("Room load failed:", room, error.name);
            if (socket.connected && request === joinRequest) {
                socket.emit("room-error", "Could not load the room. Please retry.");
            }
        }
    });

    socket.on("document-update", (data) => {
        if (!currentDoc || !(data instanceof Uint8Array)) return;

        try {
            Y.applyUpdate(currentDoc, data);
        } catch {
            return;
        }

        socket.to(currentRoom).emit("document-update", data);
    });

    socket.on("disconnect", () => {
        if (currentRoom) sendCount(currentRoom);
    });
});

connectRoomStore()
    .then(() => {
        server.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
        });
    })
    .catch((error) => {
        console.error("MongoDB startup connection failed:", error.name);
        process.exitCode = 1;
    });