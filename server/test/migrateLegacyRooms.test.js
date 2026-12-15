const assert = require("node:assert/strict");
const test = require("node:test");
const { migrateRoom } = require("../migrateLegacyRooms");

function createCollection(initialDocument) {
    const document = structuredClone(initialDocument);

    return {
        document,
        async updateOne(filter, update) {
            const matches = document._id === filter._id &&
                Boolean(document.state) === filter.state.$exists &&
                Boolean(document.ownerId) === filter.ownerId.$exists &&
                Boolean(document.ownerEmail) === filter.ownerEmail.$exists;

            if (!matches) return { matchedCount: 0 };
            Object.assign(document, update.$set);
            return { matchedCount: 1 };
        },
        async findOne() {
            return structuredClone(document);
        }
    };
}

const mapping = {
    roomKey: "room:legacy",
    ownerEmail: "owner@example.com",
    visibility: "private",
    members: [
        { id: null, email: "owner@example.com", name: "owner@example.com" },
        { id: null, email: "member@example.com", name: "member@example.com" }
    ]
};

test("migration assigns an explicit owner without changing saved document state", async () => {
    const collection = createCollection({
        _id: mapping.roomKey,
        state: Buffer.from("legacy-state")
    });

    assert.equal(await migrateRoom(collection, mapping), "migrated");
    assert.equal(collection.document.ownerEmail, mapping.ownerEmail);
    assert.equal(collection.document.visibility, "private");
    assert.equal(Buffer.from(collection.document.state).toString(), "legacy-state");
});

test("migration refuses to overwrite an existing owner", async () => {
    const collection = createCollection({
        _id: mapping.roomKey,
        state: Buffer.from("legacy-state"),
        ownerId: "existing-owner",
        ownerEmail: "existing@example.com",
        visibility: "public"
    });

    await assert.rejects(
        migrateRoom(collection, mapping),
        /refusing to overwrite its owner/
    );
    assert.equal(collection.document.ownerEmail, "existing@example.com");
});
