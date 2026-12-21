# EOD Digest: handover

Version 2.0 · 21 December 2026

## What you have

The complete app in Python and TypeScript, its tests, an import for old data, and scripts to deploy, back up, restore and roll back on AWS. The first version is unchanged on `main`, and its hosted site and database were not touched.

- **Repository:** https://github.com/hendreza/reworks-task (private)
- **Branch:** `rebuild/python-typescript-aws`
- **Recording:** [demo.mp4](demo.mp4), three minutes, recorded locally with a simulated LLM

## What is still open

| Goal | You provide | Then |
| --- | --- | --- |
| Prove live extraction (C2) | A Gemini key, after checking in Google AI Studio that its project is on the free tier with quota for `gemini-3.5-flash-lite` | Run the [live check](Verification.md#when-a-key-is-available) |
| Go live (N5) | See the list below | Follow [First deployment](../deploy/README.md#first-deployment) |
| Hand in (H1) | A decision on who may see the repository | In GitHub, open Settings, then Collaborators, and invite the evaluator with read access. They need a GitHub account. Nobody has been invited |

**For the AWS deployment:**

- Access to an AWS account, and approval to spend about $8–10 a month
- An SSH public key, and the IP range it will be used from
- An email address for cost alerts
- A user name and a long random password for the site; only its hash goes on the server
- An owner name, such as `reworks`. Keep it the same afterwards, because saved data belongs to it

The static IP is created during deployment. No domain is needed.

**Planned first deployment:** live until 31 December 2026, 20:00 in Johannesburg, then deleted automatically with all its data. See [Temporary deployment](../deploy/README.md#temporary-deployment).

**Optional:** a D1 export of the old database and the old user ID whose batches should move. Without them the new app starts empty, and the old data stays where it is.

## After going live

1. Record the address and the checks from [First deployment](../deploy/README.md#first-deployment) in [Verification.md](Verification.md).
2. Run a 50-row batch and then `check.sh`, to see how much of the 1 GB is used.
3. Check the first automatic backup, snapshot and certificate renewal. The renewal happens after about three days.
4. After a week, check the AWS bill as described in [Routine checks](../deploy/README.md#routine-checks).
5. Decide how long to keep batches, and whether Gemini's free-tier data terms suit real client updates.
