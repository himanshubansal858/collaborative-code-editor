import { useEffect, useState } from "react";
import { io } from "socket.io-client";

export default function App() {
    const [roomInput, setRoomInput] = useState("");
    const [room, setRoom] = useState("");
    const [count, setCount] = useState(null);
    const [status, setStatus] = useState("");

    useEffect(() => {
        if (!room) return;

        const socket = io("http://localhost:5001", { autoConnect: false });

        socket.on("connect", () => {
            setStatus("Joining room…");
            socket.emit("join-room", room);
        });

        socket.on("participant-count", (newCount) => {
            setCount(newCount);
            setStatus("Connected");
        });

        socket.on("disconnect", () => {
            setCount(null);
            setStatus("Disconnected");
        });

        socket.on("connect_error", () => {
            setCount(null);
            setStatus("Could not connect. Check that the server is running.");
        });

        socket.connect();
        return () => socket.disconnect();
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
                </section>
            )}
        </main>
    );
}