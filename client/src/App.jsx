import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import * as Y from "yjs";
import ProjectEditor from "./ProjectEditor";
import "./App.css";

export default function App() {
  const [roomInput, setRoomInput] = useState("");
  const [room, setRoom] = useState("");
  const [count, setCount] = useState(null);
  const [status, setStatus] = useState("");
  const [project, setProject] = useState(null);

  useEffect(() => {
    if (!room) return;

    const serverUrl = import.meta.env.DEV
      ? "http://localhost:5001"
      : window.location.origin;

    const socket = io(serverUrl, { autoConnect: false });
    const doc = new Y.Doc();
    let hasSynced = false;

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

      if (hasSynced) {
        socket.emit("document-update", Y.encodeStateAsUpdate(doc));
      } else {
        hasSynced = true;
        setProject({ room, doc });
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
      doc.destroy();
    };
  }, [room]);

  function joinRoom(event) {
    event.preventDefault();

    const nextRoom = roomInput.trim();
    if (!nextRoom || nextRoom === room) return;

    setProject(null);
    setCount(null);
    setStatus("Connecting…");
    setRoom(nextRoom);
  }

  return (
    <main className="app-shell">
      <h1>Collaborative Code Editor</h1>

      <form className="room-form" onSubmit={joinRoom}>
        <label htmlFor="room-id">Room ID</label>
        <input
          id="room-id"
          value={roomInput}
          onChange={(event) => setRoomInput(event.target.value)}
          placeholder="room-101"
        />
        <button type="submit">Join room</button>
      </form>

      {room && (
        <section className="room-panel">
          <h2>{room}</h2>
          <p role="status">{status}</p>
          {count !== null && <p>Connected tabs: {count}</p>}

          {project?.room === room && (
            <ProjectEditor key={room} doc={project.doc} />
          )}
        </section>
      )}
    </main>
  );
}