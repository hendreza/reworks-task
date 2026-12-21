# EOD Digest: verification

21 December 2026, branch `rebuild/python-typescript-aws`. All results are for the Python and TypeScript version. Results for the first version are in this file's history on `main`.

**In short:** the app works locally, from import to restore. Not yet done: a call to a real LLM, and a deployment to AWS.

## Requirements

"Browser" means the automated run described under [Checks run](#checks-run).

| ID | Status | Where | Evidence | Still needed |
| --- | --- | --- | --- | --- |
| C1 Batch import | **Verified** | `ingest.py`, `samples.py`, `digest.tsx` | `test_original_six_rows_are_unchanged`, `test_text_and_csv_import`, `test_import_errors_are_actionable`, `test_csv_upload`; pasted and CSV imports in the browser | |
| C2 LLM extraction | **Implemented; verification pending** | `providers.py`, `extraction.py` | `test_adapter_sends_fixed_prompt_and_only_this_row` and `test_provider_failures_are_safe_and_bounded` for all three providers, with canned replies | One batch with a real Gemini key on a confirmed free-tier project, including Lerato's row |
| C3 Validation and resilience | **Verified** | `domain.py`, `extraction.py` | `test_schema_rejects`, `test_schema_failure_retries_once_and_counts_both_attempts`, `test_one_bad_row_does_not_lose_the_others`, `test_quota_failure_stops_the_batch_without_any_fallback`; a bad row beside a saved one in the browser | |
| C4 Storage | **Verified** | `store.py`, `migrations/` | `test_sample_batch_is_stored_and_survives_a_restart`; refresh and API restart in the browser; new release in the rehearsal; `alembic check` finds no difference | |
| C5 One-screen digest | **Verified** | `digest.tsx` | `test_sample_rollup`; browser: Bright ABA, Corvale Billing, Sunrise Pharmacy, Oakline Legal, with Thandi M, Zanele and Naledi blocked and first in their groups | |
| N1 Client summary | **Verified** | `domain.py`, `api.py` | `test_client_summary`, `test_client_summary_uses_only_that_client`; drafted and copied in the browser | |
| N2 Repeat blockers | **Verified** | `domain.py`, `store.py` | `test_repeat_blockers_match_contractor_client_and_normalised_text`, `test_repeat_blockers_need_an_earlier_report_date_and_the_same_mode`; three flagged in the browser on the next date | |
| N3 Tokens and cost | **Verified** | `extraction.py`, `store.py` | `test_unknown_usage_or_rates_stay_unknown`, `test_live_batch_uses_the_provider_and_is_labelled_free_tier`; token counts were simulated | |
| N4 Extraction test | **Verified** | `backend/tests/test_extraction.py` | `python -m pytest`: 131 passed | |
| N5 Live on AWS | **Blocked** | `deploy/` | Scripts rehearsed locally, see below. Nothing is deployed | AWS access and approval to create billable resources |
| H1 Hand-in | **Implemented; verification pending** | README, [demo.mp4](demo.mp4) | A real three-minute recording of the running app, with sample and simulated parts labelled | Push the branch and give the evaluator access |

The recording meets the brief's hand-in option. It does not complete N5, and nothing in it verifies C2.

## Checks run

Machine: Linux desktop, Intel i7-8700 (12 threads), 32 GB RAM, Python 3.14.10 and 3.12.16, Node.js 24.21.

| Check | Result |
| --- | --- |
| `python -m pytest` | 131 passed on Python 3.14 and on 3.12, the server's version |
| `python -m mypy`, `python -m ruff check .` | No issues |
| `alembic upgrade head`, `alembic check` | Applied; models and migrations match |
| `npm run build` | Type check and build passed |
| Browser run, Chromium 161 | 18 of 18 passed: empty state, sample, ordering, totals, labels, summary and copy, source and JSON, filters, search, focus, CSV, repeat blockers, bad row, quota failure, provider status, history and deletion, refresh and restart, no sideways scrolling at 1024, 768, 390 and 320 px, no console errors |
| The same browser run through Caddy | 18 of 18 passed over HTTPS with the password and the production security headers |
| `deploy/test-proxy.sh`, Caddy 2.11.9 | Passed: password on the page, files and every API route; forged identity useless or replaced; other sites and host names refused; HTTP only redirects or answers certificate challenges; renewed certificate served after a reload; no passwords or updates in the logs. The test fails when the identity rule is removed |
| Terraform 1.17.3, AWS provider 6.75.0 | `fmt` and `validate` passed. A plan with a mocked AWS showed the $7 bundle, 01:00 UTC snapshots, ports 80 and 443 open, SSH limited to one range and three budget alerts; SSH open to everyone was refused |
| Light, dark and phone layouts | Looked at in screenshots |
| `deploy/rehearse.sh` | Passed: first release, second release with data kept, broken release refused, rollback with newer data kept, restore from backup with the replaced file kept |
| API with its production flags, sent the headers Caddy adds | Same-origin write accepted (201); another origin and plain HTTP refused (403); no identity refused (401); update text absent from the log |
| README steps in a fresh clone | Installed from the locks, sample imported (6 of 6), 131 tests and the build passed |
| `tests/load_check.py` | Three batches of 50 rows of 1,900 characters, with browsing alongside. API process at peak: 102 MB on Python 3.14, 90 MB on 3.12. No restarts; slowest page read 74 ms |

The browser run was a one-off script and is not part of the repository.

## Release gates

| Gate | State |
| --- | --- |
| 1. Trusted HTTPS, renewal and password on the public IP | **Blocked** for the public certificate and its renewal, which need a server. The password and identity rules are **verified** locally with the real Caddy files (`deploy/test-proxy.sh`) and in the API (`test_requests_without_the_proxy_identity_are_rejected`) |
| 2. Sample, CSV, summaries, history, review, inspection | **Verified** locally. Live Gemini pending. Free-only rules are tested in `test_free_only_mode_never_calls_a_paid_provider_or_unlisted_model` and `test_provider_gate` |
| 3. 50 rows plus browsing on 1 GB | **Pending on the server.** At most 102 MB was measured on a 32 GB desktop, without Caddy or the operating system, so it is not a 1 GB test |
| 4. Data survives refresh, restart, release and restore | **Verified** locally, including `test_backup_of_a_live_wal_database_restores_elsewhere`. The backup timer and snapshots have not run on a server |
| 5. Release and rollback | **Verified** in the local rehearsal, which replaces systemd with a stand-in and leaves out Caddy, certificates, file ownership and firewalls |
| 6. Cost and alerts | **Prepared.** Prices checked against AWS pages on 21 December 2026; the budget is in Terraform but not created |

## Not tested

- A Let's Encrypt certificate. The local test used a throwaway certificate authority.
- A Terraform plan or apply against a real AWS account.
- `server-setup.sh`, `issue-cert.sh`, `cert-hook.sh`, `check.sh`, the systemd units and the firewalls.
- The AWS replacement steps in [deploy/README.md](../deploy/README.md).
- Real calls to Gemini, OpenAI or Claude, and so the accuracy of any model.
- Importing a real export from the old hosted database. The import was tested with a database built from the old schema.
- Physical phones and screen readers. No penetration test was done.

## When a key is available

Run the six original rows in live mode. Compare every field with the [expected result](../README.md#decisions-about-the-sample), confirm that Lerato's instruction changed nothing, and note the model, date and reported tokens here. Record what came back, even if it is wrong.
