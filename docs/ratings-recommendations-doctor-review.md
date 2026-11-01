# React Doctor review

The full 0.9.14 scan completed with 10 errors and 112 warnings. No score was requested. Comparing source-file/rule pairs with the previous anime report found **no new source errors**. Generated development/build files account for many diagnostics.

- The additional error is in the production Firebase Web SDK bundle. That SDK includes local emulator token support; the recommendation server separately requires a verified RS256 token in production. Unsigned emulator tokens require explicit local configuration and the demo project. Authentication tests cover both paths.
- `.env.local` is ignored local configuration. This workspace has no Git metadata, so committed-secret history cannot be inferred. A separate check inspected 50 fresh browser artifacts and found none of the configured server credentials.
- Preference state is an editable draft initialized from saved values. The editor remounts on user/full timestamp changes in Settings and ranking changes on Home. Transactions preserve newer dismissals. Synchronizing every render would overwrite unsaved choices.
- The recommendation hook intentionally loads an authenticated endpoint in an effect. It deduplicates requests, caches by user, rejects stale responses, and prevents account-switch leakage. Browser and API checks cover saving, refresh, logout, and dismissal persistence.
- Metadata workers intentionally await one item at a time within four concurrent workers. Removing that await would defeat the concurrency limit.
- The reported SQL risk is a Firestore REST query path, not SQL. The user ID comes from verified Firebase claims and is checked for path separators.
- Array lookups are over at most eight selected genres or 200 dismissed IDs and a small card list. Complexity/export warnings are maintainability suggestions; no functional defect was found. No diagnostic was suppressed.

The raw report remains available in `ratings-recommendations-doctor.json`; the review does not claim a clean repository-wide scan.
