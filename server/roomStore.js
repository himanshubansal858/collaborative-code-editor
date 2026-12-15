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

    if (saved?.state) {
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

async function getRoomAccess(roomId, user, requestedVisibility = "public") {
    if (!user) return { allowed: false, reason: "Sign in to access this room." };

    let saved = await rooms.findOne({ _id: roomId });

    if (!saved) {
        try {
            await rooms.updateOne(
                { _id: roomId },
                {
                    $setOnInsert: {
                        visibility: requestedVisibility === "private" ? "private" : "public",
                        ownerId: user.id,
                        ownerEmail: user.email,
                        members: [{
                            id: user.id,
                            email: user.email,
                            name: user.name
                        }],
                        createdAt: new Date()
                    }
                },
                { upsert: true }
            );
        } catch (error) {
            if (error.code !== 11000) throw error;
        }

        saved = await rooms.findOne({ _id: roomId });
        if (!saved) throw new Error("Could not create or load the room.");
    }

    const ownerEmail = String(saved.ownerEmail || "").toLowerCase();
    if (!saved.ownerId && !ownerEmail) {
        return {
            allowed: false,
            reason: "This room needs an owner migration before it can be opened."
        };
    }

    const members = Array.isArray(saved.members) ? saved.members : [];
    const email = String(user.email || "").toLowerCase();
    const isOwner = saved.ownerId
        ? saved.ownerId === user.id
        : ownerEmail === email;

    if (isOwner && !saved.ownerId) {
        await rooms.updateOne(
            { _id: roomId, ownerId: null, ownerEmail: saved.ownerEmail },
            { $set: { ownerId: user.id } }
        );
        saved = await rooms.findOne({ _id: roomId });
    }

    const isMember = members.some(
        (member) => member.id === user.id || String(member.email || "").toLowerCase() === email
    );
    const removedMembers = Array.isArray(saved.removedMembers) ? saved.removedMembers : [];
    const isRemoved = removedMembers.some(
        (member) => member.id === user.id || String(member.email || "").toLowerCase() === email
    );

    if (isRemoved && !isOwner) {
        return { allowed: false, reason: "The room owner removed your access." };
    }

    if (saved.visibility === "private" && !isOwner && !isMember) {
        return { allowed: false, reason: "This is a private room. Ask the owner for access." };
    }

    return {
        allowed: true,
        visibility: saved.visibility,
        role: isOwner ? "owner" : "member",
        ownerEmail: saved.ownerEmail || "",
        members
    };
}

async function setRoomVisibility(roomId, user, visibility) {
    const saved = await rooms.findOne({ _id: roomId });
    if (!saved) throw new Error("Room not found.");
    if (saved.ownerId !== user.id) throw new Error("Only the room owner can change visibility.");
    if (!["public", "private"].includes(visibility)) throw new Error("Invalid room visibility.");

    await rooms.updateOne(
        { _id: roomId },
        { $set: { visibility } }
    );
}

async function addRoomMember(roomId, user, member) {
    const saved = await rooms.findOne({ _id: roomId });
    if (!saved) throw new Error("Room not found.");
    if (saved.ownerId !== user.id) throw new Error("Only the room owner can invite members.");
    if (typeof member?.email !== "string" || !member.email.trim()) {
        throw new Error("A valid member email is required.");
    }

    const email = member.email.trim().toLowerCase();
    const members = Array.isArray(saved.members) ? saved.members : [];
    const removedMembers = Array.isArray(saved.removedMembers) ? saved.removedMembers : [];
    if (!members.some((item) => item.email?.toLowerCase() === email)) {
        members.push({
            id: member.id || null,
            email,
            name: member.name || email
        });
    }

    await rooms.updateOne(
        { _id: roomId },
        {
            $set: {
                members,
                removedMembers: removedMembers.filter(
                    (item) => String(item.email || "").toLowerCase() !== email
                )
            }
        }
    );
}

async function removeRoomMember(roomId, user, email) {
    const saved = await rooms.findOne({ _id: roomId });
    if (!saved) throw new Error("Room not found.");
    if (saved.ownerId !== user.id) throw new Error("Only the room owner can remove members.");

    if (typeof email !== "string" || !email.trim()) {
        throw new Error("A valid member email is required.");
    }

    const normalizedEmail = email.trim().toLowerCase();
    const members = Array.isArray(saved.members) ? saved.members : [];
    if (String(saved.ownerEmail || "").toLowerCase() === normalizedEmail) {
        throw new Error("The room owner cannot be removed.");
    }

    const removedMembers = Array.isArray(saved.removedMembers) ? saved.removedMembers : [];
    const removed = members.find(
        (member) => String(member.email || "").toLowerCase() === normalizedEmail
    );
    if (!removedMembers.some(
        (member) => String(member.email || "").toLowerCase() === normalizedEmail
    )) {
        removedMembers.push({
            id: removed?.id || null,
            email: normalizedEmail
        });
    }

    await rooms.updateOne(
        { _id: roomId },
        {
            $set: {
                members: members.filter(
                    (member) => String(member.email || "").toLowerCase() !== normalizedEmail
                ),
                removedMembers
            }
        }
    );
}

module.exports = {
    connectRoomStore,
    loadRoom,
    saveRoom,
    getRoomAccess,
    setRoomVisibility,
    addRoomMember,
    removeRoomMember
};