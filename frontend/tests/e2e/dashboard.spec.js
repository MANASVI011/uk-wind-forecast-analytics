import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const supportedDateTo = "2026-12-20";

function nextDate(dateString) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function comparisonResponse(decisionDate, cutoffTime, { closeFirstPoints = false } = {}) {
  const deliveryDate = nextDate(decisionDate);
  const comparison = Array.from({ length: 24 }, (_, hour) => {
    const deliveryStart = `${deliveryDate}T${String(hour).padStart(2, "0")}:00:00Z`;
    return {
      delivery_start: deliveryStart,
      forecast_generation: hour === 10 ? null : 18_000 + hour * 100,
      forecast_published_at: hour === 10 ? null : `${decisionDate}T22:30:00Z`,
      actual_generation_mw: closeFirstPoints && hour === 0 ? 17_900 : 15_000 + hour * 100,
    };
  });
  const missingForecast = comparison[10].delivery_start;

  return {
    decision_date: decisionDate,
    delivery_date: deliveryDate,
    cutoff_at: `${decisionDate}T23:00:00Z`,
    data_retrieved_at: `${decisionDate}T23:05:00Z`,
    cutoff_timezone: "Europe/London",
    cutoff_assumption: `${cutoffTime} Europe/London is a configurable assumption, not a verified market deadline.`,
    expected_hourly_intervals: 24,
    forecast_publications_considered: 8,
    forecast_publication_lookback_hours: 48,
    forecast_records_retrieved: 552,
    actual_wind_records_retrieved: 48,
    actual_non_wind_records_filtered: 0,
    forecast_duplicates_removed: 0,
    actual_duplicates_removed: 0,
    missing_forecast_intervals: [missingForecast],
    missing_actual_intervals: [],
    forecast_coverage: 23 / 24,
    actual_coverage: 1,
    aligned_observation_count: 23,
    alignment_verified: false,
    forecast_unit_verified: false,
    limitation: "WINDFOR interval basis and population comparability are unverified.",
    comparison,
    actual_half_hour_records: 48,
    expected_actual_half_hour_records: 48,
    hourly_actual_aggregation: "Mean of two complete half-hour average-MW records.",
    metrics_available: false,
  };
}

async function mockApi(page, { failFirstMetadataRequest = false, closeFirstPoints = false } = {}) {
  let metadataRequests = 0;
  await page.route("**/api/metadata", (route) => {
    metadataRequests += 1;
    if (failFirstMetadataRequest && metadataRequests <= 2) {
      return route.fulfill({
        status: 503,
        json: { detail: "Metadata service temporarily unavailable." },
      });
    }
    return route.fulfill({
      json: {
        decision_date_from: "2017-01-01",
        decision_date_to: supportedDateTo,
        cutoff_timezone: "Europe/London",
        default_cutoff_time: "23:00:00",
        date_range_note: "Coverage can vary by historical date; inspect missing intervals.",
      },
    });
  });
  await page.route("**/api/health", (route) => route.fulfill({
    json: { status: "ok", service: "wind-forecast-analytics" },
  }));
  await page.route("**/api/comparison**", (route) => {
    const requestUrl = new URL(route.request().url());
    const decisionDate = requestUrl.searchParams.get("decision_date");
    const cutoffTime = requestUrl.searchParams.get("cutoff_time");
    return route.fulfill({
      json: comparisonResponse(decisionDate, cutoffTime, { closeFirstPoints }),
    });
  });
}

