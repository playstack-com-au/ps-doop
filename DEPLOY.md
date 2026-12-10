# Deploying Playstack Canvas (Coolify)

Playstack Canvas runs as one container built from the `Dockerfile` in this repository, beside a
PostgreSQL 16 database and a Cloudflare R2 bucket. The app serves the web client, the API, the
WebSocket room and the MCP server on one port, 4400. It runs its own database migrations at boot.

## 1. Services in Coolify

1. **Database.** Add a PostgreSQL 16 resource. Copy its internal connection string for `DATABASE_URL`.
2. **App.** Add a resource from this Git repository with the **Dockerfile** build pack.
   - Port: `4400`. Domain: `https://canvas.playstack.com.au`.
   - Health check path: `/healthz`.
   - Stop grace period: 20 seconds or more (the server writes what it has waiting for up to 15 s).
   - Coolify's proxy carries WebSockets with no extra settings.
3. **Bucket.** In Cloudflare, create an R2 bucket (for example `playstack-canvas`) and an R2 API
   token with Object Read and Write on that bucket alone.

No volume is needed on the app: everything lives in Postgres and the bucket.

## 2. Environment variables

Set these on the app resource. Mark the secrets as secret. Nothing else is needed; every other
variable in `.env.example` is optional.

### Required

| Variable                  | Value                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`            | The Postgres connection string from step 1, `postgres://user:password@host:5432/db`.                                                 |
| `BETTER_AUTH_URL`         | `https://canvas.playstack.com.au`, the public origin, no trailing slash. Links in emails and OAuth redirects are built on it.        |
| `BETTER_AUTH_SECRET`      | A long random string: `openssl rand -hex 32`. Signs sessions and invite links; changing it signs everyone out and voids invites.     |
| `SECRETS_ENCRYPTION_KEYS` | `k1:<key>`, where `<key>` is `openssl rand -base64 32`. Seals stored credentials. To rotate, put the new key first: `k2:new,k1:old`. |
| `ADMIN_EMAILS`            | Comma-separated staff addresses that get the admin role, e.g. `christiaan@playstack.com.au`.                                         |
| `STAFF_EMAIL_DOMAINS`     | `playstack.com.au`: staff, who sign in with Microsoft and keep Admin → Clients. Anyone else needs an invite and is a client account. |

### Bucket (Cloudflare R2)

| Variable              | Value                                                                   |
| --------------------- | ----------------------------------------------------------------------- |
| `BUCKET`              | The bucket's name, e.g. `playstack-canvas`.                             |
| `ENDPOINT`            | `https://<account id>.r2.cloudflarestorage.com` (R2 → bucket → S3 API). |
| `ACCESS_KEY_ID`       | The R2 API token's access key id.                                       |
| `SECRET_ACCESS_KEY`   | The R2 API token's secret access key.                                   |
| `REGION`              | `auto` (the default; R2 ignores it).                                    |
| `S3_FORCE_PATH_STYLE` | Leave unset for R2. `true` for MinIO or another self-hosted S3 server.  |

Without `BUCKET` uploads go to `./data/assets` inside the container and are lost on redeploy.

### Email (Resend over SMTP)

Sign-in codes, invites and account emails go out by SMTP. In Resend, verify the sending domain
(`playstack.com.au`) and make an API key with sending access.

| Variable      | Value                                                                        |
| ------------- | ---------------------------------------------------------------------------- |
| `SMTP_HOST`   | `smtp.resend.com`                                                            |
| `SMTP_PORT`   | `2587` (STARTTLS; Coolify hosts often block 25 and 587 outbound).            |
| `SMTP_SECURE` | `false` (the connection upgrades with STARTTLS on 2587).                     |
| `SMTP_USER`   | `resend`                                                                     |
| `SMTP_PASS`   | The Resend API key.                                                          |
| `EMAIL_FROM`  | `Playstack Canvas <canvas@playstack.com.au>`, on the domain Resend verified. |

