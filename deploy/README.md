# Deploy and operate on AWS Lightsail

One Lightsail server runs everything: Caddy (HTTPS, password, static files), one Uvicorn worker on `127.0.0.1:8000`, and SQLite in `/var/lib/reworks`. No domain is needed. Creating these resources costs money, so run Terraform only once the owner has approved it.

[What it costs](#what-it-costs) · [First deployment](#first-deployment) · [Releases and rollback](#releases-and-rollback) · [Certificates](#certificates) · [Backups and recovery](#backups-and-recovery) · [Temporary deployment](#temporary-deployment) · [Routine checks](#routine-checks)

## What it costs

Checked on 21 December 2026 for us-east-1. US dollars per month, before tax.

| Item | Choice | Cost |
| --- | --- | --- |
| Server | Bundle `micro_3_0`: Linux, 1 GB RAM, 2 vCPUs, 40 GB SSD, public IPv4, 2 TB transfer | $7.00 |
| Static IP | One, attached | $0 |
| Snapshots | Latest seven daily snapshots at $0.05/GB-month; after the first, only changed blocks are charged | $1–3 allowed; measure it |
| Certificate, domain | Let's Encrypt IP certificate; no domain | $0 |
| Budget alerts | Email alerts without budget actions | $0 |
| **Total** | | **about $8–10** |

Not included: tax, transfer above 2 TB, manual snapshots you keep ($0.05/GB-month), and any paid LLM use you turn on.

- A stopped server is charged at the full rate. Only deleting it stops the charge.
- A static IP left unattached for more than an hour costs $0.005 an hour.
- Alerts go out at $8 and $10 actual, and when the forecast passes $10. They count usage before free credits, and do not cap spending or stop anything.

Sources: [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/), [Lightsail FAQ](https://aws.amazon.com/lightsail/faq/), [billing FAQ](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html), [automatic snapshots](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-automatic-snapshots.html), [AWS Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/).

1 GB is a starting point, not a guarantee. If the server runs out of memory or restarts under normal use, record the figures from `check.sh` and propose the 2 GB bundle ($12, so about $13–15 in total) before changing it.

## First deployment

You need: AWS credentials and approval to create billable resources, Terraform 1.5+, Node.js 22.13+, an SSH key, the IP range you will connect from, and an address for cost alerts. A contact address for Let's Encrypt is optional.

1. **Create the server.**

   ```sh
   cd deploy/terraform
   cp terraform.tfvars.example terraform.tfvars   # fill in; ignored by Git
   aws lightsail get-bundles --region us-east-1 --query "bundles[?bundleId=='micro_3_0']"   # confirm $7
   terraform init && terraform plan -out=release.tfplan
   terraform apply release.tfplan                 # billable from here; prints public_ip
   cd ../..
   ```

   Keep `terraform.tfstate` safe: it holds no application secrets, but Terraform needs it.

2. **Prepare the server.** This installs Caddy and Certbot, creates the `reworks` user, sets the host firewall and limits log size.

   ```sh
   scp -r deploy ubuntu@PUBLIC_IP:
   ssh ubuntu@PUBLIC_IP sudo bash deploy/server-setup.sh YOUR_IP/32
   ```

3. **Fill in the two settings files on the server.** They are the only place secrets live.

   ```sh
   caddy hash-password --algorithm bcrypt   # asks for the password; prints the hash
   sudoedit /etc/reworks/caddy.env      # public IP, owner name, user name, hash in single quotes
   sudoedit /etc/reworks/app.env        # the same owner name; Gemini settings
   ```

   Set `GEMINI_FREE_TIER_CONFIRMED=true` only after checking in Google AI Studio that the key's project is on the free tier with quota for the model.

4. **Deploy, then get the certificate.** Until the certificate exists, port 80 serves only certificate challenges and redirects.

   ```sh
   deploy/deploy.sh ubuntu@PUBLIC_IP
   ssh ubuntu@PUBLIC_IP sudo bash deploy/issue-cert.sh
   ```

   `issue-cert.sh` tests against Let's Encrypt staging first, then issues the real certificate, tests renewal and confirms that the public address is trusted.

5. **Check it from your own computer**, not from the server.

   ```sh
   ip=PUBLIC_IP owner=OWNER_NAME
   code() { curl -s -o /dev/null -m 10 -w '%{http_code}\n' "$@"; }
   code "https://$ip/"                                            # 401: trusted HTTPS, password needed
   code "https://$ip/api/batches"                                 # 401
   code -H "X-Reworks-Owner: $owner" "https://$ip/api/batches"    # 401: a forged identity does not help
   code -u USER "https://$ip/api/batches"                         # 200 after the password
   code "http://$ip/"                                             # 308 to HTTPS
   code "http://$ip:8000/api/health"                              # 000: port closed
   ```

   Then open `https://PUBLIC_IP` in a browser, create the sample batch, and run one live batch. Record the results in [Verification.md](../docs/Verification.md).

## Releases and rollback

`deploy/deploy.sh ubuntu@PUBLIC_IP` builds the committed code on your computer, uploads it and runs `activate.sh` on the server. Activation checks the settings, backs up the database, applies migrations and health-checks the new release on a spare port. Only then does it switch. If the new release fails after the switch, it returns to the old one.

- **Roll back the application:** `ssh ubuntu@PUBLIC_IP sudo bash /opt/reworks/current/deploy/rollback.sh`. The database is not touched, so newer data stays.
- **Keep migrations backward compatible.** The old release runs against the new schema during a switch and after a rollback: add first, remove in a later release.
- **Undo a schema or data change:** this is a separate decision, because it loses everything saved since the backup. Roll back the application, then follow [Restore the database](#restore-the-database) with the backup taken before that release.
- Requests in progress get 60 seconds to finish. A longer batch is cut off; its finished rows are saved and the rest are shown as interrupted.

`deploy/rehearse.sh` runs activation, a refused bad release, rollback and restore on your own computer. After changing a Caddy file, run `deploy/test-proxy.sh` before releasing it.

## Certificates

Let's Encrypt issues certificates for IP addresses only in its short-lived profile, valid for about six days ([announcement](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability/)). Certbot's systemd timer checks for renewal twice a day. After each renewal, `cert-hook.sh` checks the address, copies the files where only Caddy can read them, and reloads Caddy.

`check.sh` fails when less than 48 hours remain. To respond:

```sh
sudo /snap/bin/certbot renew --cert-name reworks --dry-run      # shows why renewal fails
sudo tail -50 /var/log/letsencrypt/letsencrypt.log
curl -I http://PUBLIC_IP/.well-known/acme-challenge/test        # 404 is right; a timeout means port 80 is closed
sudo /snap/bin/certbot renew --cert-name reworks                # after fixing the cause
```

If the certificate does expire, browsers block the site until renewal works. Do not click through the warning or switch to a self-signed certificate: the password would no longer be protected.

## Backups and recovery

| When | What | Kept |
| --- | --- | --- |
| 00:30 UTC (02:30 Johannesburg) | Checked, consistent SQLite copy in `/var/lib/reworks/backups` | 7 |
| Before every release | The same copy | Counts towards the 7 |
| 01:00 UTC (03:00 Johannesburg), or within about 45 minutes after | Automatic Lightsail snapshot of the whole server | 7 days |

To change the times, edit `reworks-backup.timer` and `snapshot_time_utc`, and keep the backup first. When both succeed, at most about a day of data is lost. This is a target, not a guarantee. The local copies do not protect against losing the server; the snapshots do.

**Automatic snapshots are deleted with the server.** Before any planned replacement, take a manual snapshot. Delete it once the replacement has run for seven days and the owner agrees, because it is charged until then.

```sh
aws lightsail create-instance-snapshot --instance-name reworks-eod-digest \
  --instance-snapshot-name reworks-manual-$(date +%F)
```

### Restore the database

```sh
sudo ls -l /var/lib/reworks/backups
sudo bash /opt/reworks/current/deploy/restore.sh /var/lib/reworks/backups/reworks-DATE.sqlite
```

The app stops, the backup is checked and copied in, and the owner and row counts are printed. The replaced database stays beside it as `reworks.sqlite.before-restore-DATE`; delete that file when you no longer need it.

### Replace the server

1. If the old server still exists, take a manual snapshot (above) and leave the server alone until step 5.
2. Create the new server from a snapshot. Both servers are charged while both exist.

   ```sh
   aws lightsail create-instances-from-snapshot --instance-names reworks-eod-digest-2 \
     --availability-zone us-east-1a --bundle-id micro_3_0 --key-pair-name reworks-eod-digest-operator \
     --source-instance-name reworks-eod-digest --use-latest-restorable-auto-snapshot
   # or, from a manual snapshot: --instance-snapshot-name NAME, without the last two options
   aws lightsail put-instance-public-ports --instance-name reworks-eod-digest-2 --port-infos \
     fromPort=80,toPort=80,protocol=tcp fromPort=443,toPort=443,protocol=tcp \
     fromPort=22,toPort=22,protocol=tcp,cidrs=YOUR_IP/32
   ```

3. Connect to its temporary address. Restore the newest good backup if the live file is suspect, then compare the owners and counts with what you expect:

   ```sh
   app() { sudo systemd-run --quiet --wait --pipe --collect --uid=reworks --gid=reworks -p UMask=0077 \
     -p EnvironmentFile=/etc/reworks/app.env --working-directory=/opt/reworks/current/backend \
     /opt/reworks/current/.venv/bin/python -m "$@"; }
   app eod.maintenance counts
   ```

4. Move the static IP, so the address and certificate stay valid. Then renew the certificate if needed and run the checks.

   ```sh
   aws lightsail detach-static-ip --static-ip-name reworks-eod-digest-ip
   aws lightsail attach-static-ip --static-ip-name reworks-eod-digest-ip --instance-name reworks-eod-digest-2
   ssh ubuntu@PUBLIC_IP 'sudo /snap/bin/certbot renew --cert-name reworks; sudo bash /opt/reworks/current/deploy/check.sh'
   ```

5. Tell Terraform about the new server. Set `instance_name = "reworks-eod-digest-2"` in `terraform.tfvars`, then run the commands below. The plan must not replace or destroy the server or the static IP. Applying it turns automatic snapshots on for the new server. Delete the old server only after that, and only with approval.

   ```sh
   terraform state rm aws_lightsail_instance.app
   terraform import aws_lightsail_instance.app reworks-eod-digest-2
   terraform plan
   ```

## Temporary deployment

To put the app live for a limited time, set an end date in `terraform.tfvars`, in UTC:

```sh
delete_at = "2026-12-31T18:00:00Z"
```

At that time a schedule inside AWS deletes the server, and 15 minutes later releases the static IP. Both run again an hour later in case the first attempt fails. It does not depend on anyone's computer. The schedule is free at this volume.

**Everything on the server goes with it:** saved batches, backups and automatic snapshots. To keep the data, copy the newest file from `/var/lib/reworks/backups` first. Do not keep manual snapshots, because they would still be charged.

To end it early, run `aws lightsail delete-instance --instance-name reworks-eod-digest --force-delete-add-ons`, then `aws lightsail release-static-ip --static-ip-name reworks-eod-digest-ip`. To extend it, change the date and run `terraform apply` before the old date.

Afterwards, confirm that these print empty lists, then run `terraform destroy` to remove the free leftovers (key, budget, role and schedules):

```sh
aws lightsail get-instances --query 'instances[].name'
aws lightsail get-static-ips --query 'staticIps[].name'
aws lightsail get-instance-snapshots --query 'instanceSnapshots[].name'
```

## Bring over data from the old app

Skip this for a clean start, which is the default. The old hosted database may hold real batches; nothing here reads or changes it. If you can get a D1 export (a `.sql` dump or an SQLite file), copy it to the server and import one owner at a time, using the `app` function above:

```sh
sudo install -o reworks -m 0600 export.sql /var/lib/reworks/import.sql
sudo systemctl start reworks-backup
app eod.maintenance import-d1 /var/lib/reworks/import.sql --from-owner OLD_USER_ID --to-owner OWNER_NAME
app eod.maintenance counts
sudo rm /var/lib/reworks/import.sql
```

The import checks row counts, links, record contents and source text. It saves everything or nothing. Other owners' batches are counted and skipped, never reassigned.

## Where things are

| On the server | Path |
| --- | --- |
| Database | `/var/lib/reworks/reworks.sqlite`, with its `-wal` and `-shm` files |
| Backups | `/var/lib/reworks/backups` |
| Running release | `/opt/reworks/current` |
| Settings and secrets | `/etc/reworks/app.env`, `/etc/reworks/caddy.env` |
| Certificate served by Caddy | `/etc/reworks/certs` |
| App, Caddy and backup logs | `journalctl -u reworks -u caddy -u reworks-backup` |
| Certificate log | `/var/log/letsencrypt/letsencrypt.log` |

To look at the data, copy the newest backup to your computer and open the copy. It can be up to a day old, and it contains the source updates, so keep it out of the repository.

```sh
ssh ubuntu@SERVER_IP 'sudo sh -c "cat \$(ls -t /var/lib/reworks/backups/*.sqlite | head -1)"' > ~/reworks-copy.sqlite
sqlite3 -readonly ~/reworks-copy.sqlite
```

`batches` has one row per import, `updates` one per contractor update (`raw` is the source, `data` the validated record, `attempts` each LLM call), and `live_usage` counts live batches for the daily limit.

## Routine checks

Run `sudo bash /opt/reworks/current/deploy/check.sh` weekly. It covers the API, Caddy, backup age, certificate, trusted HTTPS, memory, restarts and disk.

After the first week, look at the AWS bill for four things: snapshot storage, manual snapshots still kept, transfer, and any unattached static IP.

**Logs** go to the system journal, limited to 200 MB or 14 days. Certbot keeps 14 log files. Request logs are off, and updates, keys and passwords are never logged. Failed rows are recorded in the database and shown in the app, not in the log.
