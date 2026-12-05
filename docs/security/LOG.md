# Pesara security log

Newest first. The weekly security agent adds an entry every Saturday; changes made by hand are logged here too.

## 2026-12-05 weekly review
- Checked: commits 51b09b9..11d5c7d (222 commits), gates: security lint fail then pass after fix, database tests pass, typecheck pass, app tests pass (40), dependency audit pass (no high or critical; 3 moderate in minimatch under Expo, fix needs a breaking Expo change)
- Found: five new security-definer functions (admin_overview, owner_board, money_in_by_day, order_weekly_minor, check_order_limits) used search_path = public instead of an empty path
- Found: the 3 Dec lock on investor and payroll helper functions was applied to the live database but never merged into main, so a rebuild from the repo would have left them open to signed-in members
- Found: the security lint did not yet know that log_refused_signin and public_track_record are allowed for visitors, and accepted any search_path
- Found: the daily self-check still lists 17 orders paid out without a signed agreement, owner overrides for unsigned payouts most days, and two new operations accounts (Iman Ochieng, Fatma Mohammed)
- Found: every public table has row-level security on; only allowed functions are open to visitors; no public storage buckets, no secrets, no inline scripts, no open redirects, no direct writes to the ledger lines
- Fixed: a071766 empty search_path on the five functions (applied live), helper lock added to the repo, lint allow-list and search_path rule, new database tests
- Left for Sidney: get the 17 unsigned agreements signed and stop using the unsigned-payout override; confirm Iman Ochieng and Fatma Mohammed should have operations access; delete the old security/lock-money-helpers branch on GitHub (its change is now in main)
- Later the same day (asked by Sidney): removed a broken supabase/node_modules link from the repo and made .gitignore cover links too

## 2026-12-01 set-up
- Checked: whole codebase and live database at commit 6f98dca.
- Found: no critical issues. Warnings: owner overrides during onboarding (expected), Rose Tala's order (ST-F3BD1A7B) paid out before her agreement was signed, two new staff accounts (Jamila Sophia, Fredrick Mukhebi).
- Fixed: added the daily database self-check (06:20 Nairobi, SMS to the owner on anything critical), the GitHub security gate (lint, secret scan, database tests, typecheck, dependency audit), website security headers and a contact-form flood guard.
- Left for Sidney: get Rose's agreement signed; consider an outside penetration test.
