# Wind Forecast Analytics

Historical analysis of UK wind generation forecasts and actuals for supported Elexon delivery dates. The configurable cutoff is an application assumption, not a confirmed market deadline; this is not a live electricity-trading system.

**Live production site:** [uk-wind-forecast-analytics.vercel.app](https://uk-wind-forecast-analytics.vercel.app)

The Vercel deployment is protected by Vercel Authentication, so visitors may need access to the project’s Vercel team.

## What the dashboard does

Choose a historical UK decision date and Europe/London cutoff to examine the WINDFOR forecast versions available by that time and FUELHH WIND generation for the following delivery day. The dashboard includes:

- Blue WINDFOR forecast and green FUELHH actual hourly series, with selectable points and forecast publication times.
- Forecast/actual coverage, expected and missing intervals, and source record/publication counts.
- Date shortcuts, shareable URLs, an hourly records table, and CSV export with methodology caveats.
- UK daylight-saving-aware delivery dates, including 23- and 25-hour days.

The chart is explicitly exploratory: matching timestamps do not prove that the two series have the same interval meaning or cover exactly the same wind-generation population. Accuracy scores remain withheld pending confirmation from Elexon. This is historical analysis, not a live trading or decision system.

## Current status

The React/Vite dashboard calls the FastAPI backend. The backend retrieves historical actuals from FUELHH and publication-versioned wind forecasts from WINDFOR, validates payloads, selects eligible forecasts, aligns values by UTC hourly start, and reports coverage.

MAE, RMSE, mean bias, and WAPE formulas are implemented and unit tested. Their API values are deliberately `null`: Elexon's Wind Generation product identifies forecast values in MW, but WINDFOR does not document whether each timestamped hourly value is an hourly average or another hourly measure, and exact population comparability with FUELHH WIND is unconfirmed. The dashboard shows both sources as an explicitly exploratory overlay, with point values available on selection; the overlay is not presented as a validated comparison. The dashboard omits the accuracy-metrics section until the definitions are confirmed.

The selectable decision-date range is supplied by `/api/metadata`: it starts at 1 January 2017 and ends two Europe/London calendar days before the current date, allowing the next-day delivery date to elapse. These are conservative supported bounds, not a promise that every upstream interval exists. The dashboard reports coverage and missing hours for each selected delivery date.

## Architecture

- `frontend/`: React dashboard built with Vite.
- `backend/app/api/`: validated FastAPI routes and response models.
- `backend/app/services/elexon_client.py`: bounded HTTP requests, timeouts, response parsing, a short in-memory response cache, and request/result logging for upstream diagnostics.
- `backend/app/services/analytics_service.py`: upstream validation, duplicate handling, UTC cutoff selection, half-hour-to-hour actual aggregation, interval alignment, and metric formulas.
- No database is required. The cache is process-local and expires after five minutes.

## Data sources and verified response details

- [FUELHH stream documentation](https://bmrs.elexon.co.uk/api-documentation/endpoint/datasets/FUELHH/stream) — generation outturn by fuel type. The docs describe 30-minute average MW values and document `settlementDateFrom`, `settlementDateTo`, and `fuelType`. The backend requests a single delivery settlement date with `fuelType=WIND`; it independently validates/filter-checks WIND records.
- [WINDFOR stream documentation](https://bmrs.elexon.co.uk/api-documentation/endpoint/datasets/WINDFOR/stream) — generation forecast records. The docs document `publishDateTimeFrom` and `publishDateTimeTo`, and say an unfiltered request returns the latest forecast. The backend uses only bounded publication-time filters, never a settlement-date filter.
- [Elexon Wind Generation product](https://bmrs.elexon.co.uk/wind-generation) — describes NESO's **hourly** wind forecast horizon, says forecasts are for wind farms visible to ESO with operational metering, labels forecast values as a single **MW** figure across the available Power Park Modules, and says its graph compares forecasts with actual outturn derived from Generation by Fuel Type. Its product text says forecast evolution is available via APIs. This is authoritative evidence for the product's MW unit and broad generation scope, but it does not define the WINDFOR stream field's exact within-hour averaging/time convention.

Both streams return timezone-aware ISO timestamps in observed records (UTC `Z`). A verified WINDFOR sample is `{"dataset":"WINDFOR","publishTime":"2026-01-01T22:30:00Z","startTime":"2026-01-02T00:00:00Z","generation":18811}`. Earlier project notes recorded a query covering publication times on 1 January 2026 returning 584 rows across eight publication timestamps; that wider query was not repeated during the current QA run. The stream schema itself does not include a unit or explain whether `startTime` marks an hour-start average, a point estimate, or another hourly convention.

### What is verified, assumed, and unresolved

**Verified from Elexon documentation or observed API responses**

- FUELHH generation is reported as average MW for half-hour periods, and records are identified by `startTime`, settlement date/period, and fuel type.
- The Wind Generation product describes forecasts as hourly and labels its forecast values in MW. It says the forecast covers wind farms visible to ESO with operational metering and that its outturn comparison is derived from Generation by Fuel Type.
- WINDFOR responses contain `publishTime`, `startTime`, and a numeric `generation` value. The publication timestamp identifies the forecast issue time in observed records; the API documentation provides publication-time filters.
- Earlier project notes recorded a January 2026 live-data comparison of the 48-hour request window with a wider publication window returning identical selected versions for all 744 default-cutoff next-day delivery hours. This comparison was not independently repeated during the current QA run and is not a general completeness guarantee.

**Application assumptions (not confirmed market or data definitions)**

- `startTime` is treated as the beginning of a UTC hourly delivery slot for matching and display. Elexon describes an hourly forecast, but the stream documentation does not explicitly define this field as an interval-start timestamp.
- Actuals are converted from two complete FUELHH half-hour average-MW values to an hourly average by taking their arithmetic mean. This does not sum MW into energy; it is a reasonable construction of an hourly average, but the missing WINDFOR interval statistic prevents confirmation that the values are comparable.
- **23:00 Europe/London is a provisional configurable decision cutoff only. It is not a verified day-ahead purchasing, market, or trading deadline.** The app excludes publications after the selected cutoff, but users must not interpret the default as a market rule.

**Unresolved; no compatibility claim is made**

- Does WINDFOR `startTime` denote the start of the hourly delivery interval, and does `generation` represent average MW across that full hour (rather than an instantaneous/representative value or another statistic)?
- Does the WINDFOR population of visible, operationally metered Power Park Modules exactly match the population included in FUELHH `fuelType=WIND`? Elexon documents a relationship between the product chart's forecast and Generation-by-Fuel-Type outturn, but the reviewed public material does not establish exact population, exclusions, or aggregation equivalence for these two API datasets.
- Does the 48-hour history remain complete for other cutoff times, periods, and API conditions? January default-cutoff testing passed, but the public documentation reviewed does not state a pagination or history-completeness guarantee.

### Current validation scope

The automated suite uses mocked/synthetic Elexon responses and covers supported-range validation, timezone conversion, 23- and 25-hour Europe/London delivery days, and January date-boundary behavior. Bounded live checks sampled dates across 2017–2026 and found target forecast hours and actuals in those samples; this was not a daily completeness audit or a guarantee of upstream availability. The dashboard displays coverage and missing intervals for the exact date requested.

The official BMRS/API portal links to [Contact Elexon](https://www.elexon.co.uk/contact/). Use that official contact route to request a written data-definition response (or referral to the responsible BMRS/Insights data owner) for the two compatibility questions above, and clarification of the 23:00 market cutoff if a market deadline is required. The contact page could not be independently read in this environment, so no dedicated mailbox or team name is asserted. No response or confirmation has been received.

## Selection and matching behavior

- The selected date is the purchasing decision date; delivery is the next Europe/London calendar day. A 31 January decision therefore requests 1 February actuals.
- Decision-date limits are fetched from `/api/metadata`. The current conservative range is 1 January 2017 through two days before today's Europe/London date. Out-of-range dates are rejected by the API, and individual dates can still have partial or missing upstream data.
- The configurable default cutoff is 23:00 Europe/London. It is provisional and is not a verified market deadline. The backend converts it to UTC and never selects a forecast published after it.
- WINDFOR is requested over a bounded 48-hour lookback ending at the cutoff. The latest returned eligible publication is selected independently for each hourly delivery start. The response reports the lookback, publication count, retrieved rows, selected coverage, and missing intervals.
- The 48-hour window was checked against a wider historical response. For 1–31 January decision dates with the default 23:00 Europe/London cutoff, the wider query returned 24,528 rows across 336 publication times (73 rows per publication). The 48-hour request-range slice returned 18,688 rows across 256 publications (also 73 rows per publication). All 744 next-day hourly delivery starts had a forecast in both sets, and all 744 selected publication timestamps and values were identical between the 48-hour and wider-history selections. This is strong empirical evidence for this month and default cutoff, not a guarantee of upstream completeness, pagination behavior, other cutoff settings, or other periods.
- FUELHH actual half-hour average-MW records are grouped by UTC hour. The two half-hour values are averaged (not summed); an hour is produced only when both expected half-hour records are present. Missing intervals remain null.
- Forecast and actual values are joined on the same timezone-aware UTC hourly start. This is a timestamp-matching assumption, not confirmation of interval semantics. The Elexon product establishes MW units and describes hourly forecasts, but does not clarify whether a timestamped WINDFOR MW value is an hourly average. FUELHH's two half-hour average-MW values are averaged (not summed) to produce an hourly average MW. Until Elexon confirms the WINDFOR time basis and population compatibility, the join is not a validated like-for-like comparison, and API metrics remain null.
- Exact duplicate records are collapsed and counted. Conflicting values for the same actual start or forecast publication/start pair are treated as invalid upstream data and return HTTP 502; they are not silently discarded.
- The dashboard can encode the selected decision date and cutoff in a shareable URL and export the selected hourly observations, coverage, missing intervals, publication timestamps, and caveat to CSV. The chart uses monotone interpolation only to draw a smooth curve through the original hourly points; it does not smooth, average, or change the values in the table or export. Missing intervals break the curve.
- Europe/London delivery days crossing daylight-saving changes can contain 23 or 25 UTC hourly intervals; the expected count follows the local calendar day.

## Accuracy formulas

For matched forecast and actual pairs only, where error is forecast minus actual:

- **MAE** = mean of absolute errors.
- **RMSE** = square root of mean squared errors.
- **Mean bias** = mean error (forecast minus actual).
- **WAPE** = sum of absolute errors divided by sum of absolute actuals, multiplied by 100.

Metrics return null for empty data or a zero WAPE denominator. The formulas are available in the backend, but responses are withheld pending verification of the WINDFOR hourly time basis and its compatibility with hourly averaged FUELHH actuals.

## Local development

Prerequisites: Python 3.10+ and Node.js 20.19+ or 22.12+.

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --env-file .env
```

API: <http://localhost:8000>
Health check: <http://localhost:8000/api/health>
Interactive API docs: <http://localhost:8000/docs>

### Frontend

In another terminal:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Dashboard: <http://localhost:5173>

Leave `VITE_API_BASE_URL` blank in local development to use the Vite `/api` proxy. When hosting the frontend separately, set it to the backend origin, for example `https://your-api.example.com`.

## Docker Compose

Docker Desktop (or Docker Engine with the Compose plugin) is required.

From the repository root, create a local Compose environment file and start both services:

```bash
cp .env.example .env
docker compose up --build
```

Open the dashboard at <http://localhost:8080>. The backend is also available at <http://localhost:8000>; its health endpoint is <http://localhost:8000/api/health> and its interactive docs are <http://localhost:8000/docs>. Both host ports are bound to loopback (`127.0.0.1`) and are not published on other network interfaces.

The production frontend container serves the built Vite files with Nginx and proxies `/api/` requests to `http://backend:8000` on the Compose network. This intentionally uses the Compose service DNS name, not `localhost` (which would refer to the frontend container itself). The browser calls the frontend's same-origin `/api` path, so no browser-side container hostname or build-time API URL is required. The backend health check gates frontend startup; both containers have health checks.

Useful commands:

```bash
# Start in the background
docker compose up --build -d

# Follow service logs
docker compose logs -f backend frontend

# Check service and health status
docker compose ps

# Rebuild after code or dependency changes
docker compose up --build -d

# Stop and remove the containers/network
docker compose down
```

Compose reads optional overrides from the root `.env` file. `.env.example` lists the supported local settings:

- `FRONTEND_PORT` — host port for the dashboard (default `8080`).
- `BACKEND_PORT` — host port for the API (default `8000`).
- `CORS_ORIGINS` — comma-separated browser origins for direct API access; defaults allow the Vite development server and Compose dashboard.

For example, set `FRONTEND_PORT=8081` if port 8080 is already occupied. Do not put credentials or secrets in this file. Per-service `.dockerignore` files exclude local environment files, caches, dependency folders, and build output from images; `.gitignore` excludes local `.env` files.

Troubleshooting:

- If Compose reports that it cannot connect to the Docker daemon, start Docker Desktop/Docker Engine and retry `docker compose up --build`.
- If a host port is occupied, change `FRONTEND_PORT` or `BACKEND_PORT` in `.env`, then recreate the services with `docker compose up --build -d`.
- If the frontend reports API errors, inspect `docker compose ps` and `docker compose logs backend frontend`. The frontend starts only after the backend health check passes; the proxy target must remain the Compose service name `backend:8000`.
- To force a clean image rebuild without reusing build cache, run `docker compose build --no-cache` followed by `docker compose up`.

## Vercel deployment

The production site is [uk-wind-forecast-analytics.vercel.app](https://uk-wind-forecast-analytics.vercel.app). The root [`vercel.json`](./vercel.json) configures Vercel Services to deploy the Vite frontend and FastAPI backend together on one origin: `/api/*` routes to FastAPI and other paths route to the frontend. The production release is on the Git `main` branch; pushing changes to the configured production branch triggers a Vercel deployment. No separate Render backend or `VITE_API_BASE_URL` is needed. See [Vercel Services](https://vercel.com/docs/services) and the [Python runtime](https://vercel.com/docs/functions/runtimes/python).

### Platform and current cost considerations

Checked the platforms' official pricing and documentation on 22 December 2026:

- **Vercel Services:** available in Beta on all plans. The linked team is on Hobby; confirm the project's eligibility under Vercel's non-commercial-use terms. Function usage is subject to plan quotas and Vercel's compute, invocation, and data-transfer pricing.
- **Render alternative:** the optional `render.yaml` provisions a paid Starter web service, documented at **$7/month**. This is not required when using the Vercel Services configuration.

No Render service is required for the Vercel deployment. Prices and quotas can change; check Vercel's current plan, usage, and Hobby eligibility before production or higher-volume use.

### Configuration prepared

- Root [`vercel.json`](./vercel.json) defines the frontend and backend service roots, build settings, FastAPI entrypoint, and `/api` routing.
- The project root in Vercel must be the repository root so the Services configuration can discover both apps. The project is linked to the existing GitHub repository, with `main` as its production branch; feature branches create previews.
- [`frontend/.env.example`](./frontend/.env.example) documents `VITE_API_BASE_URL` for deployments where the frontend and backend are hosted separately. The same-origin Vercel Services setup leaves it blank.
- Root [`render.yaml`](./render.yaml) remains available as an alternative standalone backend deployment, but it is not used by the Vercel Services setup.
- Forecast validation and accuracy-metric safeguards remain in place. The dashboard graph is an explicitly provisional WINDFOR/FUELHH overlay; scores remain withheld until compatibility is confirmed.

### Deployment notes

The repository is connected to Vercel with `main` as its production branch. The production release includes the dashboard improvements and full-stack Vercel Services configuration. Vercel Authentication is enabled, so sharing the link does not necessarily grant public access; visitors may need team sign-in. Vercel reported the production build as Ready with a FastAPI function. That build status does not independently verify every live API response. Check Vercel plan eligibility and usage limits before higher-volume or commercial use. Do not commit `.env` files, Vercel credentials, or provider tokens.

## API endpoints

The three analysis endpoints accept `decision_date=YYYY-MM-DD` within the supported range and optional local `cutoff_time=HH:MM` (default `23:00`). Dates outside the current range are rejected.

- `GET /api/health` — confirms the API is running.
- `GET /api/metadata` — reports supported decision-date bounds, cutoff timezone/default, and coverage caveats.
- `GET /api/forecast` — selected historical forecast values and publication timestamps.
- `GET /api/comparison` — forecast/actual timestamp-aligned hourly records, null gaps, and coverage.
- `GET /api/metrics` — metric values, observation count, and coverage. Metric values are currently null with `metrics_available=false` because the interval basis and population compatibility have not been verified.

Elexon timeouts, HTTP failures, malformed JSON, and invalid records are reported as explicit API errors; no success-shaped fallback data is returned.

## Tests and build

```bash
cd backend
pytest -q
```

```bash
cd frontend
npm run build
npx playwright install chromium
npm run test:e2e
npm audit --audit-level=moderate
```

Tests use clearly identified deterministic synthetic fixtures, mock Elexon HTTP responses, and known expected metric examples. They do not present those fixtures as historical results.

## Known limitations

- The WINDFOR product's unit is identified as MW in Elexon's product documentation, but its stream schema does not define whether each hourly value represents an interval average or a point/other measure, nor whether the exact population matches FUELHH WIND. The dashboard's combined chart is only an exploratory overlay at reported timestamps, clearly marked as unverified; do not treat it as a like-for-like comparison. Keep forecast accuracy metrics disabled pending confirmation from Elexon.
- The configurable 23:00 Europe/London cutoff is an application assumption, not a confirmed day-ahead market deadline.
- Forecast retrieval is limited to a 48-hour publication-time lookback. January 2026 default-cutoff selections matched a wider historical response, but Elexon does not specify pagination or an upstream history-completeness guarantee.
- The Vercel frontend and FastAPI backend are deployed together in production at [uk-wind-forecast-analytics.vercel.app](https://uk-wind-forecast-analytics.vercel.app). Vercel reported the deployment build as Ready; runtime API responses have not been independently checked in this deployment. Accuracy metrics remain unavailable until Elexon confirms comparability.

## Assignment readiness

| Requirement | Status | Evidence or remaining work |
|---|---|---|
| React frontend and Python API | PASS | Vite/React dashboard and FastAPI endpoints are included. |
| FUELHH wind actuals and WINDFOR forecasts | PASS | Bounded Elexon stream requests, validation, cutoff selection, and coverage reporting are implemented. |
| Supported historical decision dates and next-day delivery | PASS (fixture-tested; sampled live checks) | API bounds are metadata-driven; per-date completeness is not guaranteed and is reported in the dashboard. |
| Quantitative forecast-accuracy evaluation | PARTIAL | Metric formulas are tested, but reported metrics remain unavailable until Elexon confirms the WINDFOR interval statistic and population compatibility. |
| Docker support | PASS (locally tested) | Both images built, Compose health checks passed, and the frontend-to-backend proxy returned live analysis data. |
| Vercel deployment | DEPLOYED | Vite and FastAPI are configured as Vercel Services; production build is Ready. Deployment protection is enabled; runtime API behavior and plan eligibility should be checked for the intended audience. |
| Public GitHub repository | PASS | `MANASVI011/uk-wind-forecast-analytics` is public and the current `main` branch tracks `origin/main`. |
| Unlisted YouTube demonstration (10 minutes maximum) | ACTION REQUIRED | See [DEMO_SCRIPT.md](./DEMO_SCRIPT.md); recording and upload are not claimed. |
| Submission form and incognito URL verification | ACTION REQUIRED | Complete the form and verify each submitted URL in a fresh/incognito browser session. |
| AI-tool disclosure | PASS | See the disclosure below. |

This table describes repository readiness only. A passing implementation/test status does not establish a successful public deployment, a completed video, or submission-form completion.

## Demo recording guide

The prepared two-part speaking script and screen sequence are in [DEMO_SCRIPT.md](./DEMO_SCRIPT.md). Keep the customer overview and technical walkthrough each within five minutes and the complete unlisted video within ten minutes. The script explicitly avoids unsupported accuracy claims and identifies the still-unverified forecast semantics.

## AI disclosure

AI assistance was used to inspect and improve the existing project, investigate the Elexon API, implement tests/documentation, and prepare the demo script. Live Elexon API responses were sampled for manual verification; automated fixtures are synthetic and labelled as such.
