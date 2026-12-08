# Sumgrey Data

**English** · [Español](README.es.md)

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

**Open-source, self-hosted business intelligence in Spanish and English.**
Connect your databases, build datasets, charts and dashboards, and share them with your team.
Everything runs on your own infrastructure with Docker.

> Status: **v0.7**. Spanish and English interface, teams with roles, maps without API keys, open
> data from Spain and the EU, Grey (the AI assistant), favorites, reports, and connections to files,
> Google Sheets and Excel on OneDrive that refresh on their own. See the
> [roadmap](docs/roadmap.md) (in Spanish).

## Features

- Full interface in **Spanish** (default) and **English**.
- Connections to PostgreSQL, MySQL, ClickHouse, SQL Server, Oracle, Greenplum, Trino, Prometheus and
  StarRocks (the list is set in `services/backend/app/app_configs/api.yaml`).
- **Files and spreadsheets:** uploaded CSV or Excel, **Google Sheets** (public, or private through a
  service account), **Excel on OneDrive or SharePoint** and files by URL. The data is copied and
  refreshed by hand, every hour or every day.
- **Open data** from INE (Spanish Statistics Office), Eurostat and the ECB, turned into ready-to-use
  datasets.
- Datasets with calculated fields (formula language), charts (line, area, column, bar, pie, donut,
  scatter, treemap, funnel, waterfall, Sankey, radar, tables, indicator, combined), SQL charts and
  dashboards with selectors, tabs and filtering.
- **Maps** with MapLibre (points, clusters, polygons, heat maps) and a built-in base map of Spain and
  the world: no API keys, no external services. Spanish public holidays on date axes.
- **Grey, the AI assistant** (OpenAI, Claude or Gemini, chosen in Settings → AI): answers with real
  data from your datasets, draws charts in the chat and, when you ask, saves charts, imports open
  data and builds dashboards and reports.
- Multi-page **reports** (A4, A3 or 16:9) with charts, titles, text, images and insights from Grey;
  presentation mode and PDF export.
- Side menu with sections (workbooks, connections, datasets, charts, dashboards, reports),
  **favorites** and recent items.
- Users with built-in login and roles (viewer, editor, administrator); collections and workbooks.
- Workbook export and import.
- Demo workbook: a fictitious Spanish online shop (orders by province and city, in euros) with a
  dashboard that shows every chart type, maps, formulas, parameters and cohorts. The demo content is
  in Spanish. See [deploy/postgres/demo-data/README.md](deploy/postgres/demo-data/README.md).
- No default secrets: every installation generates its own.

## Requirements

- Docker (Docker Desktop on Windows/macOS) with at least **4 GB of RAM** (8 GB to build the images).
- `git`, `bash` and `openssl`: included in Git Bash (Windows), WSL, macOS and Linux.

## Getting started

In Git Bash / WSL / a terminal:

```bash
git clone https://github.com/sumgrey/sumgrey-data.git
cd sumgrey-data
bash deploy/init.sh              # creates deploy/compose/.env with random secrets and the admin password
bash deploy/build-images.sh      # builds the images locally
docker compose -f deploy/compose/docker-compose.yml up -d
```

The first build takes a while (the web image 15–30 minutes; the backend depends on how fast the
Python packages download). Later builds reuse the cache.

Open <http://localhost:8080> and sign in as `admin` with the password that `init.sh` printed (it is
also in `deploy/compose/.env`, variable `AUTH_ADMIN_PASSWORD`).

The interface starts in Spanish. Each user can switch to English in **Ajustes → Idioma**
(Settings → Language), or set `SG_DEFAULT_LANG=en` for the whole installation.

If port 8080 is already taken on your machine, change `SG_PORT` in `deploy/compose/.env` and run
`docker compose ... up -d` again.

On the first start the database needs about a minute. To check the status:

```bash
docker compose -f deploy/compose/docker-compose.yml ps
docker compose -f deploy/compose/docker-compose.yml logs -f web
```

Stop and delete everything (data included):

```bash
docker compose -f deploy/compose/docker-compose.yml down -v
```

## Configuration

Edit `deploy/compose/.env` (and apply it with `docker compose ... up -d`):

| Variable | Default | What it does |
|---|---|---|
| `SG_PORT` | `8080` | Port on your machine |
| `SG_DEFAULT_LANG` | `es` | Default language (`es` or `en`); each user can change it |
| `SG_DEMO_DATA` | `1` | Load the demo workbook on the first start |
| `SG_SIGNUP_DISABLED` | `true` | If `false`, anyone who reaches the page can sign up |
| `SG_PUBLIC_URL` | empty | Public address of the installation |
| `SG_SOURCE_CODE_URL` | this repository | Source code link in the menu (required by the AGPL if you offer the service to others: if you change the code, point it to your version) |
| `SG_DOCS_URL` | empty | Link to your documentation |
| `SG_MAPS_ENABLED` | `true` | Maps in charts |
| `SG_MAP_STYLE_URL` | empty | Your own MapLibre style for the base map (otherwise the built-in map, without streets). For example `https://tiles.openfreemap.org/styles/positron` (OpenFreeMap, OpenStreetMap data) |
| `SG_MAP_STYLE_URL_DARK` | empty | Style for the dark theme, for example `https://tiles.openfreemap.org/styles/dark` (otherwise `SG_MAP_STYLE_URL`) |
| `SG_AI_PROVIDER` | empty | Sets the assistant provider (`openai`, `anthropic` or `gemini`) and locks Settings → AI |
| `SG_AI_MODEL` | empty | Model (otherwise the provider's default) |
| `SG_AI_API_KEY` | empty | Provider API key |
| `SG_AI_BASE_URL` | empty | OpenAI-compatible server (Ollama, vLLM, Mistral, OpenRouter...) |
| `SG_SOURCES_SYNC` | `true` | Scheduled refresh of spreadsheet and URL file connections |
| `SG_TIMEZONE` | `Europe/Madrid` | Time zone of the "every day, around 6:00" refresh |
| `SG_URL_ALLOW_PRIVATE` | `false` | If `true`, files on the internal network (intranet) can be connected by URL |

Usually the `SG_AI_*` variables stay empty and an administrator sets up the AI in **Settings → AI**:
the key is stored encrypted with `SG_SECRETS_KEY` (generated by `init.sh`). Until it is set up, the
assistant is hidden from users.

## Repository layout

```
apps/web/            web interface + gateway (React, TypeScript, Node)
services/backend/    control-api and data-api: connections, datasets, queries, formulas (Python)
services/meta/       object storage: charts, dashboards, workbooks (Node, PostgreSQL)
services/auth/       users, roles and sessions (Node)
services/exporter/   workbook export/import (Node, Temporal)
deploy/              docker compose, init and build scripts, PostgreSQL and Temporal images
design/              logo and brand assets (generated by scripts/brand/build_brand.py)
docs/                roadmap and Spanish translation glossary
scripts/             checks (translations, branding) and generators
```

## Checks

```bash
python scripts/check-i18n.py       # every interface key exists in English and Spanish
python scripts/check-branding.py   # no mentions of the original brand where users can see them
```

## Contributing

Ideas, bug reports and pull requests are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md). For
vulnerabilities, follow [SECURITY.md](SECURITY.md). This project has a
[code of conduct](CODE_OF_CONDUCT.md).

If Sumgrey Data is useful to you, a ⭐ on GitHub helps other people find it.

## License

Sumgrey Data is distributed under the **GNU Affero General Public License v3** ([LICENSE](LICENSE)).
It includes code derived from a project published under Apache-2.0; the attributions are in
[NOTICE](NOTICE) and [LICENSES/](LICENSES).
