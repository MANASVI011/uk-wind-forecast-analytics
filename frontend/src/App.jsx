import { useEffect, useMemo, useState } from "react";
import {
  getComparison,
  getHealth,
  getMetadata,
} from "./services/api.js";

const chartSeries = [
  {
    key: "forecast_generation",
    label: "WINDFOR forecast",
    pathClass: "forecast-chart-path",
    pointClass: "forecast-chart-point",
  },
  {
    key: "actual_generation_mw",
    label: "FUELHH actual hourly average",
    pathClass: "actual-chart-path",
    pointClass: "actual-chart-point",
  },
];

function nextDate(dateString) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function isValidDateString(dateString) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString ?? "")) return false;
  const parsedDate = new Date(`${dateString}T00:00:00Z`);
  return Number.isFinite(parsedDate.getTime())
    && parsedDate.toISOString().slice(0, 10) === dateString;
}

function formatDate(dateString) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${dateString}T00:00:00Z`));
}

function formatTimestamp(timestamp) {
  if (!timestamp) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
    timeZoneName: "short",
  }).format(new Date(timestamp));
}

function formatClock(timestamp) {
  if (!timestamp) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  }).format(new Date(timestamp));
}

function formatMetric(value) {
  return value == null ? "—" : new Intl.NumberFormat("en-GB", {
    maximumFractionDigits: 1,
  }).format(value);
}

function dateOffset(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monotonePath(points) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  const intervals = points.slice(1).map((point, index) => point.x - points[index].x);
  const slopes = points.slice(1).map((point, index) => (
    (point.y - points[index].y) / intervals[index]
  ));
  const tangents = Array(points.length);
  tangents[0] = slopes[0];
  tangents[tangents.length - 1] = slopes[slopes.length - 1];

  for (let index = 1; index < points.length - 1; index += 1) {
    const previousSlope = slopes[index - 1];
    const nextSlope = slopes[index];
    if (previousSlope === 0 || nextSlope === 0 || Math.sign(previousSlope) !== Math.sign(nextSlope)) {
      tangents[index] = 0;
      continue;
    }

    const previousInterval = intervals[index - 1];
    const nextInterval = intervals[index];
    const previousWeight = 2 * nextInterval + previousInterval;
    const nextWeight = nextInterval + 2 * previousInterval;
    tangents[index] = (previousWeight + nextWeight) / (
      previousWeight / previousSlope + nextWeight / nextSlope
    );
  }

  for (let index = 0; index < slopes.length; index += 1) {
    if (slopes[index] === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;
      continue;
    }

    const alpha = tangents[index] / slopes[index];
    const beta = tangents[index + 1] / slopes[index];
    const magnitude = alpha ** 2 + beta ** 2;
    if (magnitude > 9) {
      const scale = 3 / Math.sqrt(magnitude);
      tangents[index] = scale * alpha * slopes[index];
      tangents[index + 1] = scale * beta * slopes[index];
    }
  }

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < intervals.length; index += 1) {
    const interval = intervals[index];
    const first = points[index];
    const second = points[index + 1];
    path += ` C ${first.x + interval / 3} ${first.y + (tangents[index] * interval) / 3}`;
    path += ` ${second.x - interval / 3} ${second.y - (tangents[index + 1] * interval) / 3}`;
    path += ` ${second.x} ${second.y}`;
  }
  return path;
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

export default function App() {
  const [decisionDate, setDecisionDate] = useState("2026-01-01");
  const [cutoffTime, setCutoffTime] = useState("23:00");
  const [health, setHealth] = useState("checking");
  const [loading, setLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [metadataError, setMetadataError] = useState("");
  const [selectionWarning, setSelectionWarning] = useState("");
  const [analysisLimits, setAnalysisLimits] = useState(null);
  const [selectionReady, setSelectionReady] = useState(false);
  const [comparisonData, setComparisonData] = useState(null);
  const [reloadAnalysis, setReloadAnalysis] = useState(0);
  const [selectedPoint, setSelectedPoint] = useState(null);
  const [shareStatus, setShareStatus] = useState("");

  const deliveryDate = useMemo(() => nextDate(decisionDate), [decisionDate]);

  useEffect(() => {
    let active = true;
    setMetadataError("");
    getMetadata()
      .then((limits) => {
        if (!active) return;
        const params = new URLSearchParams(window.location.search);
        const requestedDate = params.get("decision_date");
        const requestedCutoff = params.get("cutoff_time");
        const dateIsValid = requestedDate
          && isValidDateString(requestedDate)
          && requestedDate >= limits.decision_date_from
          && requestedDate <= limits.decision_date_to;
        const cutoffIsValid = requestedCutoff
          && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(requestedCutoff);
        const warning = requestedDate && !dateIsValid
          ? "The date in this shared link is invalid or outside the currently supported range; the latest supported date is selected."
          : requestedCutoff && !cutoffIsValid
            ? "The cutoff in this shared link is invalid; the default cutoff is selected."
            : "";
        setAnalysisLimits(limits);
        setDecisionDate(dateIsValid ? requestedDate : limits.decision_date_to);
        setCutoffTime(
          cutoffIsValid ? requestedCutoff : limits.default_cutoff_time.slice(0, 5),
        );
        setSelectionWarning(warning);
        setSelectionReady(true);
      })
      .catch((error) => {
        if (active) {
          setMetadataError(error.message);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [reloadAnalysis]);

  useEffect(() => {
    let active = true;
    getHealth()
      .then(() => {
        if (active) setHealth("online");
      })
      .catch(() => {
        if (active) {
          setHealth("offline");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectionReady || !analysisLimits) return undefined;
    let active = true;
    setLoading(true);
    setDataError("");
    setComparisonData(null);
    setSelectedPoint(null);

    async function loadAnalysis() {
      try {
        const comparison = await getComparison(decisionDate, cutoffTime);
        if (!active) return;

        setComparisonData(comparison);
      } catch (error) {
        if (active) setDataError(error.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadAnalysis();

    return () => {
      active = false;
    };
  }, [decisionDate, cutoffTime, reloadAnalysis, selectionReady, analysisLimits]);

  useEffect(() => {
    if (!selectionReady || !decisionDate) return;
    const url = new URL(window.location.href);
    if (
      url.searchParams.get("decision_date") === decisionDate
      && url.searchParams.get("cutoff_time") === cutoffTime
    ) return;
    url.searchParams.set("decision_date", decisionDate);
    url.searchParams.set("cutoff_time", cutoffTime);
    window.history.replaceState(null, "", url);
  }, [decisionDate, cutoffTime, selectionReady]);

  const intervalRows = comparisonData?.comparison ?? [];
  const hasDeliveryRecords = intervalRows.some(
    (row) => row.forecast_generation != null || row.actual_generation_mw != null,
  );
  const lastSelectedPublication = intervalRows.reduce(
    (latest, row) => (
      row.forecast_published_at
        && (!latest || row.forecast_published_at > latest)
        ? row.forecast_published_at
        : latest
    ),
    null,
  );
  const actualValues = intervalRows
    .map((row) => row.actual_generation_mw)
    .filter((value) => value != null);
  const chartValues = intervalRows.flatMap((row) => [
    row.forecast_generation,
    row.actual_generation_mw,
  ]).filter((value) => value != null);
  const chartMinValue = chartValues.length ? Math.min(...chartValues) : 0;
  const chartMaxValue = chartValues.length ? Math.max(...chartValues) : 0;
  const chartMin = chartValues.length ? Math.min(0, Math.floor(chartMinValue / 1000) * 1000) : 0;
  let chartMax = chartValues.length ? Math.max(0, Math.ceil(chartMaxValue / 1000) * 1000) : 1000;
  if (chartMax === chartMin) chartMax += 1000;
  const chartRange = chartMax - chartMin;
  const chartBounds = { left: 62, right: 890, top: 16, bottom: 166 };
  const chartY = (value) => (
    chartBounds.bottom - ((value - chartMin) / chartRange) * (chartBounds.bottom - chartBounds.top)
  );
  const chartX = (index) => (
    intervalRows.length > 1
      ? chartBounds.left + (index / (intervalRows.length - 1)) * (chartBounds.right - chartBounds.left)
      : (chartBounds.left + chartBounds.right) / 2
  );
  const pathForSeries = (key) => {
    const segments = [];
    let points = [];
    intervalRows.forEach((row, index) => {
      const value = row[key];
      if (value == null) {
        if (points.length) segments.push(monotonePath(points));
        points = [];
        return;
      }
      points.push({ x: chartX(index), y: chartY(value) });
    });
    if (points.length) segments.push(monotonePath(points));
    return segments.join(" ");
  };
  const seriesPaths = chartSeries.map((series) => ({
    ...series,
    path: pathForSeries(series.key),
  }));
  const selectDataPoint = (source, row, value) => {
    setSelectedPoint({
      source,
      deliveryStart: row.delivery_start,
      value,
      publishedAt: source === "WINDFOR forecast" ? row.forecast_published_at : null,
    });
  };
  const selectNearestDataPoint = (event) => {
    if (event.detail === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    let nearestPoint = null;
    let nearestDistance = Infinity;

    chartSeries.forEach((series) => {
      intervalRows.forEach((row, index) => {
        const value = row[series.key];
        if (value == null) return;
        const pointX = bounds.left + (chartX(index) / 920) * bounds.width;
        const pointY = bounds.top + (chartY(value) / 205) * bounds.height;
        const distance = Math.hypot(event.clientX - pointX, event.clientY - pointY);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestPoint = { series, row, value };
        }
      });
    });

    if (nearestPoint && nearestDistance <= 18) {
      selectDataPoint(nearestPoint.series.label, nearestPoint.row, nearestPoint.value);
    }
  };
  const copyShareLink = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable in this browser.");
      }
      await navigator.clipboard.writeText(window.location.href);
      setShareStatus("Link copied.");
    } catch {
      setShareStatus("Could not copy automatically. Copy the URL from your address bar.");
    }
  };
  const downloadCsv = () => {
    if (!comparisonData || intervalRows.length === 0) return;
    const exportRows = [
      ["Wind Forecast Analytics export"],
      ["decision_date", comparisonData.decision_date],
      ["delivery_date", comparisonData.delivery_date],
      ["cutoff_time_local", cutoffTime],
      ["cutoff_timezone", comparisonData.cutoff_timezone],
      ["analysis_assembled_at_utc", comparisonData.data_retrieved_at],
      ["forecast_source", "WINDFOR"],
      ["actual_source", "FUELHH WIND"],
      ["forecast_coverage", comparisonData.forecast_coverage],
      ["actual_coverage", comparisonData.actual_coverage],
      ["expected_hourly_intervals", comparisonData.expected_hourly_intervals],
      ["forecast_publication_lookback_hours", comparisonData.forecast_publication_lookback_hours],
      ["forecast_publications_considered", comparisonData.forecast_publications_considered],
      ["missing_forecast_intervals", comparisonData.missing_forecast_intervals.join("; ")],
      ["missing_actual_intervals", comparisonData.missing_actual_intervals.join("; ")],
      ["accuracy_metrics", "withheld; interval semantics and population comparability unverified"],
      ["actual_aggregation", comparisonData.hourly_actual_aggregation],
      ["methodology_caveat", comparisonData.limitation],
      [],
      [
        "delivery_start_utc",
        "delivery_start_uk",
        "windfor_forecast_mw",
        "forecast_published_at_utc",
        "fuelhh_actual_hourly_average_mw",
      ],
      ...intervalRows.map((row) => [
        row.delivery_start,
        formatTimestamp(row.delivery_start),
        row.forecast_generation,
        row.forecast_published_at,
        row.actual_generation_mw,
      ]),
    ];
    const csv = exportRows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const objectUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `wind-analysis-${decisionDate}-${cutoffTime.replace(":", "")}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };
  const presetDates = analysisLimits ? [
    { label: "Latest complete day", value: analysisLimits.decision_date_to },
    { label: "30 days earlier", value: dateOffset(decisionDate, -30) },
    { label: "1 year earlier", value: dateOffset(decisionDate, -365) },
  ].filter((preset) => (
    preset.value >= analysisLimits.decision_date_from
    && preset.value <= analysisLimits.decision_date_to
  )) : [];
  const chartTimeIndices = [...new Set([
    0,
    Math.floor((intervalRows.length - 1) / 4),
    Math.floor((intervalRows.length - 1) / 2),
    Math.floor(((intervalRows.length - 1) * 3) / 4),
    intervalRows.length - 1,
  ])].filter((index) => index >= 0);
  const missingForecast = comparisonData?.missing_forecast_intervals ?? [];
  const missingActual = comparisonData?.missing_actual_intervals ?? [];
  const actualHourlyCount = actualValues.length;
  const expectedIntervals = comparisonData?.expected_hourly_intervals ?? 24;
  const visibleError = metadataError || dataError;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Wind Forecast Analytics home">
          <span className="brand-mark" aria-hidden="true">W</span>
          <span className="brand-copy">
            <strong>Northstar</strong>
            <small>ENERGY INTELLIGENCE</small>
          </span>
        </a>
        <div className="nav-label">WORKSPACE</div>
        <div className="nav-item nav-item-active">
          <span className="nav-icon" aria-hidden="true">▦</span>
          Forecast review
        </div>
        <div className="sidebar-bottom">
          <span className={`connection-dot connection-${health}`} />
          <span>
            API {health === "online" ? "connected" : health === "offline" ? "unavailable" : "connecting"}
          </span>
          <span className="api-version">v0.1</span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Analytics <span>/</span> Forecast review</div>
          <div className="historical-badge"><span /> HISTORICAL ANALYSIS</div>
        </header>

        <div className="page-content">
          <section className="page-heading">
            <div>
              <div className="eyebrow">UK POWER SYSTEM · WIND</div>
              <h1>Wind Forecast Analytics</h1>
              <p>Explore historical wind forecasts, delivered generation and data coverage.</p>
            </div>
            <div className="period-tag"><span className="calendar-icon">▣</span> HISTORICAL · {analysisLimits?.decision_date_from.slice(0, 4) ?? "—"}–{analysisLimits?.decision_date_to.slice(0, 4) ?? "—"}</div>
          </section>

          <section className="selection-panel" aria-label="Analysis selection">
            <div className="selection-field">
              <label htmlFor="decision-date">Decision date</label>
              <input
                id="decision-date"
                type="date"
                required
                min={analysisLimits?.decision_date_from}
                max={analysisLimits?.decision_date_to}
                value={decisionDate}
                disabled={!selectionReady}
                onChange={(event) => {
                  if (event.target.value) {
                    setSelectionWarning("");
                    setDecisionDate(event.target.value);
                  }
                }}
              />
            </div>
            <div className="selection-divider" />
            <div className="selection-field">
              <label htmlFor="cutoff-time">Decision cutoff <span className="timezone-label">UK time</span></label>
              <input
                id="cutoff-time"
                type="time"
                required
                value={cutoffTime}
                disabled={!selectionReady}
                onChange={(event) => {
                  setSelectionWarning("");
                  setCutoffTime(event.target.value);
                }}
              />
            </div>
            <div className="delivery-summary">
              <span className="delivery-label">DELIVERY DATE</span>
              <strong>{formatDate(deliveryDate)}</strong>
              <span className="assumption-note">Assumed next-day delivery</span>
            </div>
          </section>

          <section className="selection-tools" aria-label="Date presets and sharing">
            <div className="preset-list">
              <span>QUICK SELECT</span>
              {presetDates.map((preset) => (
                <button
                  type="button"
                  key={preset.label}
                  disabled={!selectionReady || preset.value === decisionDate}
                  onClick={() => {
                    setSelectionWarning("");
                    setDecisionDate(preset.value);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="share-control">
              <button type="button" disabled={!selectionReady} onClick={copyShareLink}>
                Copy analysis link
              </button>
              {shareStatus && <span role="status">{shareStatus}</span>}
            </div>
          </section>

          {selectionWarning && <div className="selection-warning" role="status">{selectionWarning}</div>}

          <div className="assumption-banner">
            <span className="info-icon">i</span>
            <span><strong>Cutoff assumption:</strong> {comparisonData?.cutoff_assumption ?? "23:00 Europe/London by default. This is configurable and is not a verified market deadline."}</span>
          </div>

          {visibleError && (
            <div className="error-banner" role="alert">
              <div>
                <strong>{metadataError ? "Analysis settings could not be loaded" : "Historical data request failed"}</strong>
                <span>{visibleError}</span>
              </div>
              <button
                type="button"
                onClick={() => setReloadAnalysis((attempt) => attempt + 1)}
                disabled={loading}
              >
                Try again
              </button>
            </div>
          )}

          <section className="analysis-summary" aria-label="Analysis summary" aria-busy={loading}>
            <article>
              <span>DELIVERY DATE</span>
              <strong>{formatDate(deliveryDate)}</strong>
              <small>{loading ? "Loading interval data…" : `${expectedIntervals} expected hourly intervals`}</small>
            </article>
            <article>
              <span>WINDFOR · FORECAST</span>
              <strong>{loading ? "Loading…" : comparisonData ? `${Math.round(comparisonData.forecast_coverage * 100)}% coverage` : "No data"}</strong>
              <small>{comparisonData ? `${comparisonData.forecast_records_retrieved.toLocaleString("en-GB")} records from ${comparisonData.forecast_publications_considered} publications` : "Coverage reported per selected date"}</small>
            </article>
            <article>
              <span>FUELHH WIND · ACTUAL</span>
              <strong>{loading ? "Loading…" : comparisonData ? `${Math.round(comparisonData.actual_coverage * 100)}% coverage` : "No data"}</strong>
              <small>{comparisonData ? `${actualHourlyCount} hourly averages from ${comparisonData.actual_wind_records_retrieved} half-hour records` : "Coverage reported per selected date"}</small>
            </article>
            <article>
              <span>ANALYSIS ASSEMBLED</span>
              <strong>{comparisonData ? formatTimestamp(comparisonData.data_retrieved_at) : loading ? "Loading…" : "—"}</strong>
              <small>Source responses may be cached for five minutes</small>
            </article>
          </section>

          <details className="glossary-panel">
            <summary>How to read this analysis</summary>
            <div className="glossary-content">
              <p><strong>WINDFOR</strong> is the forecast series. Each eligible delivery-hour uses the latest returned publication at or before the selected UK cutoff, within a 48-hour lookback.</p>
              <p><strong>FUELHH WIND</strong> is actual generation. Two complete half-hour average-MW records are averaged to form an hourly actual; missing halves leave that hour missing.</p>
              <p><strong>Decision cutoff</strong> is a configurable Europe/London clock time, not a confirmed market deadline. The colored overlay is exploratory until Elexon confirms the forecast interval basis and population comparability.</p>
              <p>Delivery days crossing daylight-saving changes can have 23 or 25 UTC hourly intervals; the interval count reflects the London calendar day.</p>
              {analysisLimits && <p>{analysisLimits.date_range_note}</p>}
            </div>
          </details>

          <section className="section-heading">
            <div>
              <h2>Historical delivery profile</h2>
              <p>Explore both retrieved series on one scale; the forecast alignment and interval meaning remain unverified.</p>
            </div>
            <span className="unit-chip">Generation · MW</span>
          </section>

          <section className="chart-panel" aria-label="Historical wind generation data">
            <div className="panel-header">
              <div>
                <h3>Forecast and actual · exploratory overlay</h3>
                <p>Delivery date: {formatDate(deliveryDate)}</p>
              </div>
              <div className="chart-legend">
                <span><i className="legend-forecast" /> WINDFOR forecast</span>
                <span><i className="legend-actual" /> FUELHH actual hourly average</span>
              </div>
            </div>
            <div className="chart-wrap" aria-busy={loading}>
              {!loading && !visibleError && chartValues.length > 0 ? (
                <svg
                  className="actual-line-chart"
                  viewBox="0 0 920 205"
                  role="group"
                  aria-label={`Exploratory WINDFOR forecast and FUELHH actual wind values in megawatts for ${formatDate(deliveryDate)}. Comparability is unverified. Select a point to inspect its value.`}
                  preserveAspectRatio="none"
                  onClick={selectNearestDataPoint}
                >
                  {Array.from({ length: 5 }, (_, tick) => {
                    const value = chartMin + (chartRange * (4 - tick)) / 4;
                    const y = chartY(value);
                    return (
                      <g key={tick} className="chart-y-tick">
                        <line x1={chartBounds.left} x2={chartBounds.right} y1={y} y2={y} />
                        <text x={chartBounds.left - 10} y={y + 3} textAnchor="end">
                          {Math.round(value).toLocaleString("en-GB")}
                        </text>
                      </g>
                    );
                  })}
                  <text className="chart-axis-title" x="9" y="12">MW</text>
                  {seriesPaths.map((series) => (
                    <path
                      key={series.key}
                      d={series.path}
                      className={series.pathClass}
                      aria-hidden="true"
                    />
                  ))}
                  {chartSeries.flatMap((series) => intervalRows.map((row, index) => {
                    const value = row[series.key];
                    if (value == null) return null;
                    const isSelected = selectedPoint?.source === series.label
                      && selectedPoint?.deliveryStart === row.delivery_start;
                    const pointLabel = `${series.label}, ${formatTimestamp(row.delivery_start)}, ${formatMetric(value)} MW`;
                    return (
                      <g
                        key={`${series.key}-${row.delivery_start}`}
                        className="chart-point-control"
                        role="button"
                        tabIndex={0}
                        aria-label={pointLabel}
                        aria-pressed={isSelected}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            selectDataPoint(series.label, row, value);
                          }
                        }}
                      >
                        <circle
                          cx={chartX(index)}
                          cy={chartY(value)}
                          r="10"
                          fill="transparent"
                          aria-hidden="true"
                        />
                        {series.key === "forecast_generation" ? (
                          <rect
                            x={chartX(index) - 4}
                            y={chartY(value) - 4}
                            width="8"
                            height="8"
                            className={`${series.pointClass} ${isSelected ? "chart-point-selected" : ""}`}
                          />
                        ) : (
                          <circle
                            cx={chartX(index)}
                            cy={chartY(value)}
                            r={isSelected ? 5 : 4}
                            className={`${series.pointClass} ${isSelected ? "chart-point-selected" : ""}`}
                          />
                        )}
                        <title>{pointLabel}</title>
                      </g>
                    );
                  }))}
                  {chartTimeIndices.map((index) => (
                    <text
                      key={index}
                      className="chart-x-tick"
                      x={chartX(index)}
                      y="194"
                      textAnchor={index === 0 ? "start" : index === intervalRows.length - 1 ? "end" : "middle"}
                    >
                      {formatClock(intervalRows[index]?.delivery_start)}
                    </text>
                  ))}
                </svg>
              ) : (
                <div className="empty-message" role={visibleError ? "alert" : "status"}>
                  <span className="empty-icon" aria-hidden="true">⌁</span>
                  {loading ? (
                    <>
                      <strong>Loading historical data</strong>
                      <p>Retrieving FUELHH actuals and eligible WINDFOR publications.</p>
                    </>
                  ) : visibleError ? (
                    <>
                      <strong>Chart unavailable</strong>
                      <p>Use “Try again” above once the Elexon API is reachable.</p>
                    </>
                  ) : hasDeliveryRecords ? (
                    <>
                      <strong>No plottable values for this delivery date</strong>
                      <p>Historical records were returned, but there are no hourly forecast or actual values to show.</p>
                    </>
                  ) : (
                    <>
                      <strong>No matching historical records</strong>
                      <p>No forecast or actual observations were returned for this delivery date. Missing values are not replaced with zero.</p>
                    </>
                  )}
                </div>
              )}
            </div>
            {!loading && !visibleError && chartValues.length > 0 && (
              <div className="selected-point" aria-live="polite">
                <span className="selected-point-label">SELECTED DATA POINT</span>
                {selectedPoint ? (
                  <div className="selected-point-value">
                    <span>
                      <strong>{selectedPoint.source}</strong> · {formatTimestamp(selectedPoint.deliveryStart)}
                      {selectedPoint.publishedAt && <small>Published {formatTimestamp(selectedPoint.publishedAt)}</small>}
                    </span>
                    <strong>{formatMetric(selectedPoint.value)} MW</strong>
                  </div>
                ) : (
                  <span className="selected-point-hint">Click or tap a dot (or focus it and press Enter) to inspect its value.</span>
                )}
              </div>
            )}
            <div className="comparison-notice" role="note">
              <span className="info-icon" aria-hidden="true">i</span>
              <p>
                <strong>Exploratory overlay only — not a validated comparison.</strong>
                {" "}WINDFOR points are plotted at their reported delivery starts alongside FUELHH hourly averages. Elexon has not confirmed that WINDFOR values are full-hour averages or that both datasets cover the same population. Treat the visual alignment as provisional; accuracy scores remain withheld.
              </p>
            </div>
            <div className="chart-footer">
              <span>Latest selected publication <strong>{formatTimestamp(lastSelectedPublication)}</strong></span>
              <span>Delivery starts <strong>UK local time</strong></span>
            </div>
            {!loading && !visibleError && intervalRows.length > 0 && (
              <div className="records-table-wrap">
                <div className="records-table-heading">
                  <div>
                    <strong>Hourly delivery intervals</strong>
                    <span>Forecast and actual values are shown separately; they are not asserted to be directly comparable.</span>
                  </div>
                  <button type="button" className="export-button" onClick={downloadCsv}>
                    Download CSV
                  </button>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Delivery start (UK)</th>
                        <th>WINDFOR forecast (MW)</th>
                        <th>Forecast publication</th>
                        <th>FUELHH actual hourly average (MW)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {intervalRows.map((row) => (
                        <tr key={row.delivery_start}>
                          <td>{formatTimestamp(row.delivery_start)}</td>
                          <td>{formatMetric(row.forecast_generation)}</td>
                          <td>{formatTimestamp(row.forecast_published_at)}</td>
                          <td>{formatMetric(row.actual_generation_mw)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <section className="coverage-panel">
            <div className="coverage-header">
              <span className="coverage-title">DATA COVERAGE</span>
              <strong>{loading ? "Checking data…" : visibleError ? "Data unavailable" : `${comparisonData ? Math.round(comparisonData.forecast_coverage * 100) : 0}% forecast · ${comparisonData ? Math.round(comparisonData.actual_coverage * 100) : 0}% actual`}</strong>
              <span>
                {comparisonData
                  ? `${expectedIntervals} hourly delivery intervals expected · ${actualHourlyCount} hourly actuals from ${comparisonData.actual_wind_records_retrieved} FUELHH half-hours · ${comparisonData.forecast_records_retrieved.toLocaleString("en-GB")} WINDFOR records across ${comparisonData.forecast_publications_considered} publications`
                  : "Expected intervals and retrieved record counts will appear when the request completes."}
              </span>
            </div>
            <div className="coverage-sources" aria-label="Data sources">
              <div className="coverage-stat">
                <span>FORECAST SOURCE</span>
                <strong>WINDFOR</strong>
                <small>{comparisonData ? `${comparisonData.forecast_publication_lookback_hours}h publication lookback` : "Historical forecast vintages"}</small>
              </div>
              <div className="coverage-stat">
                <span>ACTUAL SOURCE</span>
                <strong>FUELHH · WIND</strong>
                <small>Two half-hour averages form an hourly average</small>
              </div>
              <div className="coverage-stat">
                <span>ALIGNED HOURS</span>
                <strong>{comparisonData?.aligned_observation_count ?? "—"} / {expectedIntervals}</strong>
                <small>Timestamp-aligned forecast and actual pairs</small>
              </div>
            </div>
            {comparisonData && (
              <details className="coverage-gaps">
                <summary>
                  Missing intervals · {missingForecast.length} forecast · {missingActual.length} actual
                </summary>
                <div className="gap-lists">
                  <div>
                    <strong>Missing WINDFOR forecast hours</strong>
                    <span>{missingForecast.length ? missingForecast.map(formatTimestamp).join(" · ") : "None"}</span>
                  </div>
                  <div>
                    <strong>Missing FUELHH actual hours</strong>
                    <span>{missingActual.length ? missingActual.map(formatTimestamp).join(" · ") : "None"}</span>
                  </div>
                </div>
              </details>
            )}
          </section>

          <footer className="page-footer">
            <span>Wind Forecast Analytics <span className="footer-separator">·</span> Historical analysis only</span>
            <span>No live trading decisions are made by this application.</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
