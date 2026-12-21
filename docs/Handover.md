# EOD Digest: handover

Version 2.0 · 21 December 2026

## What you have

The complete app in Python and TypeScript, its tests, an import for old data, and scripts to deploy, back up, restore and roll back on AWS. The first version is unchanged on `main`, and its hosted site and database were not touched.

- **Repository:** https://github.com/hendreza/reworks-task (private)
- **Branch:** `rebuild/python-typescript-aws`
- **Live site:** https://52.0.193.122, with a user name and password from the owner, until 31 December 2026, 20:00 in Johannesburg
- **Recording:** [demo.mp4](demo.mp4), three minutes, recorded locally with a simulated LLM

## What is still open

| Goal | You provide | Then |
| --- | --- | --- |
| Prove live extraction (C2) | A Gemini key, after checking in Google AI Studio that its project is on the free tier with quota for `gemini-3.5-flash-lite` | Run the [live check](Verification.md#when-a-key-is-available) |
| Hand in (H1) | A decision on who may see the repository | In GitHub, open Settings, then Collaborators, and invite the evaluator with read access. They need a GitHub account. Nobody has been invited. For the live site, send the address and the login separately |

**To turn on live extraction on the server,** add the key and the confirmation to `/etc/reworks/app.env`, then run `sudo systemctl restart reworks`.

**Optional:** a D1 export of the old database and the old user ID whose batches should move. Without them the new app starts empty, and the old data stays where it is.

## Until and after 31 December

1. The server, its snapshots and **all saved data** are deleted at 18:00 UTC, and the address is released 15 minutes later. Copy a backup first if you want to keep anything, or extend the date. See [Temporary deployment](../deploy/README.md#temporary-deployment).
2. Around 24 December, run `check.sh` to confirm that the certificate renewed.
3. On 1 January, confirm that nothing is left, then run `terraform destroy` for the free leftovers. The Terraform state is on the owner's computer, in `deploy/terraform`.
4. Before using real updates, decide how long to keep batches and whether Gemini's free-tier data terms suit you.
