# Deployment and data preservation

Run commands inside YOMLS/ (the nested application folder). The outer firebase.json points to these canonical rules.

1. Back up Firestore before a migration. Use a maintenance window: the old client writes likes without updating counts, so it must not remain writable while counts are reconciled.
2. Configure TMDB_API_KEY, RAWG_API_KEY, LASTFM_API_KEY and GIF_API_KEY on the server. Media/GIF credentials are now server-only; the local environment names were migrated from NEXT_PUBLIC variants. Firebase Web SDK configuration is intentionally public.
3. Run `node scripts/backfill.cjs --project=YOUR_PROJECT` with Application Default Credentials for a read-only summary. Review it; append `--apply` to reconcile post counts and create owner-indexed likes. It preserves original posts and like records. It archives legacy email fields privately before removing them from public profiles. It fills missing timestamps with updatedAt or the Unix epoch, never an invented creation date.
4. Deploy Firestore rules and indexes with the Firebase CLI to your intended project. Do not deploy the old outer firestore.rules. Publish the new app together with the new rules. Compound indexes: posts(userId, createdAt descending), posts(taggedMediaKeys array, createdAt descending), reviews(mediaKey, updatedAt descending).
5. Verify Firebase authorized domains for sign-in and verification email return URLs. Production mail delivery and Google login depend on Firebase console settings.
6. Run the guest and signed-in journeys on the deployed environment.

Privacy defaults are private for both existing and new collections. Users opt into public likes/collections in Settings. Old ratings remain in private user collections and are not silently published; new ratings are explicitly community ratings. Legacy TV records cannot reliably be classified as anime without provider metadata. Reopening a title resolves its current domain type; do not rewrite ambiguous records based only on titles.

Testing uses Firebase's real local emulators, not fake application data services. `npm test` runs pure logic tests; `npm run test:rules` starts an isolated demo Firestore instance. For browser testing start auth and firestore emulators with project demo-yml, run `node scripts/seed-emulator.cjs`, and start Next with NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true. Test accounts use alice/bob/cara@example.test and YmlTest123! and exist only locally. Never enable that flag for production.
