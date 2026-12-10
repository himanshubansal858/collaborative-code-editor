const { MongoClient } = require("mongodb");
const Y = require("yjs");

const client = new MongoClient(process.env.MONGODB_URI);
const rooms = client.db("collaborative_editor").collection("rooms");

async function connectRoomStore() {
    await client.connect();
}

async function loadRoom(roomId) {
    const saved = await rooms.findOne(
        { _id: roomId },
        { promoteBuffers: true }
    );

    const doc = new Y.Doc();

    if (saved) {
        Y.applyUpdate(doc, saved.state);
    }

    return doc;
}

async function saveRoom(roomId, state) {
    await rooms.updateOne(
        { _id: roomId },
        { $set: { state: Buffer.from(state) } },
        { upsert: true }
    );
}

module.exports = { connectRoomStore, loadRoom, saveRoom };