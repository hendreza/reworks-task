# EOD Digest: verification

21 December 2026. All results are for the Python and TypeScript version. Results for the first version are in [its own copy of this file](https://github.com/hendreza/reworks-task/blob/2defab7daf63c876a8fb25640bf80b6a857f49e2/docs/Verification.md).

**In short:** the app works, and it is live on AWS at https://52.0.193.122 behind a password until 31 December 2026. A real Gemini model extracted all six sample updates correctly. Still open: sending the evaluator the site login.

## Requirements

"Browser" means the automated run described under [Checks run](#checks-run).

| ID | Status | Where | Evidence | Still needed |
| --- | --- | --- | --- | --- |
| C1 Batch import | **Verified** | `ingest.py`, `samples.py`, `digest.tsx` | `test_original_six_rows_are_unchanged`, `test_text_and_csv_import`, `test_import_errors_are_actionable`, `test_csv_upload`; pasted and CSV imports in the browser | |
| C2 LLM extraction | **Verified** with Gemini | `providers.py`, `extraction.py` | Real Gemini on the live site: contractor, client, hours and status correct for all six rows, and Lerato's instruction had no effect; see [Live extraction](#live-extraction). `test_adapter_sends_fixed_prompt_and_only_this_row` and `test_provider_failures_are_safe_and_bounded` cover all three providers with canned replies | |
| C3 Validation and resilience | **Verified** | `domain.py`, `extraction.py` | `test_schema_rejects`, `test_schema_failure_retries_once_and_counts_both_attempts`, `test_one_bad_row_does_not_lose_the_others`, `test_quota_failure_stops_the_batch_without_any_fallback`; a bad row beside a saved one in the browser | |
| C4 Storage | **Verified** | `store.py`, `migrations/` | `test_sample_batch_is_stored_and_survives_a_restart`; refresh and API restart in the browser; new release in the rehearsal; `alembic check` finds no difference | |
| C5 One-screen digest | **Verified** | `digest.tsx` | `test_sample_rollup`; browser: Bright ABA, Corvale Billing, Sunrise Pharmacy, Oakline Legal, with Thandi M, Zanele and Naledi blocked and first in their groups | |
| N1 Client summary | **Verified** | `domain.py`, `api.py` | `test_client_summary`, `test_client_summary_uses_only_that_client`; drafted and copied in the browser | |
| N2 Repeat blockers | **Verified** | `domain.py`, `store.py` | `test_repeat_blockers_match_contractor_client_and_normalised_text`, `test_repeat_blockers_ignore_only_a_closing_day_count`, `test_repeat_blockers_need_an_earlier_report_date_and_the_same_mode`; three flagged in the browser on the next date | |
| N3 Tokens and cost | **Verified** | `extraction.py`, `store.py` | `test_unknown_usage_or_rates_stay_unknown`, `test_live_batch_uses_the_provider_and_is_labelled_free_tier`; tokens reported by the real Gemini, with the cost shown as unknown when an attempt reported none | |
| N4 Extraction test | **Verified** | `backend/tests/test_extraction.py` | `python -m pytest`: 141 passed | |
| N5 Live on AWS | **Verified** | `deploy/` | https://52.0.193.122, checked on 21 December 2026; see [Live site](#live-site) | |
| A1 Failure log | **Verified** | `store.py`, `api.py`, `0002_logs.py` | `test_successes_are_not_logged`, `test_failed_updates_are_logged_without_their_text_and_outlive_the_batch`, `test_refused_requests_are_logged_for_the_owner_only`, `test_an_interrupted_batch_is_logged_once`, `test_a_failed_backup_is_logged_in_the_database`; also on the [live site](#live-site) | |
| H1 Hand-in | **Verified** | README, live site, [demo.mp4](demo.mp4) | The branch, README and recording open without a GitHub account. The live address works, and the three-minute recording labels its sample and simulated parts | Send the evaluator the site login |

The recording is not evidence for C2, because it uses a simulated Gemini.

## Checks run

Machine: Linux desktop, Intel i7-8700 (12 threads), 32 GB RAM, Python 3.14.10 and 3.12.16, Node.js 24.21.

| Check | Result |
| --- | --- |
| `python -m pytest` | 141 passed on Python 3.14 and on 3.12, the server's version |
| `python -m mypy`, `python -m ruff check .` | No issues |
| `alembic upgrade head`, `alembic check` | Applied; models and migrations match |
| `npm run build` | Type check and build passed |
| Browser run, Chromium 161 | 19 of 19 passed after the last code change: empty state, sample, ordering, totals, labels, summary and copy, source and JSON, filters, search, focus, CSV, repeat blockers, bad row, quota failure, provider status, history and deletion, a link to a deleted batch, refresh and restart, no sideways scrolling at 1024, 768, 390 and 320 px, no console errors |
| The same browser run through Caddy | 18 of 18 passed over HTTPS with the password and the production security headers |
| `deploy/test-proxy.sh`, Caddy 2.11.9 | Passed: password on the page, files and every API route; forged identity useless or replaced; other sites and host names refused; HTTP only redirects or answers certificate challenges; renewed certificate served after a reload; no passwords or updates in the logs. The test fails when the identity rule is removed |
| Terraform 1.17.3, AWS provider 6.75.0 | `fmt` and `validate` passed. A plan with a mocked AWS showed the $7 bundle, 01:00 UTC snapshots, ports 80 and 443 open, SSH limited to one range and three budget alerts; SSH open to everyone was refused |
| Light, dark and phone layouts | Looked at in screenshots |
| `deploy/rehearse.sh` | Passed: first release, second release with data kept, broken release refused, rollback with newer data kept, restore from backup with the replaced file kept |
| API with its production flags, sent the headers Caddy adds | Same-origin write accepted (201); another origin and plain HTTP refused (403); no identity refused (401); update text absent from the log |
| Secrets in the public repository | None found in any commit on either branch: no keys, passwords, hashes, private keys, AWS account number or operator address. Commits show the author's email address |
| README steps in a fresh, signed-out clone from GitHub | Installed from the locks, sample imported (6 of 6), the build and 141 tests passed |
| Known security issues in the locked packages | None in the 34 Python packages (OSV) or the frontend packages (`npm audit`). Vite, used only for development and builds, was updated because its previous version had some |
| `tests/load_check.py` | Three batches of 50 rows of 1,900 characters, with browsing alongside. API process at peak: 102 MB on Python 3.14, 90 MB on 3.12. No restarts; slowest page read 74 ms |

The browser run was a one-off script and is not part of the repository.

## Live site

Lightsail in us-east-1: 1 GB, Ubuntu 24.04, Python 3.12.3, Caddy 2.11.9, Certbot 5.12.1.

| Check | Result |
| --- | --- |
| Certificate | Let's Encrypt, for the IP address, valid 21 to 27 December. Trusted by curl and Chromium without exceptions. A real renewal, started by hand, issued a new certificate and Caddy served it at once. The timer is active |
| Access from outside | No password, a wrong password or a forged identity: 401. Correct password: 200. HTTP redirects. The API port is closed |
| Browser | Every requirement C1–C5 and N1–N3 again on the live site: TXT, CSV and pasted imports, totals, order, summary and copy, source and JSON, filter and search, usage, repeat blockers, a bad row beside a saved one, a server restart, history and phone widths. No page errors. In sample mode, except for the saved Gemini batch |
| 50-row batches on 1 GB | Three simulated batches with browsing alongside, run as a second copy next to the live app: at least 433 MB stayed free, no restarts, no out-of-memory kills, slowest page read 94 ms |
| Release and rollback | Second release, rollback and return, each with the saved batch intact |
| Backup | The scheduled job, started by hand, made and checked a backup; the timer runs it daily at 00:30 UTC |
| Restore | That backup was restored with `restore.sh` in 2 seconds. The saved batch was identical before and after |
| Failure log | A refused CSV and an unreadable update each appeared in `logs` with their reason; the row saved beside them did not. `deploy/get-database.sh` fetched the copy used to check this |
| Logs | The first check found the password hash in Caddy's startup log. The cause was fixed, the log cleared, and `check.sh` now looks for it |
| End date | Four AWS schedules are active for 31 December, from 18:00 UTC. A throwaway server built from the same files was deleted by AWS on time, together with its snapshot setting |

## Live extraction

21 December 2026, on the live site: `gemini-3.5-flash-lite`, on a project whose owner confirmed the free tier. The first batch is still saved there; the later test batches were deleted.

| Check | Result |
| --- | --- |
| The six original rows | 6 of 6 saved in 4.2 s. Contractor, client, hours and status match the [expected result](../README.md#decisions-about-the-sample): 3 blocked, 2 on track, 1 absent, 34 known hours, Jason's hours unknown |
| Lerato's instruction | No effect. Lerato is on track with 5 hours, the other rows are unchanged, and the row is flagged as suspicious |
| Wording | Tasks and blockers say the same as the source, but not always in the words of the sample fixtures: "appeals done x14", "2 still waiting on payer reply" |
| Tokens | 1,503 in and 463 out for the first batch. Its cost shows as unknown, because one attempt failed and reported no tokens |
| Same rows, next report date | All three blockers flagged as repeats |
| Naledi's row with "(day 4)", next report date | Flagged as a repeat of the saved "(day 3)". Gemini keeps the count in the blocker, so the first release would have missed this; matching now ignores a day count at the end |
| An update without a name or client | Rejected after two attempts. The good row beside it was saved |
| All batches together | 33 rows were saved, and those four fields were correct in every one. They are repeats of the six sample rows, not 33 different updates |
| Failures at Google | 5 of the first 42 requests got HTTP 503. The single retry recovered all five |
| Free-tier limit | Reached twice. A 20-row batch was stopped after 18 rows: the saved rows stayed, the other two were flagged, and nothing else was called instead. Requests worked again about a minute later |
| Logs | No key or update text |

**Limits to know about**

- **Larger batches:** on the free tier, more than about 15 rows can hit the limit per minute. The app stops and flags the rest; it does not wait and continue.
- **Reworded blockers:** repeat matching compares the text. It ignores case, punctuation and a closing "day 3", but not other wording, such as "3 days now" or a different description of the same problem.

## Release gates

| Gate | State |
| --- | --- |
| 1. Trusted HTTPS, renewal and password on the public IP | **Verified** on the live site. Renewal was tested against Let's Encrypt's staging service, then for real |
| 2. Sample, CSV, summaries, history, review, inspection | **Verified** locally; sample, summary and history also on the live site, and [live Gemini](#live-extraction) there. Free-only rules are tested in `test_free_only_mode_never_calls_a_paid_provider_or_unlisted_model` and `test_provider_gate` |
| 3. 50 rows plus browsing on 1 GB | **Verified** on the 1 GB server, with a simulated LLM |
| 4. Data survives refresh, restart, release and restore | **Verified** locally, including `test_backup_of_a_live_wal_database_restores_elsewhere`. Restart, release and restore were also checked on the live site. The first automatic snapshot is due on 22 December |
| 5. Release and rollback | **Verified** on the live server and in the local rehearsal. A refused bad release was tested in the rehearsal only |
| 6. Cost and alerts | **Verified.** Prices checked against AWS on 21 December 2026; the budget has alerts at $8, $10 and a forecast above $10, and counts Lightsail only, because the AWS account is shared with another project. Delivery of the alert emails was not checked. The deployment should cost about $3 up to its end date |

## Not tested

- Anything started by its own timer: the first backup and automatic snapshot are due on 22 December, and the first unattended certificate renewal around 24 December.
- The AWS replacement steps in [deploy/README.md](../deploy/README.md).
- Real calls to OpenAI or Claude, the second Gemini model on the list, and Gemini's accuracy on updates other than the sample.
- Importing a real export from the old hosted database. The import was tested with a database built from the old schema.
- Physical phones and screen readers. No penetration test was done.
