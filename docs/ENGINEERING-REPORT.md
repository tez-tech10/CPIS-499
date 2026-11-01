# YML engineering report
Updated 2026-09-29. Work is in the existing nested YOMLS application; the stack remains Next.js 15, React 19, Tailwind, Firebase Auth and Firestore. No production database writes or deployment were performed.

## Original findings and root causes
- Malformed Firestore rules, no noninteractive lint setup, and build configuration skipped type/lint validation.
- Following controls did not select a follow-graph query. Public routes redirected guests, and list status tabs lacked matching content.
- Posts copied mutable author details, so username edits left old names in the feed. Follow writes were separate operations; stale subscriptions/search requests could replace current state.
- No queryable media tagging, community reviews, settings/privacy controls, or valid anime provider mapping.
- Missing logo assets, placeholder controls, fake CAPTCHA checkbox, and mandatory signup images.

## Implemented
- Genuine guest browsing plus one reusable authentication dialog and database write protection.
- Bounded live Global/Following queries, UID-based author subscriptions, atomic follows and transactional likes/counts, comments/replies, and shareable post routes.
- Public profiles and clickable follow lists; current author names across posts/comments/reviews; owner/private and public collections/likes.
- Five media categories, centralized anime normalization, server-side media/GIF requests, discovery, race-safe search, media tagging, community posts/reviews/ratings.
- Composable library category/status/favorite filters, duplicate display protection, owner removal/favorite controls.
- Settings for username/bio/privacy, links to profile image editing, reauthenticated password/email changes, signout and email verification/resend/recheck.
- Improved headings, focus/reduced-motion styles, mobile navigation, loading/error/empty states, optional signup images.
- Media/GIF keys moved out of public environment names. Next patched to 15.5.26.

