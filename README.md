<div align="center">

<img src="apps/web/src/app/icon.svg" alt="AeroTrack logo" width="72" height="72" />

# AeroTrack

**The world in flight.**

A full-stack aviation platform: a live global flight map, airport and airline intelligence, aircraft details and traffic analytics built from real ADS-B data.

[![CI](https://github.com/Alchin1/AeroTrack/actions/workflows/ci.yml/badge.svg)](https://github.com/Alchin1/AeroTrack/actions/workflows/ci.yml)

**Live site:** <https://aerotrack-bice.vercel.app> · **API docs:** <https://aerotrack-api-eight.vercel.app/docs>

</div>

![AeroTrack live map](docs/screenshots/live-map.png)

> Screenshots are taken from the production deployment, which runs in **hosted mode** (see [Data modes](#data-modes)).

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Technology](#technology)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [API](#api)
- [Testing](#testing)
- [Data sources](#data-sources)
- [Known limitations](#known-limitations)
- [Deployment](#deployment)

## Data modes

AeroTrack runs in one of two modes, chosen automatically from what the server can reach. Every view states which data it shows.

| | Global mode | Hosted mode (production) |
| --- | --- | --- |
| When | The server can reach the OpenSky Network (e.g. a home or office network) | Cloud hosts such as Vercel, which OpenSky blocks by policy |
| Live map | Every tracked aircraft worldwide, refreshed every 90 s (credentials) or 15 min (anonymous) | Live aircraft for the area being viewed from adsb.lol, refreshed about once a minute when zoomed in |
| Homepage & analytics | Statistics for the whole snapshot | Live traffic within 250 NM of 8 major hubs, sampled every 90 minutes, labelled as such |
| Airlines & search | Counts across all tracked aircraft | Counts across the latest hub sample |
| Airport traffic | From the global snapshot | Regional query around the airport |
| Playback | Recorded global snapshots | One-minute steps of positions recorded for areas viewed recently |

Set `AEROTRACK_OPENSKY_ENABLED=false` on hosts where OpenSky is unreachable so the server reports the reason immediately.

## Features

**Live flight map**
- Real aircraft rendered with WebGL (MapLibre), rotated by track and coloured by altitude; emergency squawks highlighted.
- Movement between data updates is dead-reckoned from speed and heading (capped at three minutes); the data age is always shown.
- Clustering at world zoom, airport markers, traffic density heatmap, callsign labels.
- Dark, light, streets and satellite basemaps; 2D map or 3D globe.
- Search across live flights, airports and airlines; filters for altitude, ground speed, airline, country of registration, emitter category and squawk.
- Aircraft panel with photo (credited), scheduled route, recorded trail, flight and registry data; follow mode; fullscreen.
- Shareable URLs for map position and selection, keyboard shortcuts (`?` lists them), geolocation control.
- Historical playback of recently recorded traffic (global snapshots, or regional recordings in hosted mode).

**Aircraft, airports and airlines**
- Aircraft pages with position map, trail, route, registry details and recorded positions.
- Directory of 6,000+ airports (search by name, city, IATA or ICAO; filter by country, size and scheduled service).
- Airport pages with runways, decoded METAR and TAF, live nearby traffic with inferred approach/departure activity and a receiver-coverage assessment, scheduled departures and arrivals with status when an AirLabs key is configured, and OpenSky recorded flights when its credentials are configured.
- Airline directory ranked by aircraft currently airborne, with live fleet pages.

**Analytics** — statistics computed from real collected data (totals, altitude and speed distributions, countries, regions, airlines, flight phase; per-hub counts in hosted mode) and trends from snapshots or samples collected by the server. Every chart has a data-table view and shows its source and timestamp.

**Accounts (Supabase)** — registration, sign-in, password recovery, profile, synced display preferences (theme, units, map style), saved aircraft with notes, airport bookmarks, collections, recently viewed history and opt-in browser alerts when a saved aircraft appears, takes off or lands.

**Reliability and honesty** — when the provider fails the last good snapshot keeps being served and clearly marked as delayed, retries back off exponentially, unavailable fields are labelled as such, and a separately labelled demonstration mode exists for development and tests. Simulated aircraft are never presented as live data.

## Screenshots

| Homepage | Aircraft panel |
| --- | --- |
| ![Homepage](docs/screenshots/home.png) | ![Aircraft panel](docs/screenshots/aircraft-panel.png) |
| **Airport details (light theme)** | **Analytics** |
| ![Airport page](docs/screenshots/airport-light.png) | ![Analytics](docs/screenshots/analytics.png) |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Next.js app<br/>React · MapLibre · Recharts"]
  end
  subgraph Web["Web (Vercel)"]
    NX["Next.js server<br/>pages · metadata · /api/v1 proxy · contact action"]
  end
  subgraph API["AeroTrack API (FastAPI)"]
    RT["REST routes<br/>validation · rate limiting · ETag · gzip"]
    TS["TrafficService<br/>refresh · backoff · staleness"]
    EN["Enrichment<br/>registry · routes · photos · weather"]
    AN["Analytics and history"]
    REF["Reference data<br/>airports · airlines"]
  end
  subgraph Stores
    PG[("PostgreSQL<br/>snapshots · positions")]
    RD[("Redis (optional)<br/>cache · locks · rate limits")]
  end
  SB[("Supabase<br/>Auth · user data (RLS)")]
  OS["OpenSky Network<br/>(global)"]
  LOL["adsb.lol<br/>(regional fallback)"]
  EXT["adsbdb · Planespotters · aviationweather.gov"]

  UI -->|"/api/v1/*"| NX --> RT
  UI <-->|"auth + user data"| SB
  RT --> TS & EN & AN & REF
  TS -->|"state vectors"| OS
  RT -->|"viewport queries"| LOL
  EN --> EXT
  TS --> RD
  EN --> RD
  AN --> PG
  TS -->|"persist snapshot"| AN
```

- **Hosted fallback.** `RegionalTrafficService` answers viewport queries from adsb.lol, snapping requests to a 2° grid so viewers share one cached response, enforcing a daily request budget in Redis, retrying transient timeouts and serving labelled cached data when the quota is reached. `HubSampler` samples eight hub areas through the same budget for statistics and history.
- **Ingestion.** `TrafficService` polls OpenSky (`background` mode on long-running hosts) or refreshes when a request finds the snapshot older than the refresh interval (`on_demand` mode for serverless). Concurrent refreshes are coalesced with an in-process lock plus a distributed cache lock, and the latest snapshot is shared between instances through the cache.
- **Polling budget.** Anonymous OpenSky access allows 400 credits/day and a global request costs 4, so the default interval is 15 minutes; with API credentials it drops to 90 seconds. Clients poll at a third of the server interval, and unchanged snapshots cost only a `304`/no re-decode.
- **Payloads.** Aircraft are sent as a columnar array (fields once, rows of values), memoized per snapshot and gzip-compressed — roughly 340 KB for ~9,000 aircraft.
- **History.** Each snapshot stores aggregate statistics (30-day retention) and airborne positions (2-hour retention) for trends, trails and playback.
- **User data** lives in Supabase. The browser talks to it directly with the public key; row-level security restricts every row to its owner. Schema: [`supabase/migrations`](supabase/migrations).

### Repository layout

```
apps/
  api/            FastAPI service
    app/
      api/routes/ REST endpoints
      cache/      memory and Redis backends
      core/       settings, logging, errors, middleware, container
      db/         SQLAlchemy models and engine
      providers/  OpenSky, enrichment clients, demo generator
      services/   traffic state, analytics, history, reference data
      data/       bundled airports and airlines (generated)
    scripts/      reference data builder
    tests/        unit and integration tests
  web/            Next.js app (App Router)
    src/app/      routes, metadata, error boundaries
    src/components/
    src/hooks/
    src/lib/      API client, units, aircraft maths, validation, user data
    tests/e2e/    Playwright tests
supabase/migrations/   user data schema with RLS
docs/screenshots/
```

## Technology

| Area | Stack |
| --- | --- |
| Frontend | Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind CSS 4, MapLibre GL JS 6, Recharts 3, Lucide |
| Backend | Python 3.12+, FastAPI, Pydantic Settings, httpx, SQLAlchemy 2 (async), asyncpg / aiosqlite, redis-py |
| Data stores | PostgreSQL (history), Redis (optional cache), Supabase (auth and user data) |
| Quality | Ruff, ESLint, Prettier, pytest + respx, Vitest + Testing Library, Playwright, GitHub Actions |
| Hosting | Vercel (web and API), Supabase (PostgreSQL, Auth), Upstash Redis — all on free plans |

## Getting started

Prerequisites: Node.js 22+ and Python 3.12+.

### 1. API

```bash
cd apps/api
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env               # optional; defaults work locally
uvicorn app.main:app --reload --port 8000
```

The API starts with a local SQLite database and in-memory cache, begins ingesting live data, and serves interactive documentation at <http://localhost:8000/docs>. Set `AEROTRACK_DEMO_MODE=true` to work offline with clearly labelled simulated traffic.

### 2. Web app

```bash
cd apps/web
npm install
cp .env.example .env.local         # set AEROTRACK_API_ORIGIN if the API is not on :8000
npm run dev
```

Open <http://localhost:3000>. Without Supabase settings everything works except accounts, which pages explain.

### 3. Accounts (optional)

1. Create a Supabase project.
2. Run every file in [`supabase/migrations`](supabase/migrations) in filename order in the SQL editor (or `supabase db push` with the Supabase CLI). The API also keeps its own history tables private on startup: row-level security on, and no access for the public `anon` and `authenticated` roles.
3. In **Authentication → URL configuration**, set the site URL and add `<site>/reset-password` and `<site>/login` as redirect URLs.
4. Put the project URL and publishable (anon) key in `apps/web/.env.local`.

### Database for history

Set `AEROTRACK_DATABASE_URL` to any PostgreSQL connection string (for example the Supabase pooler URL). Tables are created on startup. Transaction-mode poolers are supported.

### Refreshing reference data

```bash
cd apps/api && python scripts/build_reference_data.py
```

## Configuration

All variables are documented in [`apps/api/.env.example`](apps/api/.env.example) and [`apps/web/.env.example`](apps/web/.env.example). The most important:

| Variable | Where | Purpose |
| --- | --- | --- |
| `AEROTRACK_OPENSKY_CLIENT_ID` / `_SECRET` | API | OpenSky API client (free account). Enables 90-second refresh and airport arrivals/departures. |
| `AEROTRACK_DATABASE_URL` | API | PostgreSQL for history (SQLite by default). `DATABASE_URL` is also accepted. |
| `AEROTRACK_REDIS_URL` | API | Shared cache, locks and rate limits across instances. `REDIS_URL` is also accepted. |
| `AEROTRACK_INGEST_MODE` | API | `background` (long-running) or `on_demand` (serverless). |
| `AEROTRACK_INGEST_TOKEN` | API | Bearer token for `POST /internal/ingest` (scheduled refresh). |
| `AEROTRACK_TRUST_PROXY_HEADERS` | API | Use `X-Forwarded-For` for rate limiting behind a proxy. |
| `AEROTRACK_API_ORIGIN` | Web (server) | API origin that `/api/v1/*` is proxied to. Read at build time. |
| `NEXT_PUBLIC_SITE_URL` | Web | Canonical URL for metadata and the sitemap. |
| `NEXT_PUBLIC_SUPABASE_URL` / `_PUBLISHABLE_KEY` | Web | Supabase project (public key only). |

Secrets are read only from the environment; no credentials are committed.

## API

Interactive documentation: `/docs` (Swagger UI) and `/redoc`. Units are metres, metres/second and degrees unless stated. Errors share one envelope: `{"error": {"code", "message", "request_id"}}`.

| Endpoint | Description |
| --- | --- |
| `GET /health`, `GET /health/ready` | Liveness; readiness with database, cache and feed checks |
| `GET /api/v1/status` | Feed state (live, stale, unavailable, demo), age, last error, capabilities |
| `GET /api/v1/aircraft` | All positions (columnar, `ETag`); optional `lamin`/`lomin`/`lamax`/`lomax` |
| `GET /api/v1/aircraft/area?lat=&lon=&radius_nm=` | Live aircraft around a point from adsb.lol (cached per 2° cell, budgeted) |
| `GET /api/v1/aircraft/{icao24}` | State, registry, route, photo, airline, nearest airport (`callsign` optional) |
| `GET /api/v1/aircraft/{icao24}/track` | Positions recorded within the retention window |
| `GET /api/v1/airports` | Search (`q`, `country`, `type`, `scheduled`, paging) |
| `GET /api/v1/airports/map` | Compact list of every airport for map markers |
| `GET /api/v1/airports/{code}` | Airport details and runways (IATA or ICAO) |
| `GET /api/v1/airports/{code}/traffic` | Aircraft within `radius_km` with inferred activity, plus regional count and coverage assessment |
| `GET /api/v1/airports/{code}/weather` | METAR and TAF |
| `GET /api/v1/airports/{code}/live-flights` | Tracked aircraft whose CC0 filed route ends (inbound) or starts (outbound) at the airport, with implausible headings excluded |
| `GET /api/v1/airports/{code}/schedule` | Scheduled departures and arrivals with status (AirLabs key required; otherwise `501`) |
| `GET /api/v1/airports/{code}/flights` | Recorded arrivals and departures (OpenSky credentials required; otherwise `501`) |
| `GET /api/v1/airlines`, `/airlines/{icao}` | Airline directory with live counts; live fleet |
| `GET /api/v1/search?q=` | Aircraft, airports and airlines |
| `GET /api/v1/analytics/summary` | Statistics for the current snapshot |
| `GET /api/v1/analytics/history?hours=` | Trend from collected snapshots |
| `GET /api/v1/analytics/heatmap` | Density grid |
| `GET /api/v1/analytics/highlights` | Busiest airports, fastest and highest aircraft, emergencies |
| `GET /api/v1/analytics/hubs`, `/hubs/positions` | Hub-sampled statistics and positions (hosted mode) |
| `GET /api/v1/history/timeline`, `/history/frame?at=&window=` | Playback timeline (`mode: snapshots` or `regional`, optional bounds) and frames |
| `POST /internal/ingest` | Token-protected refresh trigger for schedulers |

All `/api/` routes are rate limited per client IP (default 240 requests/minute) and return `429` with `Retry-After` when exceeded.

## Testing

```bash
# API: lint, format check, unit and integration tests
cd apps/api && ruff check . && ruff format --check . && pytest

# Web: lint, types, formatting, unit/component tests, production build
cd apps/web && npm run lint && npm run typecheck && npm run format:check && npm test && npm run build

# End-to-end: starts the API in demo mode and a production build of the web app
cd apps/web && npx playwright install chromium && npm run test:e2e
```

- **API (76 tests):** state-vector parsing, refresh coalescing, backoff and `Retry-After`, staleness, snapshot sharing between instances, analytics, reference search, enrichment outages, conditional requests, validation errors, rate limiting, playback and ingestion auth.
- **Web (48 tests):** feed decoding, dead reckoning, great-circle paths, filters, units, validation, safe redirects, feed status, alert detection and components.
- **End-to-end (12 tests):** homepage, search, live map selection and filters, airport directory and details, analytics tables, contact form, unconfigured accounts, 404, theme persistence and mobile layout.

GitHub Actions runs all three suites on every push and pull request. Releases are additionally checked against production with scripted browser tests: account registration with email confirmation, password recovery, saved items, collections, history and preference sync, contact delivery, Content Security Policy compliance and mobile layout.

## Data sources

| Source | Used for | Terms |
| --- | --- | --- |
| [The OpenSky Network](https://opensky-network.org) | Live aircraft states; airport flights | Non-commercial use with attribution |
| [adsb.lol](https://adsb.lol) | Regional live aircraft (hosted fallback) | ODbL 1.0, attribution |
| [adsbdb](https://www.adsbdb.com) | Aircraft registry | Free public API (its route data is not used: publishing it requires the author's permission) |
| [VRS standing data](https://github.com/vradarserver/standing-data) | Filed callsign routes; live arrivals and departures | CC0 1.0 |
| [AirLabs](https://airlabs.co) (not public) | Airport schedules and flight status | Free key, verified; public display stays off (`AEROTRACK_AIRLABS_PUBLIC=false`) because AirLabs' FAQ calls the free plan a trial and grants non-commercial access on request |
| [Planespotters.net](https://www.planespotters.net/photo/api) | Aircraft photos | Credit and link to each photo |
| [NOAA Aviation Weather Center](https://aviationweather.gov) | METAR and TAF | US Government public data |
| [OurAirports](https://ourairports.com/data/) | Airports and runways | Public domain |
| [OpenFlights](https://openflights.org/data) | Airline designators | ODbL 1.0 |
| OpenStreetMap / CARTO / EOX | Basemaps and satellite imagery | ODbL; CARTO terms; CC BY-NC-SA 4.0 |

> Matthias Schäfer, Martin Strohmeier, Vincent Lenders, Ivan Martinovic and Matthias Wilhelm. "Bringing Up OpenSky: A Large-scale ADS-B Sensor Network for Research". In *Proceedings of the 13th IEEE/ACM International Symposium on Information Processing in Sensor Networks (IPSN)*, pages 83–94, April 2014.

## Known limitations

- **Hosted deployments:** OpenSky blocks requests from cloud-hosting networks (including Vercel), and credentials do not change that. On such hosts the worldwide snapshot, analytics and homepage figures are unavailable; the live map loads real aircraft region by region from adsb.lol when zoomed in. adsb.lol's free quota (500 requests/day per IP without a key, 1,000 with a free key) is shared across viewers through a 60-second per-cell cache and a daily budget (`AEROTRACK_ADSBLOL_DAILY_BUDGET`). A worldwide hosted feed needs a provider plan that permits it (for example an adsb.lol feeder or sponsor key).
- **International coverage.** Every free ADS-B network relies on volunteer receivers, which are dense in North America, Europe, East Asia and Australia but sparse in parts of Central Asia, Iran, Africa and South America. A 20-airport comparison (Baku, Tbilisi, Tashkent, Almaty, Istanbul, Dubai, Doha, Tehran, Cairo, Lagos, Nairobi, Johannesburg, Delhi, Singapore, Jakarta, Sydney, Tokyo, São Paulo, Bogotá, Mexico City, Toronto) found AeroTrack's counts identical to the provider's; gaps come from receiver coverage, not filtering. adsb.fi showed similar coverage but limits its free data to personal use, and airplanes.live requires prior permission, so neither is used. Airport pages therefore report regional traffic within 150 NM next to nearby traffic and label coverage as good, limited or none, so a coverage gap is never presented as empty airspace.
- Coverage depends on volunteer receivers; oceanic and some continental regions have gaps, and not every aircraft broadcasts ADS-B.
- Without OpenSky credentials the global snapshot refreshes about every 15 minutes. Positions between updates are estimates (at most three minutes ahead), and the data age is always displayed.
- Routes come from a callsign database and are labelled as scheduled; they can be wrong for charters or re-used callsigns.
- OpenSky rarely reports emitter categories and does not provide aircraft types, so the category filter only matches aircraft that broadcast one; type and registration appear in the details panel when the registry lookup succeeds.
- Airline attribution relies on airline-style callsigns.
- Airport approach/departure activity is inferred, not taken from flight plans.
- Trends and playback cover only snapshots collected by the running server.
- Flight alerts are browser notifications evaluated while AeroTrack is open; there are no push notifications when the tab is closed.
- Not for navigation or operational use.

## Deployment

**Web (Vercel):** create a project with root directory `apps/web`. Set `AEROTRACK_API_ORIGIN`, `NEXT_PUBLIC_SITE_URL` and the Supabase variables. `npm run build` copies the MapLibre worker into `public/vendor` automatically.

**API, option A — Vercel (serverless, as in production):** create a second project with root directory `apps/api` (detected through `main.py`). Set `AEROTRACK_INGEST_MODE=on_demand`, `AEROTRACK_ENVIRONMENT=production`, `AEROTRACK_TRUST_PROXY_HEADERS=true`, `AEROTRACK_OPENSKY_ENABLED=false`, a PostgreSQL `AEROTRACK_DATABASE_URL` (the Supabase transaction pooler URL works as-is) and `REDIS_URL` (Upstash) so instances share caches and the request budget. Snapshots then refresh on request; to record history continuously, call `POST /internal/ingest` from a scheduler with `AEROTRACK_INGEST_TOKEN`.

**API, option B — container host:** `docker build -t aerotrack-api apps/api` and run it with the same variables and `AEROTRACK_INGEST_MODE=background` (the image default). The container exposes port 8000 (or `$PORT`) with a health check on `/health`.

---

© 2026 AeroTrack. Created by Alchin Daryabarijavad.