Optional: `FEEDBACK_EMAIL` (where the in-app Feedback button sends notes; unset hides it) and
`NOTIFICATION_EMAILS=true` (the "shared with you" email and comment digests; off by default so
clients hear from Playstack, not the app).

`STAFF_EMAIL_DOMAINS` replaces `SIGNUP_EMAIL_DOMAINS`: while it is set, `SIGNUP_EMAIL_DOMAINS` is ignored (the
server says so at boot), so leave it out. Sign-up is invite only whatever `SIGNUP_INVITE_ONLY` says.

### Google sign-in

Not offered while `STAFF_EMAIL_DOMAINS` is set: the client portal signs in with Microsoft, an emailed code or a
password, and a Google sign-in is refused. The rest of this section is for a server without the portal.

In Google Cloud Console → APIs & Services → Credentials, make an OAuth client of type **Web
application**, with the authorised redirect URI
`https://canvas.playstack.com.au/api/auth/callback/google`.

| Variable               | Value                    |
| ---------------------- | ------------------------ |
| `GOOGLE_CLIENT_ID`     | The OAuth client id.     |
| `GOOGLE_CLIENT_SECRET` | The OAuth client secret. |

### Microsoft sign-in (Entra ID)

In the Entra admin centre → App registrations → New registration:

1. Supported account types: **Accounts in any organizational directory and personal Microsoft
   accounts** (clients sign in from their own tenants).
2. Redirect URI, platform **Web**: `https://canvas.playstack.com.au/api/auth/callback/microsoft`.
3. Certificates & secrets → New client secret. Copy the value (not the id).
4. **Token configuration → Add optional claim → ID token**: tick `email` and
   `verified_primary_email`, and accept adding the Microsoft Graph `email` permission.
   `verified_primary_email` is what tells the app the address is proven; without it a Microsoft
   sign-in cannot join the account an invite made. (`xms_edov` does no harm but is not read.)
   Microsoft fills it only for work or school accounts with a primary mailbox address: a person on
   a personal Microsoft account signs in with the emailed code instead.
5. API permissions: Microsoft Graph delegated `openid`, `profile`, `email`, `User.Read`.

| Variable                  | Value                                                                    |
| ------------------------- | ------------------------------------------------------------------------ |
| `MICROSOFT_CLIENT_ID`     | Application (client) id.                                                 |
| `MICROSOFT_CLIENT_SECRET` | The client secret's value.                                               |
| `MICROSOFT_TENANT_ID`     | `common` (the default) so any tenant can sign in; a tenant id limits it. |

Keep `common` with the client portal: clients sign in from their own tenants, and staff are told apart by their
verified `playstack.com.au` address, not by tenant. Once Microsoft is set up, staff can no longer sign in with a
password or a code.

### Proxy

Coolify's Traefik sits in front of the app. So that rate limits see the visitor's address rather
than the proxy's, set `AUTH_IP_HEADERS=x-real-ip`: Traefik replaces that header with the address it
received the request from. Leave `AUTH_TRUSTED_PROXIES` unset. If Cloudflare's proxy (the orange
cloud) is in front of Traefik, use `AUTH_IP_HEADERS=cf-connecting-ip` instead.

## 3. First deploy

1. Deploy. The log ends with the server listening on 4400; migrations run before that.
2. Open `https://canvas.playstack.com.au`, sign up with an `ADMIN_EMAILS` address and confirm the
   code from the email. That account is an admin.
3. Check `https://canvas.playstack.com.au/healthz` answers 200 and upload an image to a canvas to
   check the bucket (the object appears in R2).

## 4. Trying the image locally

```bash
docker compose up --build
```

runs the app on http://localhost:4400 with its own Postgres. Pass the variables above through the
environment (compose forwards every one in this file, plus `AUTH_IP_HEADERS`, `FEEDBACK_EMAIL` and
`NOTIFICATION_EMAILS`) to try the bucket and mail.
