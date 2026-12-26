import { chart } from "./chart";
import { validate } from "../core/plan";
import type { Config, Status, Row } from "../core";
import type { RecoveryResult } from "../recovery";
export interface Report {
  version: 1;
  revision: string;
  date: string;
  device: string;
  title: string;
  config: Config | null;
  rows: (Row | RecoveryResult)[];
  status: Status;
  error?: string;
  eventLoopMaxMs: number;
  elapsedMs: number;
  isolated: boolean;
  cores: number;
  agent: string;
}
const statuses = [
  "PASS",
  "FAIL",
  "PARTIAL",
  "BLOCKED",
  "UNSUPPORTED",
  "UNTESTED",
];
/** Validate fields used by the viewer without ever executing imported settings. */
export function parse(text: string): Report {
  const x = JSON.parse(text);
  const str = (s: unknown) => typeof s === "string" && s.length < 4096;
  if (x?.config !== null) validate(x?.config);
  const valid =
    x &&
    x.version === 1 &&
    str(x.title) &&
    str(x.device) &&
    str(x.date) &&
    (x.error === undefined || str(x.error)) &&
    statuses.includes(x.status) &&
    Number.isFinite(x.elapsedMs) &&
    Array.isArray(x.rows) &&
    x.rows.length <= 500 &&
    x.rows.every(
      (r: Row | RecoveryResult) =>
        r &&
        typeof r === "object" &&
        statuses.includes(r.status) &&
        (r.error === undefined || str(r.error)) &&
        ("case" in r
          ? !("operation" in r) &&
            !("mbps" in r) &&
            str(r.case) &&
            Number.isFinite(r.ms)
          : str(r.operation) &&
            str(r.backend) &&
            Array.isArray(r.samples) &&
            r.samples.length <= 1000 &&
            r.samples.every(
              (s) =>
                s &&
                typeof s === "object" &&
                Number.isFinite(s.ms) &&
                Object.values(s).every(Number.isFinite),
            ) &&
            [r.medianMs, r.p95Ms, r.p99Ms, r.mbps].every(Number.isFinite)),
    );
  if (!valid) throw Error("Geen geldig Hydra-rapport (versie 1).");
  return x;
}
const fmt = (n: number) =>
  n.toLocaleString("nl-NL", { maximumFractionDigits: 3 });
/** Render data as plain text with bars scaled to the largest throughput in the comparison. */
export function render(reports: Report[], download: (report: Report) => void) {
  const area = document.querySelector<HTMLElement>("#reports")!;
  area.replaceChildren();
  if (!document.querySelector("progress:not([hidden])")) chart(reports, area);
  const peak = Math.max(
    1,
    ...reports.flatMap((r) => r.rows.map((x) => ("mbps" in x ? x.mbps : 0))),
  );
  for (const [index, report] of reports.entries()) {
    const el = document.createElement("article");
    const intro = document.createElement("h3");
    intro.textContent = [
      "#" + (index + 1) + " " + report.title,
      report.device,
      report.status,
    ].join(" · ");
    const detail = document.createElement("p");
    const c = report.config;
    detail.textContent = [
      report.date,
      fmt(report.elapsedMs) + " ms",
      c
        ? [
            c.count + " × " + c.size + " B",
            c.pattern,
            c.chunk + " B per blok",
            c.repeats + "×",
          ].join(" · ")
        : "Herstel",
      report.error,
    ]
      .filter(Boolean)
      .join(" · ");
    const table = document.createElement("table");
    const header = table.createTHead().insertRow();
    for (const name of [
      "Methode / proef",
      "Status",
      "Mediaan (ms)",
      "p95 (ms)",
      "p99 (ms)",
      "MB/s",
    ]) {
      const th = document.createElement("th");
      th.textContent = name;
      header.append(th);
    }
    const body = table.createTBody();
    for (const row of report.rows) {
      const tr = body.insertRow();
      const normal = "operation" in row;
      tr.insertCell().textContent =
        (normal ? row.backend + " · " + row.operation : row.case) +
        (row.error ? " — " + row.error : "");
      tr.insertCell().textContent = row.status;
      tr.insertCell().textContent = normal
        ? row.samples?.length
          ? fmt(row.medianMs)
          : "–"
        : fmt(row.ms);
      tr.insertCell().textContent =
        normal && row.samples?.length ? fmt(row.p95Ms) : "–";
      tr.insertCell().textContent =
        normal && row.samples.length ? fmt(row.p99Ms) : "–";
      const cell = tr.insertCell();
      cell.textContent = normal && row.mbps ? fmt(row.mbps) : "–";
      if (normal && row.mbps > 0) {
        const bar = document.createElement("div");
        bar.className = "bar";
        bar.style.width = (100 * row.mbps) / peak + "%";
        cell.append(bar);
      }
    }
    const save = document.createElement("button");
    save.textContent = "Dit rapport downloaden";
    save.onclick = () => download(report);
    el.append(intro, detail, table, save);
    area.append(el);
  }
}
