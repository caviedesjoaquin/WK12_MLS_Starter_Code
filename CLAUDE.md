# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

ThreadHive is a Reddit-style forum: users post **threads** inside **subreddits**, write **comments**, **vote** on both, **bookmark** (save) threads, and **search** threads. It also has GenAI features (AI thread summaries and text rephrasing). The repo holds two independent npm projects with **no root `package.json`** — run all commands from inside the relevant project directory:

- `threadhive-backend/` — Express 5 + MongoDB/Mongoose REST API
- `threadhive-frontend/` — React 19 + Vite SPA with Redux Toolkit
- `deploy/` — Podman Quadlet units, Caddy config and server setup notes (see [Deployment](#deployment-vultr--podman--quadlet--caddy))

## Commands

Backend (`cd threadhive-backend`):
- `npm run dev` — start with nodemon (reload on change)
- `npm start` — start once (`node main.js`)
- `npm test` — run the Vitest suite once
- `npm run populate` — wipe and reseed the DB from `src/scripts/seed-data.js`
- `npm run format` — Prettier write
- Single test: `npx vitest run tests/integration/thread.test.js` or filter by name with `npx vitest run -t "creates a thread"`

Frontend (`cd threadhive-frontend`):
- `npm run dev` — Vite dev server
- `npm run build` / `npm run preview`
- `npm run lint` — ESLint
- `npm test` — Vitest (watch); `npm run test:ui`, `npm run test:coverage`
- Single test: `npx vitest run tests/unit/components/ThreadCard.test.jsx`

## Environment & local setup gotcha

Backend needs a `.env` (copy `.env.example`): `MONGODB_URI`, `PORT`, `JWT_SECRET`, and the AI keys (`GEMINI_API_KEY`/`GEMINI_MODEL` or `OPENAI_API_KEY`/`OPENAI_MODEL`). The default Gemini model is `gemini-3.5-flash-lite`.

**The frontend's API base URL comes from `VITE_API_URL`**, falling back to `http://localhost:5000/api` (`src/api/axiosInstance.js`). `server.js` defaults to port **3000** when `PORT` is unset, and `.env.example` sets `PORT=8080`. For local dev without `VITE_API_URL`, set `PORT=5000` in the backend `.env` (or set `VITE_API_URL` to match your port), otherwise the frontend cannot reach the API. Because `VITE_API_URL` is a Vite build-time variable, it is baked into the bundle: the frontend `Containerfile` sets it to `/api` (same-origin behind Caddy).

## Backend architecture

Strict layering, one module per resource (auth, thread, subreddit, comment, vote, bookmark, search):

```
routes/ → controllers/ → services/ → models/
```

- **routes/** declare endpoints and attach `authHandler` middleware per route.
- **controllers/** read `req`, validate required fields, call a service, and send the response. They contain no DB logic.
- **services/** hold all business logic and Mongoose queries.
- **models/** are Mongoose schemas.

Entry chain: `main.js` → `connectToDB()` (`db.js`) + `startServer()` (`server.js`) → `src/app.js` (the Express app; mounts security middleware, rate limiter, routes, then `errorHandler`). `app.js` sets `trust proxy` to `1` (one hop: Caddy) so `express-rate-limit` keys on the real client IP via `X-Forwarded-For`; keep this if you change the proxy topology.

Conventions that the whole backend depends on — match them in new code:

- **No try/catch in controllers, no async wrapper.** This relies on **Express 5**, which auto-forwards rejected promises to the error middleware. Controllers and services just `throw`.
- **Errors** are created with `createAppError(message, statusCode)` (`src/utils/createAppError.js`) and rendered by `src/middleware/errorHandler.js` into `{ success: false, message, ...stack-in-dev }`.
- **Every success response uses the shape** `{ success, message, data }`. The frontend unwraps `res.data.data`.
- **Auth** is JWT Bearer. `authHandler` verifies the token, loads the user, and sets `req.user = { userId }`. Protected controllers read the author/voter from `req.user.userId`, never from the body.
- **Route mounting quirk:** vote and bookmark routes are mounted at `/api` (so full paths are `/api/threads/:id/upvote`, `/api/comments/:id/downvote`, `/api/threads/:id/bookmark`, `/api/bookmarks`), while the others mount under `/api/threads`, `/api/subreddits`, `/api/auth`, `/api/comments`, `/api/search`. Comments are fetched at `/api/comments/thread/:threadId`; search is `GET /api/search/threads?q=`. In `routes/threads.js`, `POST /rephrase` is declared before `/:id` routes so it isn't shadowed.
- **Bookmarks** (`Bookmark` model, `bookmarkService.js`): a unique `{ user, thread }` index makes saves idempotent (duplicate insert → `E11000` → return the existing bookmark); removal is also idempotent; the list drops bookmarks whose thread was deleted.
- **Search** (`searchService.js`): case-insensitive regex over thread `title`/`content`, with the query trimmed, capped at 100 chars and regex-escaped; blank query returns `[]`; max 50 results, newest first.
- **Voting** is centralized in `voteService.js`'s `voteHandler(Model, id, userId, type)`, shared by Thread and Comment. It maintains `upvotedBy`/`downvotedBy` arrays plus derived `upvotes`/`downvotes`/`voteCount`.

### Swapping the AI provider

`src/utils/aiProvider.js` exposes a single `generateAIContent(prompt)` used by the GenAI services. It supports OpenAI and Gemini via a **comment/uncomment** toggle (Gemini is active by default). To switch: comment out one provider block, uncomment the other, ensure the matching key is in `.env`, restart. Don't scatter provider-specific calls elsewhere — keep them behind this function. Provider errors propagate as 500s through `errorHandler`, and the frontend surfaces them as an alert when summary/rephrase fails.

## Frontend architecture

Redux Toolkit + react-router v7 + React Bootstrap.

- **Store** (`src/store/store.js`) combines slices: `auth`, `threads` (the list), `selectedThread` (current thread view), `comments`, `theme` (dark mode), `subreddits`, `bookmarks` (`saved` threads + `savedIds` for quick feed lookups), `search` (results).
- **Data flow:** component dispatches a `createAsyncThunk` (in `src/reducers/*Slice.js`) → thunk calls a function in `src/services/*Service.js` → service calls `axiosInstance` using the endpoint constants in `src/config/apiConfig.js` (note: `SUBREDDIT_API.GET_WITH_THREADS` points at `/subreddits/:id/threads`, which the backend does not expose; the backend route is `/subreddits/:id`). Thunks wrap failures with `handleApiError` and store the message in slice `error`.
- **Auth/token handling:** the JWT lives in `localStorage`. Services attach it via `getAuthHeaders()` (Bearer). `src/utils/handleApiError.js` clears storage and hard-redirects to `/login` on any **401**. `authSlice` keeps localStorage side effects inside thunks, not reducers.
- **Routing:** `App.jsx` wraps protected pages (`/home`, `/thread/:threadId`, `/profile`, `/search`) in `PrivateRoute`; the sidebar only renders when a token exists. Unknown routes redirect to `/home`.
- **Theming:** dark mode is a Redux slice; `App.jsx` reflects it by toggling `data-theme="dark"` on `<html>`.

## Testing

- **Backend:** Vitest in a Node env, **run serially** (`fileParallelism: false`) with 60s timeouts because MongoDB startup is slow. Integration tests `import '../setup.js'`, which spins up an in-memory Mongo (`mongodb-memory-server`) and drives the real app with `supertest`. The AI provider is mocked with `vi.mock` so tests make no real API calls — mock it the same way in any test that touches GenAI.
- **Frontend:** Vitest + jsdom + Testing Library. `tests/setup.js` starts an **MSW** mock server; request handlers live in `tests/mocks/handlers.js` and fixtures in `tests/mocks/mockData.js`. Add/override handlers per test rather than hitting a real backend.

## Project tooling

`resources/prompts.md` is the course's step-by-step prompt guide for the containerize-and-deploy workflow (Dockerfiles → git → server → run); this repo follows it with Podman instead of Docker. `.gitignore` excludes `.env*` (except `.env.example`), `*.pem` keys, `.claude/settings.local.json` and `.worktrees/`. There is currently no checked-in `.claude/` directory (no custom slash commands or shared settings).

## Deployment (Vultr + Podman + Quadlet + Caddy)

Production topology (full runbook in `deploy/README.md`):

```
Internet :80/:443 -> Caddy (auto Let's Encrypt TLS)
                       |- /api/*  -> threadhive-backend:3000   (private network)
                       '- /*      -> threadhive-frontend:5143  (private network)
```

- **Only Caddy publishes ports.** Backend and frontend are reachable only on the `threadhive` Podman network. The frontend calls `/api` on the same origin, so there is no CORS or mixed content.
- **`deploy/caddy/Caddyfile`** — single hostname (`apiserver.proveedoradehospitales.com.mx`), HSTS and gzip/zstd, `/api/*` → backend, everything else → frontend. DNS must point at the server before first start. Cert state lives in the `caddy_data` volume; don't delete it (Let's Encrypt rate limits).
- **`deploy/quadlet/*.container`, `threadhive.network`** — systemd-managed rootless Podman units (`threadhive-backend`, `threadhive-frontend`, `threadhive-caddy`). Install to `~/.config/containers/systemd/`, then `systemctl --user daemon-reload && systemctl --user start ...`. The backend reads secrets from `%h/threadhive-backend.env` on the server (never in the repo or image).
- **`deploy/system/99-unprivileged-ports.conf`** — sysctl so rootless Podman can bind 80/443; also needs `loginctl enable-linger` and firewall rules (ufw + Vultr dashboard).
- **Backend `Containerfile`** — `node:22-alpine`, `npm ci --omit=dev`, runs as the `node` user, `PORT=3000`, `CMD node main.js`; `.env` is excluded by `.containerignore`.
- **Frontend `Containerfile`** — multi-stage: Vite build (`VITE_API_URL=/api`) then `nginx:stable-alpine` on port **5143** using `nginx.conf` (SPA fallback to `index.html`, immutable caching for `/assets/`).

### Vultr server access
- **Host:** `claude@apiserver.proveedoradehospitales.com.mx`
- **SSH Key:** `./vultr-key.pem` (always pass `-i ./vultr-key.pem -o StrictHostKeyChecking=accept-new`)
- **Privileges:** Passwordless `sudo` is enabled (`sudo apt ...` works non-interactively).
- **Instructions:**
  - Do not modify `~/.ssh/config` or install Podman locally on macOS.
  - Copy project files to `~/app` on the server using `rsync` or `scp` with `-i ./vultr-key.pem`, excluding `*.pem`, `*.pem.pub`, and `.git`.
  - Run `sudo apt update && sudo apt install -y podman` on the server if Podman is not installed, then build the images with `podman build` (see `deploy/README.md`) and run them via the Quadlet units.

