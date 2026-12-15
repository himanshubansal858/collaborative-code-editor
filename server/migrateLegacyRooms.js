const fs = require("node:fs");
const path = require("node:path");
const { MongoClient } = require("mongodb");

function readMappings(filePath) {
    const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (
        !config ||
        typeof config !== "object" ||
        Array.isArray(config) ||
        !config.rooms ||
        typeof config.rooms !== "object" ||
        Array.isArray(config.rooms)
    ) {
        throw new Error('Mapping file must contain a "rooms" object.');
    }

    const seenRoomKeys = new Set();
    return Object.entries(config.rooms).map(([roomId, mapping]) => {
        if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
            throw new Error(`Room "${roomId}" mapping must be an object.`);
        }

        const ownerEmail = normalizeEmail(mapping.ownerEmail);
        const normalizedRoomId = roomId.trim().replace(/^room:/, "").trim();
        if (!normalizedRoomId) throw new Error("Room IDs cannot be empty.");
        if (seenRoomKeys.has(normalizedRoomId)) {
            throw new Error(`Room "${roomId}" is listed more than once.`);
        }
        seenRoomKeys.add(normalizedRoomId);
        if (!ownerEmail) throw new Error(`Room "${roomId}" needs a valid ownerEmail.`);
        if (!["public", "private"].includes(mapping.visibility)) {
            throw new Error(`Room "${roomId}" must specify public or private visibility.`);
        }

        const memberEmails = mapping.members === undefined ? [] : mapping.members;
        if (!Array.isArray(memberEmails)) {
            throw new Error(`Room "${roomId}" members must be an array of email addresses.`);
        }

        const emails = [...new Set([ownerEmail, ...memberEmails.map(normalizeEmail)])];
        if (emails.some((email) => !email)) {
            throw new Error(`Room "${roomId}" contains an invalid member email.`);
        }

        return {
            roomKey: `room:${normalizedRoomId}`,
            ownerEmail,
            visibility: mapping.visibility,
            members: emails.map((email) => ({
                id: null,
                email,
                name: email
            }))
        };
    });
}

function normalizeEmail(value) {
    if (typeof value !== "string") return "";
    const email = value.trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

async function migrateRoom(collection, mapping) {
    const result = await collection.updateOne(
        {
            _id: mapping.roomKey,
            state: { $exists: true },
            ownerId: { $exists: false },
            ownerEmail: { $exists: false }
        },
        {
            $set: {
                ownerEmail: mapping.ownerEmail,
                visibility: mapping.visibility,
                members: mapping.members,
                migratedAt: new Date()
            }
        }
    );

    if (result.matchedCount === 1) return "migrated";

    const existing = await collection.findOne({ _id: mapping.roomKey });
    if (!existing) throw new Error(`Room "${mapping.roomKey}" was not found.`);
    if (
        String(existing.ownerEmail || "").toLowerCase() === mapping.ownerEmail &&
        existing.visibility === mapping.visibility &&
        Array.isArray(existing.members) &&
        sameEmails(
            existing.members.map((member) => member.email),
            mapping.members.map((member) => member.email)
        )
    ) {
        return "already migrated";
    }

    throw new Error(
        `Room "${mapping.roomKey}" is not an unmigrated legacy room; refusing to overwrite its owner.`
    );
}

function sameEmails(left, right) {
    const normalize = (emails) => emails
        .map((email) => String(email || "").toLowerCase())
        .sort();
    return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

async function main() {
    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required.");

    const mappingPath = path.resolve(
        process.argv[2] || path.join(__dirname, "legacy-room-owners.json")
    );
    const mappings = readMappings(mappingPath);
    if (mappings.length === 0) throw new Error("No room mappings were provided.");

    const client = new MongoClient(process.env.MONGODB_URI);
    try {
        await client.connect();
        const rooms = client.db("collaborative_editor").collection("rooms");

        for (const mapping of mappings) {
            const result = await migrateRoom(rooms, mapping);
            console.log(`${result}: ${mapping.roomKey}`);
        }
    } finally {
        await client.close();
    }
}

if (require.main === module) {
    main().catch((error) => {
        console.error("Legacy room migration failed:", error.message);
        process.exitCode = 1;
    });
}

module.exports = { migrateRoom, readMappings };
