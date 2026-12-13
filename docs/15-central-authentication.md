# Central authentication and identity

Mizan AI Hub owns Mizan account identity. Google is only the external identity provider:
it proves who the browser user is, and every tenant, role, product and authorization
decision is made by Mizan, server-side, from the database.

This is a small, reusable foundation - not an identity federation platform. It does not
accept arbitrary IdPs, does not store Google passwords or Google tokens, and does not grant
product access merely because a user signed in.

## What already existed

- Email-verified sign-in (`/v1/account/login` → `/v1/account/verify`) and tenant-scoped API
  keys (`src/lib/auth.js`).
- Hashed session tokens in `customer_sessions` with the `__Host-mizan-hub` cookie
  (`Secure; HttpOnly; SameSite=Lax`).
- `tenants` and `commercial_accounts` (email ↔ tenant). No memberships, roles or product
  entitlements.

No OAuth/OIDC provider existed, so nothing was replaced. The central auth layer reuses
`tenants` and `customer_sessions`; it adds identity, membership, entitlement and the
authorization-code contract in migration `0107_central_auth.sql`.

## Google Cloud configuration

1. Create a project in the Google Cloud Console and configure the OAuth consent screen
   (External, with the `openid`, `email`, `profile` scopes).
2. Create an OAuth 2.0 Client ID of type **Web application**.
3. Add an **Authorized redirect URI** that exactly matches `GOOGLE_REDIRECT_URI`, e.g.
   `https://ai.mizanconsult.com/auth/google/callback`. Google requires exact matching.
4. Copy the client ID and client secret into Worker secrets (never into the repository):

```sh
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REDIRECT_URI   # e.g. https://ai.mizanconsult.com/auth/google/callback
```

| Variable | Required | Purpose |
|---|---|---|
| `GOOGLE_CLIENT_ID` | for Google sign-in | OAuth client id; also the ID-token audience. |
| `GOOGLE_CLIENT_SECRET` | for Google sign-in | Exchanged server-side only; never sent to a browser. |
| `GOOGLE_REDIRECT_URI` | for Google sign-in | Must match the Google Console redirect exactly. |
| `API_KEY_PEPPER` | yes | Peppers every stored hash (states, codes, sessions). |

If any `GOOGLE_*` value is missing, Google sign-in returns `503 google_unavailable` and
nothing else is affected.

## Google sign-in

1. The browser hits `GET /auth/google/start`.
2. The server creates a login state (`state`, `nonce`, a Google-leg PKCE verifier) and
   redirects to Google with an S256 challenge.
3. Google returns to `GET /auth/google/callback?code=&state=`.
4. The server exchanges the code (with the verifier), then verifies the ID token:
   RS256 signature against Google's JWKS, `iss`, `aud`, `exp`, `nonce`, `sub`, and a
   **verified** email. An unverified email is always rejected.
5. The account is resolved (or created), memberships are read, and the central session is
   established (the session id is rotated on every login).

The stable Google `sub` is the external identity key. Email is a claim, never a key.

### Account linking and takeover prevention

- An identity is keyed by `(provider, subject)`.
- A verified email may link to an existing account **only if no Google identity already
  owns it**. A second Google account claiming the same email is refused
  (`409 identity_conflict`), never silently re-bound.
- Previously email-only accounts are adopted on their first Google sign-in, keeping their
  tenant.
- New users get no tenant membership beyond their own account tenant and **no product
  access**. Privileged roles are never granted automatically.

## Product integration contract

Mizan products (e.g. Voice) never see Google tokens. They receive a short-lived,
single-use, client-bound authorization code and exchange it server-to-server.

Registered clients live in `mizan_auth_clients` (`id`, `product`, `redirect_uris` JSON array,
optional `secret_hash`). Redirect URIs are matched **exactly**.

### 1. Start

```
GET /auth/google/start?client_id=<id>&redirect_uri=<registered>&code_challenge=<S256>&state=<opaque>
```

The product generates a PKCE verifier, sends `code_challenge = base64url(sha256(verifier))`,
and keeps `state` to correlate the response.

