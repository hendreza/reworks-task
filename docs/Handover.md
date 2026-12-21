# EOD Digest: handover

Version 2.0 · 21 December 2026

## What you have

The complete app in Python and TypeScript, its tests, an import for old data, and scripts to deploy, back up, restore and roll back on AWS. The first version is unchanged on `main`, and its hosted site and database were not touched.

- **Repository:** https://github.com/hendreza/reworks-task/tree/rebuild/python-typescript-aws (public). This link opens the new version; the repository's front page shows `main`, the first version
- **Live site:** https://52.0.193.122, with a user name and password from the owner, until 31 December 2026, 20:00 in Johannesburg
- **Recording:** [demo.mp4](demo.mp4), three minutes, recorded locally with a simulated LLM

## What is still open

| Goal | You provide | Then |
| --- | --- | --- |
| Hand in (H1) | The evaluator's contact | Send the repository link above and the live address. Send the site login separately, and never put it in the repository |

**Live extraction is on,** with the owner's Gemini key. To change the key, edit `/etc/reworks/app.env` on the server, then run `sudo systemctl restart reworks`.

**Two limits with the real model,** both described under [Live extraction](Verification.md#live-extraction):

- Batches of more than about 15 rows can be cut short by the free tier's limit per minute.
- A repeat blocker is missed when it is worded differently the next time. A day count at the end, such as "(day 3)", is ignored.

**Optional:** a D1 export of the old database and the old user ID whose batches should move. Without them the new app starts empty, and the old data stays where it is.

## Until and after 31 December

1. The server, its snapshots and **all saved data** are deleted at 18:00 UTC, and the address is released 15 minutes later. Copy a backup first if you want to keep anything, or extend the date. See [Temporary deployment](../deploy/README.md#temporary-deployment).
2. On 25 December, run `check.sh` to confirm that the certificate renewed by itself. A manual renewal worked on 21 December.
3. On 1 January, confirm that nothing is left, then run `terraform destroy` for the free leftovers. The Terraform state is on the owner's computer, in `deploy/terraform`.
4. Before using real updates, decide how long to keep batches and whether Gemini's free-tier data terms suit you.