test("restores shared dates, exposes both series, and exports caveated hourly data", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?decision_date=2026-01-20&cutoff_time=21%3A30");

  await expect(page.locator("#decision-date")).toHaveValue("2026-01-20");
  await expect(page.locator("#cutoff-time")).toHaveValue("21:30");
  await expect(page.getByText("WINDFOR · FORECAST")).toBeVisible();
  await expect(page.getByText("FUELHH WIND · ACTUAL")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Accuracy metrics" })).toHaveCount(0);
  await expect(page.getByText("Scores will appear once the data definitions are confirmed.")).toHaveCount(0);
  await expect(page.getByText("Accuracy scores are not shown yet")).toHaveCount(0);
  await expect(page.locator(".metric-card")).toHaveCount(0);
  await expect(page.getByText("WINDFOR forecast", { exact: true })).toBeVisible();
  await expect(page.getByText("FUELHH actual hourly average", { exact: true })).toBeVisible();
  await expect(page.locator(".forecast-chart-path")).toHaveCSS("stroke", "rgb(37, 99, 201)");
  await expect(page.locator(".actual-chart-path")).toHaveCSS("stroke", "rgb(22, 131, 75)");
  await expect(page.locator(".chart-point-control").first()).not.toHaveAttribute("transform", /.+/);
  await expect(page.locator(".forecast-chart-point").first()).toHaveAttribute("x", "58");
  await expect(page.locator(".actual-chart-point").first()).toHaveAttribute("cx", "62");

  const forecastGapPath = await page.locator("path.forecast-chart-path").getAttribute("d");
  expect(forecastGapPath.match(/M /g)).toHaveLength(2);
  expect(forecastGapPath).toContain(" C ");

  await page.getByRole("button", { name: /WINDFOR forecast, 21 Jan, 00:00 GMT/ }).click();
  await expect(page.getByText("18,000 MW", { exact: true })).toBeVisible();
  await expect(page.getByText(/Published 20 Jan, 22:30 GMT/)).toBeVisible();
  await page.getByRole("button", { name: /FUELHH actual hourly average, 21 Jan, 00:00 GMT/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("15,000 MW", { exact: true })).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV" }).click();
  const download = await downloadPromise;
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toContain('"accuracy_metrics","withheld; interval semantics and population comparability unverified"');
  expect(csv).toContain('"missing_forecast_intervals","2026-01-21T10:00:00Z"');
  expect(csv).toContain('"delivery_start_utc","delivery_start_uk","windfor_forecast_mw"');
  expect(csv).toContain('"2026-01-21T00:00:00Z"');
});

test("quick-select changes the date and keeps the URL shareable", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?decision_date=2026-01-20&cutoff_time=21%3A30");
  await page.getByRole("button", { name: "Latest complete day" }).click();

  await expect(page.locator("#decision-date")).toHaveValue(supportedDateTo);
  await expect(page).toHaveURL(new RegExp(`decision_date=${supportedDateTo}`));
  await expect(page).toHaveURL(/cutoff_time=21%3A30/);
  await expect(page.locator("#decision-date")).toHaveAttribute("min", "2017-01-01");
  await expect(page.locator("#decision-date")).toHaveAttribute("max", supportedDateTo);
});

test("mouse clicks choose the nearest series when chart points overlap", async ({ page }) => {
  await mockApi(page, { closeFirstPoints: true });
  await page.goto("/?decision_date=2026-01-20&cutoff_time=21%3A30");
  const forecastPoint = await page.locator("rect.forecast-chart-point").first().boundingBox();
  await page.mouse.click(
    forecastPoint.x + forecastPoint.width / 2,
    forecastPoint.y + forecastPoint.height / 2,
  );

  await expect(page.getByText("18,000 MW", { exact: true })).toBeVisible();
  await expect(page.locator(".selected-point-value")).toContainText("WINDFOR forecast");
});

test("replaces invalid shared date and cutoff with supported defaults", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?decision_date=2016-12-31&cutoff_time=25%3A00");

  await expect(page.locator("#decision-date")).toHaveValue(supportedDateTo);
  await expect(page.locator("#cutoff-time")).toHaveValue("23:00");
  await expect(page.getByRole("status").filter({ hasText: "invalid or outside the currently supported range" })).toBeVisible();
});

test("rejects impossible calendar dates in a shared link", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?decision_date=2026-02-31&cutoff_time=21%3A30");

  await expect(page.locator("#decision-date")).toHaveValue(supportedDateTo);
  await expect(page.getByRole("status").filter({ hasText: "invalid or outside the currently supported range" })).toBeVisible();
});

test("reports metadata errors and recovers when settings are retried", async ({ page }) => {
  await mockApi(page, { failFirstMetadataRequest: true });

  await page.goto("/");
  await expect(page.getByText("Analysis settings could not be loaded")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Analysis settings could not be loaded")).toHaveCount(0);
  await expect(page.locator("#decision-date")).toHaveValue(supportedDateTo);
});

test("keeps the dashboard usable on a narrow mobile viewport", async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?decision_date=2026-01-20&cutoff_time=21%3A30");
  await expect(page.getByRole("heading", { name: "Wind Forecast Analytics" })).toBeVisible();

  const pageWidth = await page.locator("body").evaluate((body) => body.scrollWidth);
  const viewportWidth = await page.evaluate(() => window.innerWidth);
  expect(pageWidth).toBeLessThanOrEqual(viewportWidth);
});
