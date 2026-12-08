# Security policy

## Supported versions

While the project is in 0.x, only the latest release receives security fixes.

## Reporting a vulnerability

Please do not open a public issue. Report it privately:

- through GitHub: **Security → Report a vulnerability** in
  [sumgrey/sumgrey-data](https://github.com/sumgrey/sumgrey-data/security/advisories/new), or
- by email to **info@sumgrey.com**.

Include:

- the affected component (web, backend, meta, auth, exporter, deployment);
- how to reproduce it and its impact;
- the version or commit.

We answer within 5 business days, keep you informed about the fix and credit you in the release
notes if you wish.

## Deployment good practices

- Generate the secrets with `bash deploy/init.sh` on every installation and never reuse
  `deploy/compose/.env`.
- Keep `SG_SIGNUP_DISABLED=true` unless you want open sign-up.
- Expose the port only behind a reverse proxy with HTTPS.
- Back up the PostgreSQL volume.