## Important files
- src/components/auth-required.tsx; src/hooks/use-feed.ts; src/hooks/use-profile.ts
- src/components/social/{author,post-card,post-composer,profile-content}.tsx
- src/app/profile/[uid]/page.tsx and followers/following routes
- src/lib/{media-model,media-provider,media-service,social-actions}.ts
- src/components/{library,media-community,media-picker}.tsx
- src/app/{feed,lists,search,settings,people}/page.tsx; src/app/media/[type]/[id]/page.tsx
- src/app/auth/{signup,verify}/page.tsx; src/lib/email-verification.ts
- src/app/api/{media,gifs}/route.ts; firestore.rules; firestore.indexes.json
- tests/*.test.cjs; scripts/backfill.cjs; docs/DEPLOYMENT.md

## Schema, rules and indexes
Existing documents are preserved. Added posts.likesCount, taggedMedia and taggedMediaKeys; users/{uid}/likes/{postId}; reviews/{uid}_{mediaKey}; communityMedia/{mediaKey}/ratings/{uid}; showLikesPublicly/showListsPublicly preferences. Missing preferences mean private.

Rules permit intended public reads while enforcing owners/authors on writes, paired follows, transactional like counts, valid rating ranges and explicit privacy checks. Raw liker enumeration is denied. UID remains identity; usernames were never globally unique in the original system.

Required composite indexes:
1. posts: userId ascending, createdAt descending
2. posts: taggedMediaKeys array-contains, createdAt descending
3. reviews: mediaKey ascending, updatedAt descending

The migration defaults to dry run; --apply reconciles counts/like mirrors, repairs missing post timestamps conservatively, and archives old public email values privately. Dry run and apply passed on demo-yml only. Follow the backup/maintenance procedure in DEPLOYMENT.md.

## Verification evidence
- Typecheck passed.
- ESLint passed: 0 errors, 12 warnings (mostly native image/font optimization plus existing memo helper).
- Production build passed with type/lint checks enabled.
- Nine automated tests passed: filter combinations, anime mapping, privacy, guest write denial, atomic follow/like operations, persisted comments/replies, tagged media/reviews/ratings, signup/signin/out, verification, password and email changes.
- Browser: live-backend guest landing/feed and interaction modal; emulator signed-in and guest journeys.
- Created an Inception-tagged post; it appeared in feed and media community. Like and comment survived reload. Review and rating saved and appeared on the media page.
- Changed username/bio through Settings; feed and profile showed the current name.
- A follows B, B follows C navigation and back/forward checked. Unfollow removed B from Following; refollow restored only B's post.
- Movies+Watched, Games+Dropped, Movies+Dropped empty, and Anime-only library filters checked. Saved Inception as completed from details.
- Guest view of private profile has no Likes/Collection tabs; negative database tests deny direct private reads, while owner reads succeed.
- Signup without photos reached verification; Continue to YML reached feed.
- Dedicated anime discovery returned anime routes. Mobile feed at 390px had no horizontal overflow.
- Fresh production static artifact scan: 48 files, no configured media/GIF secret values.
- React Doctor schema 3 completed (9 errors/50 warnings; no score claimed). Findings include intentional public reads, ignored local environment, stale generated files, and ordinary event callbacks misidentified as state updaters. Evidence is in .react-doctor/false-positives.md. Structural/performance recommendations remain; this is not a clean diagnostic scan.

## Remaining limits and why
- Last.fm returns HTTP 403, error 10: invalid supplied API key. Music cannot be verified until LASTFM_API_KEY is replaced. Other providers continue returning results.
- Production rules/indexes and legacy migration are prepared but not deployed: no production migration approval/backup or deployment target validation was performed. Existing deployed behavior will not change until release.
- Real email delivery, authorized domains, Google popup login, and production image workflows were not end-to-end tested. Emulator email/password/verification workflows passed; external configuration remains environment-dependent.
- Production dependency audit retains 1 high and 1 moderate advisory through Next's nested PostCSS. Nonbreaking updates were applied; npm's recommended complete fix is a Next 16 major upgrade, outside the preserved Next 15 change. No critical production advisory remains.
- Queries deliberately cap feed/community content at 50, comments at 100, and libraries/ratings at 500. This is bounded loading, not full historical pagination. The community rating labels its sampled limit.
- Legacy TV records are not automatically reclassified without metadata, and old private ratings are not silently published. Reopening media resolves current type.
- Existing image compression/data-URL storage was preserved. It is bounded for Firestore documents but is not a new object-storage migration.
- No Git metadata exists here, so commit history and previously exposed secrets cannot be established. Prior public media keys should be rotated when production configuration is updated.

## Production likes correction — 2026-09-29
The live project still used legacy rules: post updates were author-only and users/{uid}/likes was unmatched. This rejected the new atomic like transaction and owner liked-post queries. Published the tested canonical rules after a read-only maintenance window and backup (.firebase/production-backups/2026-09-29T04-58-43-673Z). Preserved six existing likes across six posts and rebuilt counts/owner mirrors. Five emulator rule tests passed. A live Firebase test with two temporary accounts verified private likes, owner reads, denied guest/other-user reads, public counts, public/private toggles, and unlike. All temporary accounts/documents were removed. See docs/production-likes-results.txt. This supersedes the earlier statement that rules/like migration had not been deployed. Hosting publication and the separate legacy-email cleanup remain pending; no paid plan was enabled.

## Comment attachments and privacy — 2026-09-30
Added pictures and GIFs to comments and replies, including attachment-only messages. Local GIF uploads preserve animation (500 KB limit); photos use the existing compressed image path. Extracted the shared GIF picker and added HTTPS GIF-link attachment because the configured GIF search key is rejected by Giphy (401) and Tenor (400).
New profiles default likes/posts to public; missing preferences also default public. Explicit saved false preferences remain private. Settings adds Show my posts publicly. Changes update the profile preference and up to 499 existing posts atomically; accounts above this threshold receive an error without changing visibility and require a server-assisted update. Private posts and their nested discussions are owner-only, including direct links. Public feeds/community queries filter visibility; owner profiles retain private posts. Added three visibility query indexes.
Live migration completed after backup and a write lock, preserving six posts and seven likes. All visibility indexes reached READY. Eight emulator tests passed and live Firebase tests confirmed image/GIF persistence, private/public posts, owner access, and like counts/privacy. Temporary SDK test data was removed. React Doctor completed schema 3 with nine existing/contextual error findings and 54 warnings; the new attachment/privacy components have no reported findings. No diagnostic score was claimed.

Browser verification: picture-only and local-GIF-only comments saved and survived reload. Settings showed public defaults; turning posts private saved successfully and guests could not open the direct link. Build/type validation passed; lint has zero errors and 14 warnings. All browser test fixtures were removed.
