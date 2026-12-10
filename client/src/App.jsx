import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { EditorView, basicSetup } from "codemirror";
import { yCollab } from "y-codemirror.next";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

export default function App() {
  const [roomInput, setRoomInput] = useState("");
  const [room, setRoom] = useState("");
  const [count, setCount] = useState(null);
  const [status, setStatus] = useState("");
  const editorHost = useRef(null);

  useEffect(() => {
    if (!room || !editorHost.current) return;

    const socket = io("http://localhost:5001", { autoConnect: false });
    const doc = new Y.Doc();
    const sharedText = doc.getText("code");
    const awareness = new Awareness(doc);
    let editor;

    function sendLocalUpdate(update, origin) {
      if (origin !== socket && socket.connected) {
        socket.emit("document-update", update);
      }
    }

    function applyServerUpdate(data) {
      Y.applyUpdate(doc, new Uint8Array(data), socket);
    }

    doc.on("update", sendLocalUpdate);

    socket.on("connect", () => {
      setStatus("Joining room…");
      socket.emit("join-room", room);
    });

    socket.on("participant-count", setCount);

    socket.on("document-sync", (data) => {
      applyServerUpdate(data);

      if (!editor) {
        editor = new EditorView({
          doc: sharedText.toString(),
          extensions: [basicSetup, yCollab(sharedText, awareness)],
          parent: editorHost.current
        });
      } else {
        // After reconnecting, share edits made while disconnected.
        socket.emit("document-update", Y.encodeStateAsUpdate(doc));
      }

      setStatus("Connected");
    });

    socket.on("document-update", applyServerUpdate);

    socket.on("disconnect", () => {
      setCount(null);
      setStatus("Disconnected");
    });

    socket.on("connect_error", () => {
      setCount(null);
      setStatus("Could not connect. Check that the server is running.");
    });
    socket.on("room-error", (message) => {
      setStatus(message);
    });
    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      doc.off("update", sendLocalUpdate);
      editor?.destroy();
      awareness.destroy();
      doc.destroy();
    };
  }, [room]);

  function joinRoom(event) {
    event.preventDefault();
    const nextRoom = roomInput.trim();
    if (!nextRoom || nextRoom === room) return;

    setCount(null);
    setStatus("Connecting…");
    setRoom(nextRoom);
  }

  return (
    <main>
      <h1>Collaborative Code Editor</h1>

      <form onSubmit={joinRoom}>
        <label htmlFor="room-id">Room ID </label>
        <input
          id="room-id"
          value={roomInput}
          onChange={(event) => setRoomInput(event.target.value)}
          placeholder="room-101"
        />
        <button type="submit">Join room</button>
      </form>

      {room && (
        <section aria-live="polite">
          <h2>{room}</h2>
          <p>{status}</p>
          {count !== null && <p>Connected tabs: {count}</p>}
          <div ref={editorHost} />
        </section>
      )}
    </main>
  );
}