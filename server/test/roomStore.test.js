const assert = require("node:assert/strict");
const test = require("node:test");
const mongodb = require("mongodb");

const documents = new Map();
const collection = {
    async findOne({ _id }) {
        const document = documents.get(_id);
        return document ? structuredClone(document) : null;
    },
    async updateOne({ _id }, update, options = {}) {
        let document = documents.get(_id);

        if (!document && options.upsert) {
            document = { _id };
        }
        if (!document) return;

        if (!documents.has(_id) && update.$setOnInsert) {
            Object.assign(document, update.$setOnInsert);
        }
        if (update.$set) {
            Object.assign(document, update.$set);
        }

        documents.set(_id, document);
    }
};

class MockMongoClient {
    db() {
        return { collection: () => collection };
    }

    async connect() {}
}

Object.defineProperty(mongodb, "MongoClient", {
    configurable: true,
    value: MockMongoClient
});

const {
    addRoomMember,
    getRoomAccess,
    removeRoomMember
} = require("../roomStore");

const owner = {
    id: "owner-id",
    email: "owner@example.com",
    name: "Room owner"
};
const member = {
    id: "member-id",
    email: "member@example.com",
    name: "Room member"
};

test("owner can remove a member and later restore their access by inviting them", async () => {
    const room = "room:private-test";
    documents.clear();

    await getRoomAccess(room, owner, "private");
    await addRoomMember(room, owner, member);
    assert.equal((await getRoomAccess(room, member)).allowed, true);

    await removeRoomMember(room, owner, member.email);
    assert.equal((await getRoomAccess(room, member)).allowed, false);

    await addRoomMember(room, owner, member);
    assert.equal((await getRoomAccess(room, member)).allowed, true);
});

test("removed member is blocked from a public room without blocking other users", async () => {
    const room = "room:public-test";
    const otherUser = {
        id: "other-id",
        email: "other@example.com",
        name: "Other user"
    };
    documents.clear();

    await getRoomAccess(room, owner);
    await addRoomMember(room, owner, member);
    await removeRoomMember(room, owner, member.email);

    assert.equal((await getRoomAccess(room, member)).allowed, false);
    assert.equal((await getRoomAccess(room, otherUser)).allowed, true);
});

test("owner cannot remove their own room access", async () => {
    const room = "room:owner-test";
    documents.clear();

    await getRoomAccess(room, owner);
    await assert.rejects(
        removeRoomMember(room, owner, owner.email),
        /room owner cannot be removed/
    );
});

test("legacy rooms cannot be claimed automatically by a visitor", async () => {
    const room = "room:legacy-unmapped";
    documents.clear();
    documents.set(room, { _id: room, state: Buffer.from("legacy-state") });

    const access = await getRoomAccess(room, member);

    assert.equal(access.allowed, false);
    assert.match(access.reason, /owner migration/i);
    assert.equal(documents.get(room).ownerId, undefined);
});

test("an explicitly mapped legacy owner can claim the owner ID on sign-in", async () => {
    const room = "room:legacy-mapped";
    documents.clear();
    documents.set(room, {
        _id: room,
        state: Buffer.from("legacy-state"),
        ownerEmail: owner.email,
        visibility: "private",
        members: [{ id: null, email: owner.email, name: owner.name }]
    });

    const access = await getRoomAccess(room, owner);

    assert.equal(access.allowed, true);
    assert.equal(access.role, "owner");
    assert.equal(documents.get(room).ownerId, owner.id);
});
