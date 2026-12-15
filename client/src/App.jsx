import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import * as Y from "yjs";
import AuthPanel from "./AuthPanel";
import ProjectEditor from "./ProjectEditor";
import { loadCurrentUser, signOut } from "./authApi";
import "./App.css";

export default function App() {
  const [roomInput, setRoomInput] = useState("");
  const [room, setRoom] = useState("");
  const [count, setCount] = useState(null);
  const [status, setStatus] = useState("");
  const [project, setProject] = useState(null);
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [roomInfo, setRoomInfo] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [roomMessage, setRoomMessage] = useState("");

  useEffect(() => {
    let active = true;

    loadCurrentUser()
      .then((currentUser) => {
        if (active) setUser(currentUser);
      })
      .catch((error) => {
        if (active) setAuthError(error.message);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!room) return;

    const serverUrl = import.meta.env.DEV
      ? "http://localhost:5001"
      : window.location.origin;

    const socket = io(serverUrl, { autoConnect: false, withCredentials: true });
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
    socket.on("room-info", setRoomInfo);
    socket.on("room-participants", setParticipants);

    socket.on("disconnect", () => {
      setCount(null);
      setStatus("Disconnected");
    });

    socket.on("connect_error", () => {
      setCount(null);
      setStatus("Could not connect. Sign in again if your session expired.");
    });

    socket.on("room-error", (message) => {
      setRoomMessage(message);
      setProject(null);
      setCount(null);
      setRoomInfo(null);
      setParticipants([]);
      setRoom("");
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
    setRoomInfo(null);
    setParticipants([]);
    setRoomMessage("");
    setStatus("Connecting…");
    setRoom(nextRoom);
  }

  async function logout() {
    try {
      await signOut();
      setUser(null);
      setRoom("");
      setProject(null);
      setRoomInfo(null);
      setAuthError("");
    } catch (error) {
      setAuthError(error.message);
    }
  }

  async function changeVisibility(nextVisibility) {
    if (!room) return;

    const response = await fetch(`/api/rooms/${encodeURIComponent(room)}/visibility`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visibility: nextVisibility })
    });

    if (response.ok) {
      setRoomInfo((current) => ({ ...current, visibility: nextVisibility }));
      setRoomMessage(`Room access changed to ${nextVisibility}.`);
    } else {
      const data = await response.json();
      setRoomMessage(data.error || "Could not change room visibility.");
    }
  }

  async function inviteMember(event) {
    event.preventDefault();

    const email = inviteEmail.trim().toLowerCase();
    if (!email || !room) return;

    const response = await fetch(`/api/rooms/${encodeURIComponent(room)}/members`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email })
    });

    if (response.ok) {
      setInviteEmail("");
      setRoomInfo((current) => ({
        ...current,
        members: current?.members.some(
          (member) => member.email?.toLowerCase() === email
        )
          ? current.members
          : [...(current?.members || []), { id: null, email, name: email }]
      }));
      setRoomMessage(`${email} has been invited.`);
    } else {
      const data = await response.json();
      setRoomMessage(data.error || "Could not invite member.");
    }
  }

  async function removeMember(email) {
    if (!room) return;

    try {
      const response = await fetch(`/api/rooms/${encodeURIComponent(room)}/members`, {
        method: "DELETE",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email })
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Could not remove member.");
      }

      setRoomInfo((current) => ({
        ...current,
        members: current.members.filter(
          (member) => member.email?.toLowerCase() !== email.toLowerCase()
        )
      }));
      setParticipants((current) =>
        current.filter(
          (participant) => participant.email?.toLowerCase() !== email.toLowerCase()
        )
      );
      setRoomMessage(`${email} has been removed and their access revoked.`);
    } catch (error) {
      setRoomMessage(error.message || "Could not remove member.");
    }
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <a className="brand" href="/" aria-label="Collaborative Code Editor home">
          <span className="brand-mark" aria-hidden="true">c</span>
          <span className="brand-copy">
            <strong>Commonroom</strong>
            <small>Shared code workspace</small>
          </span>
        </a>
        <AuthPanel user={user} loading={authLoading} onSignOut={logout} />
      </header>

      <section className="intro">
        <div>
          <p className="eyebrow">A workspace for making things together</p>
          <h1>Good ideas are better <em>shared.</em></h1>
          <p className="intro-copy">
            Open a room, invite your people, and work on the same files in real time.
          </p>
        </div>
        <div className="intro-note">
          <span className="live-dot" aria-hidden="true" />
          <div>
            <strong>In sync, as you type</strong>
            <span>Changes travel between everyone in the room.</span>
          </div>
        </div>
      </section>

      {authError && <p className="notice notice--error" role="alert">{authError}</p>}

      {user && (
        <section className="room-entry" aria-labelledby="room-entry-title">
          <div className="room-entry-copy">
            <p className="eyebrow">Start where you left off</p>
            <h2 id="room-entry-title">Open a workspace</h2>
            <p>Use a room name you know, or choose a new one to get started.</p>
          </div>
          <form className="room-form" onSubmit={joinRoom}>
            <label className="form-field" htmlFor="room-id">
              <span>Room name</span>
              <input
                id="room-id"
                value={roomInput}
                onChange={(event) => setRoomInput(event.target.value)}
                placeholder="e.g. weekend-project"
                autoComplete="off"
              />
            </label>
            <button className="button button--primary" type="submit" disabled={!roomInput.trim()}>
              Open room <span aria-hidden="true">→</span>
            </button>
          </form>
          <p className="room-entry-hint">
            New rooms are public by default. Owners can switch to invite-only access in room settings.
          </p>
        </section>
      )}

      {roomMessage && <p className="notice" role="status">{roomMessage}</p>}

      {room && (
        <section className="room-panel" aria-label="Current workspace">
          <header className="room-panel-header">
            <div className="room-heading">
              <p className="eyebrow">Your shared workspace</p>
              <h2>{room}</h2>
            </div>
            <div className="room-meta">
              <span className={`connection-status ${status === "Connected" ? "is-connected" : ""}`}>
                <span className="status-dot" aria-hidden="true" />
                <span role="status">{status || "Waiting to connect"}</span>
              </span>
              {count !== null && (
                <span className="participant-count">
                  {count} {count === 1 ? "connection" : "connections"}
                </span>
              )}
            </div>
            {roomInfo && (
              <div className="room-tools">
                <span className="access-badge">
                  {roomInfo.visibility === "private" ? "Private" : "Public"} · {roomInfo.role}
                </span>
                {roomInfo.role === "owner" && (
                  <details className="room-settings">
                    <summary>Room settings</summary>
                    <div className="settings-panel">
                      <label className="form-field" htmlFor="owner-room-visibility">
                        <span>Who can join?</span>
                        <select
                          id="owner-room-visibility"
                          value={roomInfo.visibility}
                          onChange={(event) => changeVisibility(event.target.value)}
                        >
                          <option value="public">Anyone signed in</option>
                          <option value="private">Invited people only</option>
                        </select>
                      </label>
                      <form className="invite-form" onSubmit={inviteMember}>
                        <label className="form-field" htmlFor="invite-email">
                          <span>Invite someone by email</span>
                          <input
                            id="invite-email"
                            type="email"
                            value={inviteEmail}
                            onChange={(event) => setInviteEmail(event.target.value)}
                            placeholder="person@example.com"
                            required
                          />
                        </label>
                        <button className="button button--secondary" type="submit">Send invite</button>
                      </form>
                      {participants.length > 0 && (
                        <section className="participant-section">
                          <h3>Here now</h3>
                          <ul className="member-list" aria-label="People currently in the room">
                            {participants.map((participant) => {
                              const isOwner =
                                participant.id === user.id ||
                                participant.email?.toLowerCase() === user.email?.toLowerCase();
                              return (
                                <li key={participant.id}>
                                  <span className="member-identity">
                                    <strong>{participant.name || participant.email}</strong>
                                    <small>
                                      {participant.email}
                                      {participant.connections > 1 &&
                                        ` · ${participant.connections} connections`}
                                      {isOwner && " · Owner"}
                                    </small>
                                  </span>
                                  {!isOwner && (
                                    <button
                                      className="member-remove"
                                      type="button"
                                      onClick={() => removeMember(participant.email)}
                                      aria-label={`Remove ${participant.name || participant.email} from this room`}
                                    >
                                      Remove
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      )}
                      {roomInfo.members.some(
                        (member) => member.email?.toLowerCase() !== user.email?.toLowerCase()
                      ) && (
                        <section className="participant-section">
                          <h3>Invited people</h3>
                          <ul className="member-list" aria-label="Invited people">
                            {roomInfo.members
                              .filter((member) => {
                                const isOwner =
                                  member.email?.toLowerCase() === user.email?.toLowerCase();
                                const isOnline = participants.some(
                                  (participant) =>
                                    participant.email?.toLowerCase() === member.email?.toLowerCase()
                                );
                                return !isOwner && !isOnline;
                              })
                              .map((member) => (
                                <li key={member.email}>
                                  <span className="member-identity">
                                    <strong>{member.email}</strong>
                                    <small>Invited</small>
                                  </span>
                                  <button
                                    className="member-remove"
                                    type="button"
                                    onClick={() => removeMember(member.email)}
                                    aria-label={`Remove ${member.email} from this room`}
                                  >
                                    Remove
                                  </button>
                                </li>
                              ))}
                          </ul>
                        </section>
                      )}
                    </div>
                  </details>
                )}
              </div>
            )}
          </header>

          {project?.room === room && (
            <ProjectEditor key={room} doc={project.doc} />
          )}
        </section>
      )}
    </main>
  );
}