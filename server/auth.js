const crypto = require("node:crypto");
const express = require("express");
const session = require("express-session");
const { MongoStore } = require("connect-mongo");

const SESSION_COOKIE_NAME = "editor.sid";
const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function createSessionMiddleware({ mongoUri, sessionSecret, isProduction }) {
    if (!mongoUri) throw new Error("MONGODB_URI is required.");
    if (!sessionSecret) throw new Error("SESSION_SECRET is required.");

    return session({
        name: SESSION_COOKIE_NAME,
        secret: sessionSecret,
        resave: false,
        saveUninitialized: false,
        store: MongoStore.create({
            mongoUrl: mongoUri,
            dbName: "collaborative_editor",
            collectionName: "sessions"
        }),
        cookie: {
            httpOnly: true,
            sameSite: "lax",
            secure: isProduction,
            maxAge: SESSION_MAX_AGE
        }
    });
}

function createAuthRouter({ appUrl, googleCallbackUrl, googleClientId, googleClientSecret, isProduction }) {
    const router = express.Router();

    router.get("/google", (req, res, next) => {
        if (!googleClientId) {
            return res.status(503).send("Google sign-in is not configured.");
        }

        const state = crypto.randomBytes(32).toString("hex");
        req.session.oauthState = state;
        req.session.save((error) => {
            if (error) return next(error);

            const params = new URLSearchParams({
                client_id: googleClientId,
                redirect_uri: googleCallbackUrl,
                response_type: "code",
                scope: "openid email profile",
                state,
                prompt: "select_account"
            });

            res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
        });
    });

    router.get("/google/callback", async (req, res) => {
        try {
            const { code, state, error } = req.query;

            if (error) return res.status(400).send("Google sign-in was cancelled.");
            if (typeof code !== "string" || typeof state !== "string") {
                return res.status(400).send("Google sign-in was incomplete.");
            }
            if (!statesMatch(state, req.session.oauthState)) {
                return res.status(400).send("Invalid OAuth state. Please try signing in again.");
            }
            if (!googleClientId || !googleClientSecret) {
                return res.status(503).send("Google sign-in is not configured.");
            }

            delete req.session.oauthState;

            const tokens = await exchangeCode({
                code,
                googleClientId,
                googleClientSecret,
                googleCallbackUrl
            });
            const profile = await getGoogleProfile(tokens.access_token);

            if (!profile.sub || !profile.email || !profile.email_verified) {
                return res.status(401).send("Google did not provide a verified email address.");
            }

            await regenerateSession(req);
            req.session.user = {
                id: profile.sub,
                email: profile.email.toLowerCase(),
                name: profile.name || profile.email,
                picture: profile.picture || ""
            };
            await saveSession(req);

            res.redirect(appUrl);
        } catch (error) {
            console.error("Google OAuth failed:", error.message);
            res.status(500).send("Google sign-in failed. Please try again.");
        }
    });

    router.post("/logout", async (req, res) => {
        try {
            await destroySession(req);
            res.clearCookie(SESSION_COOKIE_NAME, {
                httpOnly: true,
                sameSite: "lax",
                secure: isProduction
            });
            res.json({ ok: true });
        } catch (error) {
            console.error("Session logout failed:", error.message);
            res.status(500).json({ error: "Could not sign out." });
        }
    });

    return router;
}

async function exchangeCode({ code, googleClientId, googleClientSecret, googleCallbackUrl }) {
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            code,
            client_id: googleClientId,
            client_secret: googleClientSecret,
            redirect_uri: googleCallbackUrl,
            grant_type: "authorization_code"
        })
    });
    const tokens = await response.json();

    if (!response.ok || typeof tokens.access_token !== "string") {
        throw new Error(tokens.error_description || "Google token exchange failed.");
    }

    return tokens;
}

async function getGoogleProfile(accessToken) {
    const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { authorization: `Bearer ${accessToken}` }
    });
    const profile = await response.json();

    if (!response.ok) {
        throw new Error("Could not retrieve the Google account profile.");
    }

    return profile;
}

function statesMatch(provided, expected) {
    if (typeof expected !== "string") return false;

    const providedBytes = Buffer.from(provided);
    const expectedBytes = Buffer.from(expected);
    return providedBytes.length === expectedBytes.length &&
        crypto.timingSafeEqual(providedBytes, expectedBytes);
}

function regenerateSession(req) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((error) => error ? reject(error) : resolve());
    });
}

function saveSession(req) {
    return new Promise((resolve, reject) => {
        req.session.save((error) => error ? reject(error) : resolve());
    });
}

function destroySession(req) {
    return new Promise((resolve, reject) => {
        req.session.destroy((error) => error ? reject(error) : resolve());
    });
}

module.exports = { createAuthRouter, createSessionMiddleware };
