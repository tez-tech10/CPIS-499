# Anime domain implementation — 5 October 2026

Anime is a YML category independent of the external provider endpoint. The existing five categories remain movie, tv, anime, game, music. The app's existing API/tag property is named type; list/rating/review documents use mediaType. Both represent the same YML domain category.

## Detection and source information

All TMDB search, discovery and detail objects pass through normalizeTmdbMedia in src/lib/media-model.ts. normalizeTmdbType requires Animation genre 16 AND either original_language = ja or origin_country containing JP. Search/discovery provide genre_ids; details provide genres[]. No title matching is used. Actual TMDB responses were inspected before implementing the change.

Verified live examples: Attack on Titan (1429) is anime; The Simpsons (456), Arcane (94605), INVINCIBLE (95557) and the live-action Alice in Borderland (110316) are TV. The animated Alice in Borderland adaptation is a different TMDB record and correctly qualifies as anime.

Normalized objects retain source, sourceMediaType and sourceId. getTmdbReference centrally maps anime series to tv and normal movies to movie. Existing anime films retain movie-prefixed YML IDs and sourceMediaType movie, avoiding collisions with series and preserving existing links. Both /media/tv/1429 and /media/anime/1429 resolve the same normalized anime. TMDB is never called with an anime endpoint.

All-category search now makes one TMDB multi-search request instead of three identical requests. Legacy read resolution shares a bounded client cache and allows four concurrent requests; TMDB detail fetches are cached server-side for up to one day. No extra keyword calls are required.

## Firestore and existing data

New list saves, private/community ratings, reviews and post tags retain provider metadata and the domain category. Anime post keys use anime_ID. No rule, index, production migration, deletion or production data write was needed for this change. Existing rules already allow anime and the additive source fields. Existing compound indexes support the alias queries.

Older list items, profile activity, profile reviews and feed tags without source metadata are resolved through the same provider normalization on read. Original documents are not rewritten just by viewing them. Detail saves find the existing matching list document, including an arbitrary legacy document ID, and update it in place. Status, original addedAt, favorite and rating survive. Private rating lookup also includes the legacy identity; private ratings are never copied to the public community during reads.

Anime community pages query both canonical and historical TV/movie keys for posts and reviews. Previously public community ratings are combined by user, choosing the latest vote. Editing an existing legacy review keeps its document and relationship key, while saving the normalized category and source metadata. No unrelated user fields are changed.

## Application audit

Search and category navigation use distinct Movies, TV Shows, Anime, Games and Music labels. TV results exclude normalized anime. Media detail, library/status filters, favorites, profile media, ratings, reviews, post tags and feed references use the normalized identity. Filters continue to combine category AND status. There is no separate recommendation engine or media-category statistics implementation in this repository to migrate.

## Validation

| Requested case | Result / evidence |
| --- | --- |
| Known anime search | PASS — live TMDB integration and browser show Attack on Titan as Anime |
| Anime detail opens | PASS — live provider and browser load /media/anime/1429 |
| Anime discovery | PASS — live discovery returns only anime with TMDB TV source |
| TV excludes anime | PASS — live search/discovery checks and composable library filter |
| Anime + Watching | PASS — browser shows the saved title |
| TV + Watching | PASS — browser excludes that title |
| Tagged post/community | PASS — browser creates local emulator post, stored relationship checked, post visible on anime page |
| Refresh | PASS — browser reload retains Currently Watching and Anime |
| Legacy TV entry | PASS — emulator and browser keep original document, addedAt, favorite, status and rating |
| Western animation | PASS — live details for Simpsons, Arcane and INVINCIBLE remain TV |
| Japanese live action | PASS — live Alice in Borderland remains TV |

7 pure logic tests and 9 real Firestore emulator tests pass. The production build (including TypeScript and lint) passes. Lint has 14 existing warnings, primarily native image elements and a pre-existing hook warning. Browser tests used only demo-yml emulator accounts; real TMDB supplied catalog metadata. No fake application data service was used. Raw test outputs: anime-core-tests.txt, anime-firestore-tests.txt, anime-live-provider-tests.txt and anime-build.txt.

React Doctor review is recorded separately in anime-doctor-final.json. Existing/generated-file diagnostics are not a claim of a clean repository. New actionable findings were addressed: community-rating logic was separated, repeated identity lookup uses a Set, and the GIF link event handler was renamed to avoid looking like a React hook.

## Classification limits

TMDB metadata can be incomplete or inaccurate. Japanese co-productions and non-Japanese-language anime may need curated metadata corrections. A title with insufficient signals stays its provider category; it is never reclassified based on its title. If the provider is unavailable, a legacy library entry keeps its stored category and the library shows a notice; reload retries. Discovery is currently a single provider page and the Anime discovery feed targets Japanese-language animated TV; anime films remain available through search and existing detail links. No bulk metadata migration was attempted.

## Changed files

- src/lib/media-model.ts — shared model, normalization, source mapping and legacy identity helpers.
- src/lib/media-provider.ts — normalize every TMDB response, preserve sources, deduplicate all-category TMDB search, cache details.
- src/lib/media-service.ts — use the shared model rather than a second interface.
- src/lib/saved-media.ts — find existing records across canonical and historical identities.
- src/hooks/use-normalized-media.ts — bounded, cached metadata resolution for legacy reads.
- src/components/library.tsx — normalize before deduplication and composable filtering; show resolution failures.
- src/app/media/[type]/[id]/page.tsx — preserve legacy list identity/history and source metadata.
- src/components/RatingComponent.tsx — legacy private-rating lookup and source-aware writes.
- src/components/media-community.tsx — historical relationship queries and per-user public-rating deduplication.
- src/components/social/post-composer.tsx and src/lib/social.ts — source-aware tags compatible with existing schema.
- src/components/social/post-card.tsx — normalize historical feed tags and display category.
- src/components/social/profile-content.tsx and src/app/profile/[uid]/page.tsx — normalize historical profile references.
- src/app/search/page.tsx and src/components/media-picker.tsx — shared category labels and navigation order.
- src/components/social/gif-picker.tsx — event-handler naming correction from review; behavior unchanged.
- tests/core.test.cjs and tests/firestore.test.cjs — classification, source identity, legacy preservation and relationship coverage.
- scripts/seed-emulator.cjs — explicit public visibility on local seeded posts so public feed queries include them.
- tsconfig.json — Next added the local test build's generated type directory.

The app changes are implemented locally. This task did not publish a new hosted frontend or enable paid services.

Final React Doctor review: 9 errors and 74 warnings overall; no new source-file/rule findings compared with the prior review. Additional warnings concern generated local development bundles. No score or clean-repository claim is made. Final TypeScript verification also passes.
