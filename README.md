# IPO Radar

A lightweight Indian IPO information dashboard with saved-PAN allotment checks, registrar detection, and a private encrypted PAN vault.

**Live site:** https://hardikladola.github.io/ipo/

## What is included

- IPO calendar dashboard for Mainboard and SME issues.
- Search, status filters, sorting, issue details, GMP and subscription fields when supplied by the data source.
- Automated IPO data refresh through GitHub Actions.
- Supabase authentication (email/password and Google sign-in).
- Private PAN vault: PAN values are encrypted server-side; the browser receives only labels, last four characters, and record IDs.
- Allotment checks for supported registrar integrations: KFin Technologies, MUFG Intime, Bigshare (subject to CAPTCHA), Skyline, Purva Sharegistry, and Maashitla.
- Official offer-document registrar detection and manual registrar links when automated lookup is unavailable.
- Allotment check history and conservative status mapping.

## Architecture

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | Static HTML/CSS/JavaScript | GitHub Pages dashboard |
| IPO data | `data/ipos.json` | Published IPO calendar snapshot |
| Data refresh | Python 3.12 + GitHub Actions | Fetch, validate, and commit IPO data |
| Authentication | Supabase Auth | Email and Google sign-in |
| Private data | Supabase Postgres + RLS | Encrypted PAN records and check history |
| Server | Supabase Edge Function `pan-vault` | Decrypt PAN only for a user-authorized lookup |

## Launch setup

### 1. GitHub Pages

In repository Settings → Pages:
- Source: **Deploy from a branch**
- Branch: **main**
- Folder: **/ (root)**

The site is published at https://hardikladola.github.io/ipo/.

### 2. IPO data automation

In repository Settings → Secrets and variables → Actions, add:

- `IPOGURU_API_KEY`: the API key issued by IPO Guru.

The workflow `.github/workflows/update-ipo-data.yml` runs six times daily (UTC schedule equivalent to 09:30, 11:30, 13:30, 15:30, 17:30 and 19:30 IST) and can also be run manually from Actions. If the key is absent or the provider changes its API, the workflow fails safely and preserves the last valid data file.

After setup, run **Update IPO data** manually once and confirm the run succeeds and `data/ipos.json` receives a fresh `updated_at` value.

### 3. Supabase

Project URL: `https://olgbojkqoxrnysucmkpk.supabase.co`

Required Edge Function secrets:
- `PAN_ENCRYPTION_KEY`: base64-encoded 32-byte key for AES-GCM encryption.
- `PAN_HASH_KEY`: base64-encoded 32-byte key for keyed PAN fingerprints.

Never put either key, a Supabase service-role key, or a PAN in frontend code, GitHub commits, screenshots, URLs, or support messages.

Deploy `supabase/functions/pan-vault/index.ts` as the `pan-vault` Edge Function. It intentionally uses `verify_jwt=false` only because it validates the bearer token with Supabase Auth inside the function. Do not remove that internal authentication check.

Apply migration `supabase/migrations/202612140001_secure_pan_vault.sql` to the production database. It removes browser-role table privileges and restricts PAN-table access to the service role. Confirm the migration is applied before accepting user PANs.

### 4. Authentication settings

In Supabase Authentication → URL Configuration:
- Site URL: `https://hardikladola.github.io/ipo/`
- Redirect URL: `https://hardikladola.github.io/ipo/**`

For Google sign-in, configure the OAuth client with:
- Authorized JavaScript origin: `https://hardikladola.github.io`
- Authorized redirect URI: `https://olgbojkqoxrnysucmkpk.supabase.co/auth/v1/callback`

Enable Google provider in Supabase and use the provider's real client ID and secret. Never commit the client secret.

### 5. Registrar coverage

See [Registrar coverage](docs/REGISTRAR-COVERAGE.md). A registrar being detected does not mean its automated lookup is supported. CAPTCHA, unpublished results, rate limits, and registrar-side changes must remain explicit "Could not verify" outcomes. Never solve or bypass CAPTCHA.

## Local validation

Requirements: Python 3.12+ and Node.js 20+.

```bash
python scripts/validate_release.py
```

This checks the published IPO data structure, duplicate identifiers, date/numeric fields, required frontend assets, and JavaScript syntax. GitHub Actions runs the same validation on pushes and pull requests.

## Before public launch

- [ ] Add `IPOGURU_API_KEY` and run the data-refresh workflow successfully. The repository currently has no recorded successful run of this new refresh workflow; the checked-in IPO snapshot may therefore become stale until this is completed.
- [ ] Confirm the PAN encryption and HMAC secrets exist in Supabase.\n- [ ] Enable leaked-password protection in Supabase Auth → Security / Password settings. The current Supabase security advisory reports this protection is disabled.
- [ ] Confirm the secure PAN migration is applied.
- [ ] Test email sign-up, email login, Google login, sign-out, and password recovery.
- [ ] Test adding, listing, and deleting a saved PAN using a consenting PAN owner.
- [ ] Test one real, already-published IPO on each automatic registrar integration.
- [ ] Verify that an unknown response, CAPTCHA, or no record is never displayed as "Not Allotted".
- [ ] Review the Privacy Policy and Terms with appropriate legal counsel before collecting public users' PAN data.

## Important limitations

IPO Radar is an independent information service and is not affiliated with SEBI, BSE, NSE, IPO registrars, or IPO Guru. Registrar web interfaces are not a universal public API and may change without notice. Automated lookup availability is registrar- and issue-specific. Do not treat GMP as a guaranteed listing price or any dashboard data as investment advice.

See [Privacy Policy](https://hardikladola.github.io/ipo/privacy.html), [Terms](https://hardikladola.github.io/ipo/terms.html), and [Third-party notices](THIRD_PARTY_NOTICES.md).
