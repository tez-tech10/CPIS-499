# YourMediaList (YML)

**Track. Connect. Discover.** — a social platform for tracking movies, TV shows, anime, games and music, sharing opinions with friends, and getting AI-assisted recommendations.

CPIS-499 Graduation Project · King Abdulaziz University

---

## Features

| Area | What members can do |
|---|---|
| **Media discovery** | Search movies, TV, anime, games and music in one place, with detail pages for each title |
| **Personal library** | Save titles as *Watching / Completed / Want to watch / Dropped*, mark favorites, and filter by category and status |
| **Ratings & reviews** | Rate on a 5-star or 10-point scale, write reviews, and see community averages |
| **Social feed** | Post text, images and GIFs, tag titles, and like, comment and reply. Global and Following feeds |
| **Profiles** | Avatar, cover, bio, followers/following, and per-member privacy for posts, likes and lists |
| **AI recommendations** | "Picks for you", based on your ratings, library and stated interests |
| **Reporting** | Report any post, comment, reply, review or profile, privately |
| **Admin dashboard** | Analytics charts (sign-ups, posts, reviews, reports, most discussed titles). Moderators review reports, remove content and suspend members. Superadmins manage moderators and read the audit log |

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, shadcn/ui |
| Auth & database | Firebase Authentication, Cloud Firestore, Cloud Storage |
| Server | Next.js API routes (serverless functions) |
| External data | TMDB (movies, TV, anime), RAWG (games), Apple iTunes Search (music, no key needed), Giphy (GIFs) |
| AI | Google Gemini (OpenAI supported as an alternative) |
| Hosting | Netlify (app) + Firebase (data) |

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser — Next.js client"]
        UI["Pages & components"]
    end

    subgraph Server["Next.js API routes (rate-limited)"]
        M["/api/media"]
        G["/api/gifs"]
        R["/api/recommendations"]
    end

    subgraph Firebase
        A["Firebase Auth"]
        F[("Firestore<br/>+ security rules")]
        S[("Cloud Storage")]
    end

    subgraph External["Third-party APIs"]
        T["TMDB"]
        RA["RAWG"]
        L["iTunes"]
        GI["Giphy"]
        AI["Gemini"]
    end

    UI -- "sign in" --> A
    UI -- "reads & writes<br/>(checked by rules)" --> F
    UI -- "images" --> S
    UI --> M & G & R
    M --> T & RA & L
    G --> GI
    R -- "verifies ID token" --> A
    R -- "reads member activity" --> F
    R -- "re-ranks candidates" --> AI