### 2. Callback to the product

After Google sign-in the browser is redirected to the registered `redirect_uri` with:

```
?code=<single-use code>&state=<the product's state, echoed unchanged>
```

or, on failure, `?error=no_tenant_membership&state=...`.

### 3. Redeem (server-to-server)

```
POST /v1/auth/token
content-type: application/json

{ "client_id": "...", "client_secret": "...optional...",
  "code": "...", "code_verifier": "...", "redirect_uri": "<same as step 1>" }
```

Codes are bound to the client, redirect URI and PKCE challenge; they expire after 60
seconds and are single-use (a replay is rejected and logged).

Response:

```json
{
  "token_type": "Bearer",
  "account": { "id": "mza_...", "email": "user@example.com", "name": "User" },
  "tenant": { "id": "ten_...", "name": "...", "role": "owner" },
  "memberships": [{ "tenant_id": "ten_...", "name": "...", "role": "owner" }],
  "product": { "id": "voice", "access": "active" },
  "revision": "…",
  "authorized": true
}
```

`authorized` reflects product entitlement for the tenant, not sign-in. A product must
enforce `product.access` (and its own policy) before granting access.

`revision` is the account's session revision: a product pins it and re-checks it; when the
account revokes (`POST /v1/auth/revoke`) the revision changes and pinned product sessions
are invalidated.

### Session endpoints (browser)

| Endpoint | Purpose |
|---|---|
| `GET /v1/auth/session[?product=]` | Current account, active tenant, role, product access, revision. |
| `GET /v1/auth/memberships` | All tenants the account may act in. |
| `POST /v1/auth/tenant` `{tenant_id}` | Switch active tenant (membership re-checked; session rotated). |
| `POST /v1/auth/logout` | Invalidate this session and clear the cookie. |
| `POST /v1/auth/revoke` | Rotate the revision, invalidating every product session. |

## Error responses

All errors use the standard shape `{ "error": { "code", "message", "request_id" } }`.

| Code | Status | Meaning |
|---|---|---|
| `google_unavailable` | 503 | Google sign-in is not configured. |
| `authentication_failed` | 401 | Google verification failed (uniform; never says why). |
| `identity_conflict` | 409 | Email already bound to a different Google identity. |
| `account_not_active` | 403 | Account suspended or closed. |
| `no_tenant_membership` | 403 | Account has no active tenant. |
| `not_a_member` | 403 | Requested tenant is not one the account belongs to. |
| `invalid_client` | 400/401 | Unknown client or failed client authentication. |
| `invalid_redirect_uri` | 400 | Redirect not registered / does not match the code. |
| `invalid_code_challenge` | 400 | Missing or malformed PKCE challenge. |
| `invalid_code` | 400 | Code unknown, wrong client, or replayed. |
| `code_expired` | 400 | Code past its 60-second lifetime. |
| `invalid_code_verifier` | 400 | PKCE verification failed. |
| `sign_in_required` | 401 | No valid central session. |

Authentication failure (who are you) is always distinct from authorization denial (you may
not do this): the former is 401, the latter 403.

## Security properties

- No Google password, access token, refresh token or client secret is ever stored or
  returned to a browser.
- State, nonce and PKCE protect both legs; login states and codes are stored only as
  pepper-bound hashes.
- Session cookie is `__Host-` scoped (`Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`) and is
  rotated on login and on tenant switch. The Hub origin is the security boundary; products
  verify identities server-to-server.
- Tenant ids supplied by a browser are never trusted without a membership check.
- Product entitlements are a separate table from authentication.

## Testing

`test/identity-google.test.js` (Google verification matrix with a locally generated RSA key
and mocked JWKS), `test/identity-accounts.test.js` (linking, takeover, memberships, code
contract) and `test/identity-routes.test.js` (HTTP surface, tenant switching, logout,
revocation, redaction). No test contacts Google or sends email.

## Not in scope

- Additional identity providers, SAML, or a general OAuth server.
- Changes to Mizan Core or Voice code (the Voice repo's `revision`-based check already
  anticipates this contract).
