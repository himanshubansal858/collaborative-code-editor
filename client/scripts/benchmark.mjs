import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { io } from "socket.io-client";
import * as Y from "yjs";

const serverUrl =
  process.argv[2] || "https://himanshu-collaborative-editor.onrender.com";

const roomId = `benchmark-${randomUUID()}`;
const clients = [];

// Each client has its own socket and its own copy of the room document.
async function joinRoom() {
  const doc = new Y.Doc();
  const socket = io(serverUrl, {
    autoConnect: false,
    forceNew: true,
    reconnection: false,
    transports: ["websocket"],
    timeout: 90000,
    extraHeaders: process.env.BENCHMARK_COOKIE
      ? { cookie: process.env.BENCHMARK_COOKIE }
      : {},
  });

  clients.push({ socket, doc });

  socket.on("document-update", (bytes) => {
    Y.applyUpdate(doc, new Uint8Array(bytes));
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for the initial room document."));
    }, 90000);

    function fail(error) {
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    }

    socket.once("connect_error", fail);
    socket.once("room-error", fail);
    socket.once("connect", () => socket.emit("join-room", roomId));

    socket.once("document-sync", (bytes) => {
      clearTimeout(timer);
      Y.applyUpdate(doc, new Uint8Array(bytes));
      resolve();
    });

    socket.connect();
  });

  return { socket, doc };
}

// Capture the bytes for one local edit so the test controls when it is sent.
function captureEdit(doc, change) {
  let update;
  doc.once("update", (bytes) => {
    update = bytes;
  });
  doc.transact(change);
  assert.ok(update, "Expected the edit to change the document.");
  return update;
}

// Register before sending so a fast update cannot be missed.
function waitForChange(sharedType) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sharedType.unobserve(onChange);
      reject(new Error("Timed out waiting for the other client to update."));
    }, 30000);

    function onChange() {
      clearTimeout(timer);
      sharedType.unobserve(onChange);
      resolve();
    }

    sharedType.observe(onChange);
  });
}

async function measureLatency(a, b) {
  const samples = [];
  const expected = new Map();

  for (let i = 0; i < 100; i++) {
    const [sender, receiver] = i % 2 === 0 ? [a, b] : [b, a];
    const key = i % 3 === 0 ? "benchmark-text" : "code";
    const source = sender.doc.getText(key);
    const target = receiver.doc.getText(key);
    const token = `[${i}]`;

    expected.set(key, (expected.get(key) || "") + token);
    const received = waitForChange(target);

    const start = performance.now();
    const update = captureEdit(sender.doc, () => {
      source.insert(source.length, token);
    });
    sender.socket.emit("document-update", update);
    await received;
    samples.push(performance.now() - start);

    assert.equal(target.toString(), expected.get(key));
  }

  samples.sort((x, y) => x - y);
  const median = (samples[49] + samples[50]) / 2;
  const p95 = samples[94];

  console.log("PASS: 100/100 sequential edits delivered.");
  console.log(`Median: ${median.toFixed(1)} ms | p95: ${p95.toFixed(1)} ms`);
}

async function testConcurrentEdits(a, b) {
  const left = a.doc.getText("code");
  const right = b.doc.getText("code");
  const tokens = [];

  for (let i = 0; i < 10; i++) {
    const first = `<A${i}>`;
    const second = `<B${i}>`;
    tokens.push(first, second);

    // Both edit position 0 before either client receives the other's edit.
    const updateA = captureEdit(a.doc, () => left.insert(0, first));
    const updateB = captureEdit(b.doc, () => right.insert(0, second));

    const received = Promise.all([
      waitForChange(left),
      waitForChange(right),
    ]);

    a.socket.emit("document-update", updateA);
    b.socket.emit("document-update", updateB);
    await received;

    assert.equal(left.toString(), right.toString());
    for (const token of tokens) {
      assert.ok(left.toString().includes(token), `Missing ${token}`);
    }
  }

  console.log("PASS: 10/10 concurrent edit pairs converged; all 20 inserts retained.");
}

async function testLateJoin(a, b) {
  const renamed = waitForChange(b.doc.getMap("files"));
  const update = captureEdit(a.doc, () => {
    a.doc.getMap("files").set("code", "Renamed.java");
  });
  a.socket.emit("document-update", update);
  await renamed;

  const late = await joinRoom();
  assert.equal(late.doc.getMap("files").get("code"), "Renamed.java");

  for (const key of ["code", "benchmark-text"]) {
    assert.equal(late.doc.getText(key).toString(), a.doc.getText(key).toString());
  }

  console.log("PASS: A late-joining client received the text and renamed file.");
}

try {
  console.log(`Connecting to ${serverUrl}`);
  console.log(`Test room: ${roomId}`);

  const [a, b] = await Promise.all([joinRoom(), joinRoom()]);
  console.log("Two clients connected. Starting benchmark…");

  await measureLatency(a, b);
  await testConcurrentEdits(a, b);
  await testLateJoin(a, b);
} catch (error) {
  console.error("FAIL:", error.message);
  process.exitCode = 1;
} finally {
  for (const { socket, doc } of clients) {
    socket.disconnect();
    doc.destroy();
  }
}