```

**Why this design:**
- **API keys never reach the browser.** Every third-party key lives on the server behind `/api/*`.
- **The database protects itself.** The client talks to Firestore directly, and `firestore.rules` decides what each person may read or write. Hiding a button is never the only protection.
- **The AI can only reorder, never invent.** Recommendation candidates come from real catalog data and YML's own scoring. Gemini returns an ordering that is validated with `zod`, and any invented title, duplicate or omission is rejected (`src/lib/recommendations/ai.ts`).

## Security design

| Threat | Mitigation | Where |
|---|---|---|
| Reading someone's private posts, likes or lists | Owner-or-public checks in rules | `firestore.rules` |
| Forging another user's post, like or follow | `userId == request.auth.uid` on every write, and atomic paired writes for likes and follows | `firestore.rules`, `src/lib/social-actions.ts` |
| Promoting yourself to admin | Superadmin can only be set from the Firebase console. Superadmins can grant **admin** only, and nobody can edit a role | `firestore.rules` → `roles` |
| A rogue moderator hiding their actions | Every moderation action is written to `adminLogs` in the **same atomic batch**. The log is append-only and cannot be edited or deleted by anyone | `src/lib/moderation.ts`, `firestore.rules` |
| Report spam or duplicate reports | One report per member per target (deterministic ID). Reports can't target yourself or be created pre-resolved | `firestore.rules` → `reports` |
| Forged tokens on the API | Firebase ID tokens verified with RS256 against Google's public certificates (audience, issuer, expiry) | `src/lib/recommendations/server-auth.ts` |
| Exhausting paid API quotas | Per-client rate limits: media 60/min, GIFs 30/min, AI 10/min | `src/lib/rate-limit.ts` |
| Leaking API keys | Keys are server-only env vars. `.env*` is git-ignored, and `.env.example` documents them | `.env.example` |
| Clickjacking / MIME sniffing | Security headers on every response | `netlify.toml` |

## Moderation system

```mermaid
flowchart LR
    U["Member"] -- "Report<br/>(reason + note)" --> Q[("reports<br/>status: open")]
    Q --> MOD{"Moderator<br/>reviews"}
    MOD -- "Remove content" --> D["Content deleted"]
    MOD -- "Suspend member" --> SU[("suspensions")]
    MOD -- "Mark resolved / Dismiss" --> C["Report closed"]
    D & SU & C --> LOG[("adminLogs<br/>append-only")]
    SA["Superadmin"] -- "grant / revoke admin" --> RO[("roles")]
    RO --> LOG
    SA -. "reads" .-> LOG
```

| Role | Can do |
|---|---|
| **Member** | Report content and profiles. A suspended member can browse but cannot post, comment or review |
| **Admin** | Everything in the admin panel: reports queue, remove content, suspend or unsuspend members, view private posts that were reported |
| **Superadmin** | Everything an admin can do, plus grant or revoke admins and read the audit log. Cannot be created, edited or removed from inside the app |

### Demo admin panel (no database setup)

`/admin-demo` shows the full admin dashboard on **sample data**, behind a password checked on the server:

- Set `ADMIN_DEMO_PASSWORD` (8+ characters) in the server environment, then redeploy.
- The password is compared in constant time, attempts are limited to 5 per minute, and a successful login sets a signed, `HttpOnly`, `SameSite=Strict` session cookie for 8 hours. The sample data is only sent after login.
- Every action (remove content, suspend, grant admin, resolve or dismiss) works on screen and is recorded in the audit log, but nothing touches the live database. A clear "Demo mode" banner says so.
- Code: `src/app/admin-demo/`, `src/app/api/admin-demo/route.ts`, `src/lib/admin-demo/`, `src/components/admin-demo/`.

### Making the first superadmin

1. Sign up in the app, then open **Firebase console → Authentication** and copy your **User UID**.
2. Open **Firestore Database → Start collection** → collection ID `roles`.
3. Document ID: **your UID**. Add one field: `role` (string) = `superadmin`.
4. Reload the app. An **Admin** link appears in the sidebar. From **Admin → Members** you can make other members admins.

## Running locally

**Requirements:** Node.js 22+, and Java 11+ (only for the Firestore emulator tests).

```bash
npm install
cp .env.example .env.local   # then fill in your API keys
npm run dev                  # http://localhost:9002
```

### Fully offline with emulators

```bash
npx firebase emulators:start --only auth,firestore --project demo-yml
node scripts/seed-emulator.cjs                       # demo users and posts
NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true npm run dev
```

Demo accounts (emulator only), all with password `YmlTest123!`:

| Account | Role |
|---|---|
| `alice@example.test` | Superadmin |
| `bob@example.test` | Admin |
| `cara@example.test` | Member (has one open report) |

## Testing

| Command | What it checks |
|---|---|
| `npm test` | Logic tests: filters, anime mapping, ratings, recommendation scoring, AI output validation, token verification, moderation helpers, rate limiting |
| `npm run test:rules` | **Security rules** against a real Firestore emulator: privacy, atomic likes and follows, ratings, roles, reports, suspensions, audit log |
| `npm run typecheck` | TypeScript, no errors |
| `npm run lint` | ESLint (Next.js core web vitals) |
| `npm run build` | Production build |

## Deployment

The app is deployed to **Netlify**, and data stays in **Firebase**.

1. **Netlify → Site configuration → Environment variables:** add the keys from `.env.example`.
2. **Firebase console → Authentication → Settings → Authorized domains:** add your Netlify domain.
3. **Deploy the security rules and indexes:**
   ```bash
   npx firebase login
   npx firebase deploy --only firestore:rules,firestore:indexes --project studio-9388897099-862fb
   ```

More detail is in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Project structure

```
src/
├── app/                  # Routes (App Router)
│   ├── admin/            # Admin panel
│   ├── api/              # media, gifs, recommendations (server)
│   ├── feed/ search/ lists/ people/ settings/
│   ├── media/[type]/[id] # Title detail + community reviews
│   └── profile/[uid]     # Profiles, followers, following
├── components/
│   ├── admin/            # Overview, reports queue, members, audit log
│   ├── moderation/       # Report / remove menu and dialog
│   ├── social/           # Posts, comments, composer, GIF picker
│   └── ui/               # shadcn/ui primitives
├── firebase/             # Firebase setup and React hooks
├── hooks/                # Feed, profile, recommendations, moderation
└── lib/
    ├── moderation.ts     # Reports, roles, suspensions, audit log
    ├── rate-limit.ts
    ├── media-provider.ts # TMDB / RAWG adapters
    ├── music-provider.ts # iTunes music (keyless)
    └── recommendations/  # Candidate scoring, AI re-ranking, caching
firestore.rules           # Security rules (the real access control)
tests/                    # Node test runner + Firestore emulator tests
```

## Known limitations

- **Rate limiting is per server instance.** On serverless hosting, each warm instance counts separately. A shared store (e.g. Redis) would make the limits global.
- **Bounded lists, not infinite scroll.** Feeds load the latest 50 posts, comments 100, and the admin member list 1,000.
- **Images are stored inline.** Post and comment images are compressed and stored as data URLs inside Firestore documents. Moving them to Cloud Storage would scale better.
- **Next.js 15.** One upstream advisory remains that is only fixed in Next.js 16. The upgrade was deferred to avoid breaking changes before submission.
