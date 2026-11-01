# YML audit and implementation notes
The root package forwards to YOMLS/. The application uses Next.js 15 App Router, React 19, Tailwind, Firebase Auth and client Firestore listeners. No Git metadata, middleware, settings route, test framework or lint configuration existed.

Initial typecheck passed. Lint prompted for initial configuration. Build compiled while explicitly skipping type/lint validation; a concurrent development build caused missing manifests. Final validation uses separate build folders and enforces checks.

Confirmed source defects: malformed Firestore rules; protected public feed/profiles; no Following query; status tabs with no panels; snapshots of mutable author names; separate non-atomic follow writes; no media-tag relation, review collection or settings; unsupported Anime provider path; racing search responses; fake CAPTCHA checkbox; mandatory signup images; missing logo assets; placeholder controls. The repository did not establish unique usernames, so usernames remain display names and UID is identity.

Live guest checks: landing CTA enters feed; public posts render; Like and Following show the shared modal; Cancel retains feed.

Database model: existing collections preserved. Added users/{uid}/likes/{postId} for privacy-controlled liked-post queries, posts.likesCount for anonymous public counts, reviews/{uid}_{mediaKey}, communityMedia/{mediaKey}/ratings/{uid}, posts.taggedMediaKeys and taggedMedia, and profile showLikesPublicly/showListsPublicly. Missing privacy preferences default private. Existing lists are never automatically published.

Deployment requires firestore.indexes.json and the new rules together. Run the documented dry-run backfill before deploying the new UI to preserve legacy counts and likes. No production data has been modified by this task.
