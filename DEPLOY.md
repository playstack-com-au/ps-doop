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
| `SIGNUP_EMAIL_DOMAINS`    | `playstack.com.au`: staff on this domain may make an account. Anyone else needs an invite (sign-up is invite only in production).    |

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

### Google sign-in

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
   `xms_edov` (email domain owner verified), and accept adding the Microsoft Graph `email` permission.
   Then add the optional claim `verified_primary_email` as well. Without them Microsoft does not
   say the address is verified, and a Microsoft sign-in cannot join the account an invite made.
5. API permissions: Microsoft Graph delegated `openid`, `profile`, `email`, `User.Read`.

| Variable                  | Value                                                                    |
| ------------------------- | ------------------------------------------------------------------------ |
| `MICROSOFT_CLIENT_ID`     | Application (client) id.                                                 |
| `MICROSOFT_CLIENT_SECRET` | The client secret's value.                                               |
| `MICROSOFT_TENANT_ID`     | `common` (the default) so any tenant can sign in; a tenant id limits it. |

### Proxy

Coolify's Traefik sits in front of the app. So that rate limits see the visitor's address rather
than the proxy's, set `AUTH_IP_HEADERS=x-forwarded-for` and `AUTH_TRUSTED_PROXIES` to the proxy's
address on the Docker network (Coolify → Servers → the proxy's container IP).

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
environment (compose forwards every one in this file) to try the bucket and mail.
