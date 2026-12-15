# Collaborative Code Editor

A real-time editor where multiple people can work on the same project. Each person can open a different file or edit the same file together. Projects are saved to MongoDB and restored when someone rejoins the room.

[Open the live editor](https://himanshu-collaborative-editor.onrender.com)

## Try it in two tabs

1. Open the live editor in two browser tabs and enter the same room ID in both.
2. Create `Utils.java` in the first tab. The file appears in the second tab, which can continue editing `Main.java`.
3. Open `Utils.java` in both tabs and type in either one. Both copies update as you edit.
4. Rename the file while the other tab has it open. Both tabs see the new name and can continue editing the same contents.

## How it works

- **React and CodeMirror** render the file list and editor. Each tab tracks its own selected file.
- **Socket.IO** groups connections by room and delivers edits to other participants in that room.
- **Yjs** merges concurrent edits. Each file has a stable ID, so changing its name preserves its contents and active editing sessions.
- **MongoDB Atlas** stores one Yjs snapshot per room. The Node.js server serializes saves for each room so an older write cannot overwrite a newer one.
- **Express** serves the built frontend and the Socket.IO backend from one Render web service.

## Benchmark

I ran two Node.js clients on my laptop against the deployed editor. After both clients joined the room, they took turns making edits. Each measurement started when one client edited its local document and ended when the other client applied that edit.

| Edits delivered | Median propagation latency | p95 propagation latency |
|---|---:|---:|
| 100/100 | 92.2 ms | 95.4 ms |

These timings measure synchronization between connected clients. Browser rendering, server startup, and database writes are outside the measurement.

To reproduce the benchmark, run these commands from the repository root:

```sh
npm ci --prefix client
```

The benchmark connects as a signed-in user. Sign in to the deployed editor and copy the `editor.sid` cookie from your browser's developer tools. In PowerShell, set it for the benchmark process and run:

```powershell
$env:BENCHMARK_COOKIE = Read-Host "Paste the editor.sid cookie as name=value"
node client/scripts/benchmark.mjs
Remove-Item Env:\BENCHMARK_COOKIE
```

Treat the cookie as a password: do not commit it, share it, or include it in screenshots or logs.

## Run locally

Use Node.js 24 or newer and a MongoDB connection string. Run these commands from the repository root:

```sh
npm ci --prefix client
npm ci --prefix server
npm run build --prefix client
```

1. Create a Google OAuth 2.0 Web application in Google Cloud Console.
2. Add this authorized redirect URI:

   ```text
   http://localhost:5001/auth/google/callback
   ```

3. Create `server/.env` with your own values:

   ```env
   MONGODB_URI=your_mongodb_connection_string
   GOOGLE_CLIENT_ID=your_google_client_id
   GOOGLE_CLIENT_SECRET=your_google_client_secret
   SESSION_SECRET=generate-a-long-random-secret
   APP_URL=http://localhost:5001
   GOOGLE_CALLBACK_URL=http://localhost:5001/auth/google/callback
   ```

   Generate `SESSION_SECRET` locally with Node.js:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

4. Start the server from the `server` directory:

   ```powershell
   cd server
   node --env-file=.env server.js
   ```

5. Open `http://localhost:5001` and sign in with Google. The `.env` file is ignored by Git; do not commit credentials.

## Google authentication and room authorization

- Google OAuth sessions are stored in MongoDB and shared with Socket.IO.
- Users must sign in before opening or editing a room.

- The first person to create a room becomes its owner.
- New rooms are public by default; the owner can make a room private in its settings.
- Public rooms are available to signed-in users unless the owner has removed their access.
- Private rooms are visible only to the owner and invited Google-email addresses.
- Only the room owner can change visibility, invite members, or remove members. Owners can see and remove people currently connected as well as manage offline invitees. Removing someone revokes their access, including to a public room, until the owner invites them again.
- Legacy rooms created before authentication are not claimed automatically. They stay inaccessible until the owner is explicitly mapped.

### Map legacy room owners

Back up the MongoDB database first. Copy `server/legacy-room-owners.example.json` to `server/legacy-room-owners.json` (this personal mapping file is ignored by Git), then replace the example with the correct room IDs, owner Google emails, and visibility. `members` is optional and should contain invited email addresses:

```json
{
  "rooms": {
    "existing-room-id": {
      "ownerEmail": "owner@example.com",
      "visibility": "private",
      "members": ["collaborator@example.com"]
    }
  }
}
```

Run the one-time migration from the `server` directory:

```powershell
node --env-file=.env migrateLegacyRooms.js
```

The migration updates only existing rooms that have saved state and no ownership metadata; it refuses to overwrite a room that already has an owner. After migration, the mapped owner should sign in once to attach their Google account ID. Rooms omitted from the mapping continue to deny access rather than being claimed by the first visitor.

For production, set `NODE_ENV=production`, `APP_URL` to the public HTTPS URL, and `GOOGLE_CALLBACK_URL` to `https://your-domain/auth/google/callback`. Add that callback URL to the Google OAuth client.