# EOD Digest: security document

Version 2.0 · 21 December 2026

## Who can get in

This is a private tool for one owner. The old app trusted an identity header from ChatGPT's hosting. AWS has no such gateway, so version 2 replaces it:

1. Caddy is the only public entry. It serves HTTPS and asks for a user name and password for the page and every API route. Only certificate challenges are open, on port 80; everything else there redirects to HTTPS.
2. After the password check, Caddy overwrites the `X-Reworks-Owner` header with the configured owner. A value sent by a visitor is discarded.
3. The API listens on `127.0.0.1` only and rejects requests that do not carry exactly that one owner. It will not start without an owner configured. The host firewall and the Lightsail firewall both keep its port closed.
4. Every database query is limited to that owner.

If the API is ever reachable without Caddy in front, this protection is gone. Someone with shell access to the server can also bypass it.

## Data flow

The browser sends text to the API on the same address. The server splits the rows and, in live mode, sends each one to the selected LLM. It stores the source text, the checked record or a safe failure reason, and usage in SQLite. Summaries are built from stored records and never sent.

## Risks and controls

| Risk | Control | What remains |
| --- | --- | --- |
| Instructions hidden in an update | Fixed prompt; one row per request, passed as data; no tools or browsing; suspicious rows are flagged | A model can still get a fact wrong. People review before sharing |
| Malformed or contradictory output | Strict schema and consistency rules; one retry; failed rows listed | Valid but wrong output needs a person |
| Password guessing | bcrypt hash, HTTPS only | No lockout. Use a long random password |
| Script or SQL injection | React escaping, no raw HTML, parameterised queries, content security policy | A compromised browser extension |
| Requests from other sites | JSON only; cross-site and wrong-origin writes rejected; no CORS | |
| Leaked secrets | Keys and hash only in `/etc/reworks`, readable by root and the service; not in Git, builds, Terraform or logs | A server administrator can read them. Snapshots contain them too |
| Unexpected LLM cost | Paid providers refused on the server unless allowed; Gemini limited to listed models and confirmed free tier; no fallback; 10 live batches a day, not reset by deleting | The app cannot see Google's billing. Linking billing to the project can cause charges |
| Overload | Limits on body size, rows, length, time and parallel rows | One small server; no protection against a flood of traffic |
| Repeated requests | A unique key per request, enforced by the database | A new import is a new batch |
| Expired certificate | Automatic renewal at half of its six-day life; `check.sh` warns below 48 hours | Nobody is alerted unless the check is run |
| Lost data | Checked daily copy, daily snapshot, tested restore | Up to about a day of data |

## Sensitive content

- Updates can contain personal and client information, including absence through illness. They are stored unencrypted by the app; disk protection is AWS's.
- In live mode the selected provider receives each update. **Google may use free-tier inputs to improve its products.** Decide whether that is acceptable before using real updates.
- The database's `logs` table holds failures with a fixed message, never update text, model output or keys. Only requests that pass the owner check can add request failures to it. Entries stay when a batch is deleted.
- Copies of the live database in `database/` contain updates. Git ignores them; delete them when you are done.
- Application and proxy logs contain no request bodies, updates, keys, passwords or password hashes. Caddy's packaged service would print the hash at startup, so `server-setup.sh` turns that off and `check.sh` looks for it. Provider error text is not stored or shown.
- Deleting a batch removes its rows from the live database. Copies stay in backups and snapshots for about seven days, and in manual snapshots until those are deleted.
- There is no automatic deletion of old batches. Choose a retention period before regular use.

## Not claimed

No penetration test, compliance certification or guarantee against prompt injection. [Verification.md](Verification.md) shows what was tested. After changing the password, restart Caddy and store the new hash only in `/etc/reworks/caddy.env`.

Provider references, checked 21 December 2026: [Gemini pricing and data use](https://ai.google.dev/gemini-api/docs/pricing), [Gemini billing](https://ai.google.dev/gemini-api/docs/billing), [Caddy basic authentication](https://caddyserver.com/docs/caddyfile/directives/basic_auth).
