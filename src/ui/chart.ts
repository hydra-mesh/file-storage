import type { Report } from "./report";
import type { Row } from "../core";
type Point = { name: string; value: number; status: string };
const metrics = [
  ["medianMs", "Mediaan (ms)"],
  ["p95Ms", "p95 (ms)"],
  ["p99Ms", "p99 (ms)"],
  ["mbps", "Doorvoer (MB/s)"],
  ["hitRate", "Cachetreffers (%)"],
  ["uiP95Ms", "p95 voor assets (ms)"],
] as const;
type Metric = (typeof metrics)[number][0];

function measure(row: Row, metric: Metric) {
  if (!row.samples.length) return;
  if (metric === "hitRate" || metric === "uiP95Ms") {
    const values = row.samples
      .map((s) => s[metric])
      .filter((n): n is number => Number.isFinite(n));
    if (!values.length) return;
    return (
      (values.reduce((a, b) => a + b) / values.length) *
      (metric === "hitRate" ? 100 : 1)
    );
  }
  if (metric === "mbps" && !row.mbps) return;
  return row[metric];
}

/** Compare one operation across loaded reports, sharing a linear scale. */
export function chart(reports: Report[], area: HTMLElement) {
  const rows = reports.flatMap((report, i) =>
    report.rows.flatMap((row) =>
      "operation" in row ? [{ report, row, i }] : [],
    ),
  );
  const operations = [...new Set(rows.map(({ row }) => row.operation))];
  if (!operations.length) return;
  const panel = document.createElement("section");
  panel.className = "chart";
  const choose = document.createElement("select");
  choose.setAttribute("aria-label", "Proef in grafiek");
  for (const name of operations) choose.add(new Option(name, name));
  const metric = document.createElement("select");
  metric.setAttribute("aria-label", "Maatstaf in grafiek");
  const bars = document.createElement("div");
  function draw() {
    bars.replaceChildren();
    const points: Point[] = [];
    for (const { report, row, i } of rows) {
      if (row.operation !== choose.value) continue;
      const value = measure(row, metric.value as Metric);
      if (value !== undefined)
        points.push({
          name:
            row.backend +
            (reports.length > 1 ? " · #" + (i + 1) + " " + report.device : ""),
          value,
          status: row.status,
        });
    }
    const peak = Math.max(0, ...points.map((p) => p.value));
    for (const point of points) {
      const line = document.createElement("div");
      line.className = "series";
      const label = document.createElement("span");
      label.textContent =
        point.name + (point.status === "PASS" ? "" : " · " + point.status);
      const track = document.createElement("div");
      const bar = document.createElement("div");
      bar.style.width = (peak ? (100 * point.value) / peak : 0) + "%";
      track.append(bar);
      const value = document.createElement("b");
      value.textContent = point.value.toLocaleString("nl-NL", {
        maximumFractionDigits: 3,
      });
      line.append(label, track, value);
      bars.append(line);
    }
    if (!points.length)
      bars.textContent = "Geen meetbare waarden. Bekijk de status per proef.";
  }
  function options() {
    metric.replaceChildren();
    for (const [key, title] of metrics)
      if (
        rows.some(
          ({ row }) =>
            row.operation === choose.value && measure(row, key) !== undefined,
        )
      )
        metric.add(new Option(title, key));
    draw();
  }
  choose.onchange = options;
  metric.onchange = draw;
  panel.append(choose, metric, bars);
  if (reports.length > 1) {
    const note = document.createElement("p");
    note.textContent =
      "Controleer per rapport of bestandsgrootte, blokken en herhalingen overeenkomen.";
    panel.append(note);
  }
  area.append(panel);
  options();
}
