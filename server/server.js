const express = require("express");
const { createServer } = require("node:http");
const { Server } = require("socket.io");
const Y = require("yjs");
const { createAuthRouter, createSessionMiddleware } = require("./auth");
const {
    connectRoomStore,
    loadRoom,
    saveRoom,
    getRoomAccess,
    setRoomVisibility,
    addRoomMember,
    removeRoomMember
} = require("./roomStore");
const path = require("node:path");

const app = express();
const PORT = 5001;
const server = createServer(app);

const isProduction = process.env.NODE_ENV === "production";
const appUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const googleCallbackUrl = process.env.GOOGLE_CALLBACK_URL || `${appUrl}/auth/google/callback`;

app.set("trust proxy", 1);
app.use(express.json());

const sessionMiddleware = createSessionMiddleware({
    mongoUri: process.env.MONGODB_URI,
    sessionSecret: process.env.SESSION_SECRET,
    isProduction
});

app.use(sessionMiddleware);
app.use("/auth", createAuthRouter({
    appUrl,
    googleCallbackUrl,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    isProduction
}));

const io = new Server(server, {
    cors: {
        origin: isProduction ? appUrl : "http://localhost:5173",
        credentials: true
    }
});

const documents = new Map();

app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

app.get("/api/me", (req, res) => {
    res.json({ user: req.session.user || null });
});

app.post("/api/rooms/:roomId/members", async (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: "Sign in first." });

    try {
        await addRoomMember(
            `room:${req.params.roomId}`,
            req.session.user,
            { email: req.body.email, name: req.body.name }
        );
        res.json({ ok: true });
    } catch (error) {
        res.status(403).json({ error: error.message });
    }
});

app.delete("/api/rooms/:roomId/members", async (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: "Sign in first." });

    try {
        const room = `room:${req.params.roomId}`;
        await removeRoomMember(
            room,
            req.session.user,
            req.body?.email
        );
        removeRoomMemberSockets(room, req.body.email);
        res.json({ ok: true });
    } catch (error) {
        res.status(403).json({ error: error.message });
    }
});

app.patch("/api/rooms/:roomId/visibility", async (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: "Sign in first." });

    try {
        await setRoomVisibility(
            `room:${req.params.roomId}`,
            req.session.user,
            req.body.visibility
        );
        if (req.body.visibility === "private") {
            await removeUnauthorizedRoomSockets(`room:${req.params.roomId}`);
        }
        res.json({ ok: true });
    } catch (error) {
        res.status(403).json({ error: error.message });
    }
});

app.use(express.static(path.join(__dirname, "../client/dist")));

function sendCount(room) {
    const count = io.sockets.adapter.rooms.get(room)?.size ?? 0;
    io.to(room).emit("participant-count", count);
    sendRoomParticipants(room);
}

function sendRoomParticipants(room) {
    const participants = new Map();
    const socketIds = io.sockets.adapter.rooms.get(room) || [];

    for (const socketId of socketIds) {
        const roomSocket = io.sockets.sockets.get(socketId);
        const user = roomSocket?.data.user;
        if (!user?.id) continue;

        const participant = participants.get(user.id) || {
            id: user.id,
            email: user.email,
            name: user.name,
            connections: 0
        };
        participant.connections += 1;
        participants.set(user.id, participant);
    }

    for (const socketId of socketIds) {
        const roomSocket = io.sockets.sockets.get(socketId);
        if (roomSocket?.data.roomRole === "owner") {
            roomSocket.emit("room-participants", Array.from(participants.values()));
        }
    }
}

function removeRoomMemberSockets(room, email) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const socketIds = Array.from(io.sockets.adapter.rooms.get(room) || []);

    for (const socketId of socketIds) {
        const roomSocket = io.sockets.sockets.get(socketId);
        if (roomSocket?.data.user.email?.toLowerCase() !== normalizedEmail) continue;

        roomSocket.data.roomName = null;
        roomSocket.data.roomRole = null;
        roomSocket.emit("room-error", "The room owner removed your access.");
        roomSocket.leave(room);
    }

    sendCount(room);
}

async function removeUnauthorizedRoomSockets(room) {
    const socketIds = Array.from(io.sockets.adapter.rooms.get(room) || []);

    for (const socketId of socketIds) {
        const roomSocket = io.sockets.sockets.get(socketId);
        if (!roomSocket) continue;

        const access = await getRoomAccess(room, roomSocket.data.user);
        if (access.allowed) continue;

        roomSocket.data.roomName = null;
        roomSocket.data.roomRole = null;
        roomSocket.emit("room-error", access.reason);
        roomSocket.leave(room);
    }

    sendCount(room);
}

io.engine.use(sessionMiddleware);

io.use((socket, next) => {
    const user = socket.request.session?.user;
    if (!user) return next(new Error("AUTH_REQUIRED"));
    socket.data.user = user;
    next();
});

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

    socket.on("join-room", async (payload) => {
        const roomId = typeof payload === "string" ? payload : payload?.roomId;
        if (typeof roomId !== "string" || !roomId.trim()) return;

        const room = `room:${roomId.trim()}`;
        const visibility = typeof payload === "object" ? payload.visibility : "public";
        const request = ++joinRequest;

        try {
            let access = await getRoomAccess(room, socket.data.user, visibility);
            if (!access.allowed) {
                socket.emit("room-error", access.reason);
                return;
            }

            const doc = await getRoomDocument(room);

            if (!socket.connected || request !== joinRequest) return;

            access = await getRoomAccess(room, socket.data.user, visibility);
            if (!access.allowed) {
                socket.emit("room-error", access.reason);
                return;
            }

            if (currentRoom && currentRoom !== room) {
                socket.leave(currentRoom);
                socket.data.roomName = null;
                socket.data.roomRole = null;
                sendCount(currentRoom);
            }

            socket.join(room);
            currentRoom = room;
            currentDoc = doc;
            socket.data.roomName = room;
            socket.data.roomRole = access.role;

            socket.emit("document-sync", Y.encodeStateAsUpdate(doc));
            socket.emit("room-info", {
                visibility: access.visibility,
                role: access.role,
                ownerEmail: access.ownerEmail,
                members: access.members
            });
            sendCount(room);
        } catch (error) {
            console.error("Room load failed:", room, error.name);
            if (socket.connected && request === joinRequest) {
                socket.emit("room-error", "Could not load the room. Please retry.");
            }
        }
    });

    socket.on("document-update", (data) => {
        if (
            !currentDoc ||
            !currentRoom ||
            socket.data.roomName !== currentRoom ||
            !socket.data.roomRole ||
            !(data instanceof Uint8Array)
        ) {
            return;
        }

        try {
            Y.applyUpdate(currentDoc, data);
        } catch (error) {
            console.error("Invalid document update:", error.message);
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