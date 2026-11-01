# Deployment

YML runs as a Next.js app on **Netlify**, with data, auth and security rules in **Firebase** (project `studio-9388897099-862fb`).

## 1. Environment variables (Netlify)

Netlify → **Site configuration → Environment variables**. Add these with the scope set to **Builds and Functions**:

| Variable | Where to get it | Needed for |
|---|---|---|
| `TMDB_API_KEY` | themoviedb.org → Settings → API | Movies, TV, anime |
| `RAWG_API_KEY` | rawg.io/apidocs | Games |
| `GIF_API_KEY` | developers.giphy.com → Create an API app | GIF search |
| `GEMINI_API_KEY` | aistudio.google.com/app/apikey | AI recommendations |
| `RECOMMENDATION_AI_PROVIDER` | `gemini` | AI recommendations |
| `ADMIN_DEMO_PASSWORD` | A password you choose (8+ characters) | Demo admin panel at `/admin-demo` |

After adding or changing variables, trigger a new deploy (**Deploys → Trigger deploy**).

**Never** set `NEXT_PUBLIC_USE_FIREBASE_EMULATORS` in production.

## 2. Firebase settings

1. **Authentication → Settings → Authorized domains:** add the Netlify domain (e.g. `your-site.netlify.app`). Without this, sign-in from the live site fails.
2. **Deploy rules and indexes** from your computer:
   ```bash
   npx firebase login
   npx firebase deploy --only firestore:rules,firestore:indexes --project studio-9388897099-862fb
   ```
   The new `reports (status, createdAt)` index takes a few minutes to build. Until then, the reports queue shows an "index building" message.
3. **Create the first superadmin:** see the README section "Making the first superadmin".

## 3. Before deploying rule changes

Run the rule tests locally first. They need Java for the emulator:

```bash
npm run test:rules
```

## 4. Smoke test after deploy

- Guest: landing page, feed, search across all five categories.
- Member: sign up, post with an image and a GIF, like, comment, rate, review.
- Report a post from a second account, then resolve it from **Admin → Reports**.
- Superadmin: grant admin to an account, then check **Admin → Audit log**.

## Data migrations (historical)

`scripts/backfill.cjs` reconciles like counts and legacy fields. It defaults to a dry run; add `--apply` to write. Back up Firestore first. The 2026-09 production migrations recorded in `ENGINEERING-REPORT.md` are already applied.
