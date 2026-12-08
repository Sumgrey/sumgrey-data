# Contributing to Sumgrey Data

Thanks for helping. This guide explains how to set up the environment, what to check before you
propose a change and how to sign it.

## Before you start

- For big changes, open an issue first and discuss the approach.
- One change, one topic. Several small pull requests are easier to review than a huge one.
- Interface texts are written in English and Spanish at the same time (see below).

## Environment

You need Docker, Git Bash/WSL/a terminal, Node.js 22 with pnpm 10 (for `apps/web` and
`services/meta`) and Python 3.12 (for `services/backend`).

Run everything with Docker:

```bash
bash deploy/init.sh
bash deploy/build-images.sh
docker compose -f deploy/compose/docker-compose.yml up -d
```

Each component has its own README with its development mode:
[apps/web](apps/web/README.md), [services/backend](services/backend/README.md),
[services/meta](services/meta/README.md), [services/auth](services/auth/README.md),
[services/exporter](services/exporter/README.md).

## Interface texts

- They live in `apps/web/src/i18n-keysets/<group>/{en,es}.json`.
- Every new key goes in both languages, with the same `{{placeholders}}`.
- For Spanish, follow the [glossary](docs/i18n/glosario-es.md): informal "tú", capital letter only at
  the start, and the fixed terms (dashboard, gráfico, dataset, libro de trabajo…).

## Checks

Before proposing a change:

```bash
python scripts/check-i18n.py       # complete en/es keys
python scripts/check-branding.py   # no mentions of the original brand where users can see them
```

And the tests of the component you touched (`pnpm test` in apps/web, `npm test` in auth, etc.).

## Signing your commits (DCO)

We do not ask you to assign copyright. Each commit carries a `Signed-off-by` line, which states
that you have the right to contribute that code under the
[Developer Certificate of Origin 1.1](https://developercertificate.org/):

```bash
git commit -s -m "Explain what changes and why"
```

Your contributions are published under the project license, AGPL-3.0.

## Security

Do not disclose vulnerabilities in public: follow [SECURITY.md](SECURITY.md).

## Community

This project follows the [code of conduct](CODE_OF_CONDUCT.md).
