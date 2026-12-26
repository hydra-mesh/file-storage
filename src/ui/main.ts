import "@hydra-mesh/brand/theme.css";
import "./style.css";
import {
  createIcons,
  Zap,
  ChartColumn,
  HardDrive,
  Shuffle,
  Layers,
  Database,
  ShieldCheck,
  Timer,
  Boxes,
  Monitor,
  ChevronDown,
  Trash2,
  SlidersHorizontal,
  Upload,
  Download,
  Play,
  X,
  Square,
  MemoryStick,
} from "lucide";
import {
  run,
  cleanup,
  capabilities,
  estimate,
  backends,
  patterns,
  type Config,
  type Pattern,
  type Backend,
} from "../core";
import { runRecovery, cleanupRecovery } from "../recovery";
import { render, parse, type Report } from "./report";

const icons = {
  Zap,
  ChartColumn,
  HardDrive,
  Shuffle,
  Layers,
  Database,
  ShieldCheck,
  Timer,
  Boxes,
  Monitor,
  ChevronDown,
  Trash2,
  SlidersHorizontal,
  Upload,
  Download,
  Play,
  X,
  Square,
  MemoryStick,
};
const redraw = () => createIcons({ icons });
const Mi = 2 ** 20,
  Ki = 1024,
  Gi = 2 ** 30;
const names = {
  opfs: "OPFS",
  sync: "OPFS Sync",
  indexeddb: "IndexedDB",
  idb: "idb",
  cache: "Cache API",
  memory: "RAM",
};
const suites: [string, string, string, Pattern, number, number, number][] = [
  [
    "zap",
    "Snelle controle",
    "Controleer welke opslagmethoden kunnen schrijven en lezen.",
    "sequential",
    64 * Ki,
    1,
    3,
  ],
  [
    "chart-column",
    "Standaardtest",
    "Vergelijk lezen en schrijven met meerdere bestanden.",
    "sequential",
    Mi,
    4,
    5,
  ],
  [
    "hard-drive",
    "Grote bestanden",
    "Schrijf en lees grote bestanden in kleine blokken.",
    "sequential",
    256 * Mi,
    1,
    2,
  ],
  [
    "shuffle",
    "Willekeurig lezen",
    "Lees korte stukken verspreid over een modelbestand.",
    "random",
    16 * Mi,
    1,
    5,
  ],
  [
    "layers",
    "Gelijktijdige toegang",
    "Meet meerdere lees- en schrijftaken in één worker.",
    "concurrent",
    Mi,
    4,
    3,
  ],
  [
    "database",
    "Cachestrategieën",
    "Vergelijk hoe vaak herhaalde aanvragen de opslag overslaan.",
    "cache",
    8 * Mi,
    1,
    5,
  ],
  [
    "shield-check",
    "Foutherstel",
    "Onderbreek schrijfacties en controleer OPFS en IndexedDB na heropening.",
    "write",
    Ki,
    1,
    1,
  ],
  [
    "timer",
    "Duurtest",
    "Volg de spreiding van de doorvoer over veel herhalingen.",
    "sequential",
    4 * Mi,
    1,
    50,
  ],
  [
    "boxes",
    "Hydra-mix",
    "Combineer modeltoegang, kleine bestanden en overdrachten.",
    "mixed",
    Mi,
    2,
    3,
  ],
];
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const field = (id: string) => $<HTMLInputElement>(id);
const num = (id: string) => Number(field(id).value);
const fmt = (n: number) => {
  const u = n >= Gi ? Gi : n >= Mi ? Mi : n >= Ki ? Ki : 1;
  return (
    +(n / u).toFixed(2) +
    " " +
    (u === Gi ? "GiB" : u === Mi ? "MiB" : u === Ki ? "KiB" : "B")
  );
};
const notice = (s: string) => ($("status").textContent = s);
const start = $<HTMLButtonElement>("start");
const bar = document.querySelector("progress")!;
const reports: Report[] = [];
const browser =
  navigator.userAgent
    .match(/(Edg|Firefox|Chrom(?:e|ium)|Version)\/([\d]+)/g)
    ?.at(-1)
    ?.replace("Version", "WebKit")
    .replace("/", " ") || "Browser";
$("browser").textContent = browser;
let supported: Record<Backend, boolean>,
  active = 0,
  controller: AbortController | undefined;
function config(): Config {
  return {
    backends: backends.filter((b) => field("use-" + b).checked),
    size: num("size"),
    count: num("count"),
    chunk: num("chunk"),
    repeats: num("repeats"),
    concurrency: num("concurrency"),
    memory: num("memory") * Mi,
    storage: num("storage") * Mi,
    cache: num("cache") * Mi,
    pattern: field("pattern").value as Pattern,
    compressible: field("compressible").checked,
    seed: 4217,
  };
}
function cost() {
  const budget =
    active === 6 ? { storage: Mi, memory: Mi } : estimate(config());
  $("cost").innerHTML =
    '<span><i data-lucide="hard-drive"></i>~' +
    fmt(budget.storage) +
    ' opslag</span><span><i data-lucide="memory-stick"></i>~' +
    fmt(budget.memory) +
    " RAM</span>";
  redraw();
}
function choose(i: number) {
  active = i;
  const [icon, title, description, pattern, size, count, repeats] = suites[i];
  Array.from($("suites").children).forEach((el, j) =>
    el.setAttribute("aria-pressed", String(i === j)),
  );
  $("icon").innerHTML = '<i data-lucide="' + icon + '"></i>';
  $("title").textContent = title;
  $("description").textContent = description;
  $("options").hidden = i === 6;
  for (const [key, value] of Object.entries({
    size,
    count,
    repeats,
    pattern,
    chunk: i === 5 ? 64 * Ki : i === 2 ? Mi : 256 * Ki,
    memory: 128,
    storage: i === 2 ? 1024 : 256,
    cache: 1,
    concurrency: 4,
  }))
    field(key).value = String(value);
  field("compressible").checked = false;
  for (const b of backends)
    field("use-" + b).checked =
      supported[b] &&
      (i !== 2 ||
        ["opfs", "sync"].includes(b) ||
        (!supported.sync && !supported.opfs && b === "indexeddb"));
  notice("");
  cost();
}
function refresh() {
  $("empty").hidden = !!reports.length;
  field("save").disabled = !reports.length;
  render(reports, download);
}
function busy(value: boolean) {
  for (const el of document.querySelectorAll<HTMLButtonElement>(
    "#suites button,#clean,#import,#options",
  ))
    el.disabled = value;
  start.innerHTML = value
    ? '<i data-lucide="square"></i>Annuleren'
    : '<i data-lucide="play"></i>Start benchmark';
  bar.hidden = !value;
  bar.value = 0;
  redraw();
}
start.onclick = async () => {
  if (controller) {
    controller.abort();
    notice("Test wordt gestopt…");
    return;
  }
  const c = config(),
    recovery = active === 6;
  if (recovery && (!supported.opfs || !supported.indexeddb)) {
    notice(
      "BLOCKED · Herstel vereist toegang tot OPFS en IndexedDB. Probeer een normaal browservenster.",
    );
    return;
  }
  if (!recovery) {
    const invalid = document.querySelector<HTMLInputElement>(
      "#options input:invalid",
    );
    if (invalid) {
      document.querySelector("details")!.open = true;
      invalid.reportValidity();
      return;
    }
    if (!c.backends.length) {
      notice("Selecteer minstens één opslagmethode.");
      return;
    }
    if (
      c.size * c.count >= 128 * Mi ||
      estimate(c).storage > 512 * Mi ||
      c.repeats >= 50
    ) {
      if (
        !confirm(
          "Dit is een zware test. " +
            $("cost").innerText +
            ". Controleer je vrije ruimte en sluit andere taken. Doorgaan?",
        )
      )
        return;
    }
  }
  controller = new AbortController();
  const report: Report = {
    version: 1,
    revision: import.meta.env.REVISION,
    date: new Date().toISOString(),
    device: browser + " · " + navigator.platform,
    agent: navigator.userAgent,
    title: suites[active][1],
    config: recovery ? null : c,
    rows: [],
    status: "PARTIAL",
    eventLoopMaxMs: 0,
    elapsedMs: 0,
    isolated: crossOriginIsolated,
    cores: navigator.hardwareConcurrency,
  };
  const t = performance.now();
  let last = t;
  const tick = setInterval(() => {
    const now = performance.now();
    report.eventLoopMaxMs = Math.max(report.eventLoopMaxMs, now - last - 50);
    last = now;
  }, 50);
  reports.unshift(report);
  reports.splice(10);
  busy(true);
  refresh();
  function progress(label: string, done: number, total: number) {
    report.elapsedMs = performance.now() - t;
    bar.max = total;
    bar.value = done;
    notice(label + " · " + done + "/" + total);
  }
  try {
    if (recovery)
      await runRecovery(controller.signal, (r, d, n) => {
        report.rows.push(r);
        progress(r.case, d, n);
        refresh();
      });
    else
      await run(c, controller.signal, (p) => {
        progress(p.label, p.done, p.total);
        if (p.row) {
          report.rows.push(p.row);
          refresh();
        }
      });
    const issues = report.rows.filter((r) => r.status !== "PASS");
    report.status = issues.length
      ? issues.length === report.rows.length
        ? issues[0].status
        : "PARTIAL"
      : "PASS";
    notice(
      issues.length
        ? issues.length + " proeven onvolledig. Zie resultaten hieronder."
        : "Klaar · " +
            report.rows.length +
            " proeven afgerond. Bekijk de resultaten hieronder.",
    );
  } catch (e) {
    report.error = controller.signal.aborted
      ? "Geannuleerd. Gebruik Testdata wissen om restanten te verwijderen."
      : String(e);
    report.status = controller.signal.aborted ? "PARTIAL" : "FAIL";
    notice(report.error);
  } finally {
    clearInterval(tick);
    report.elapsedMs = performance.now() - t;
    controller = undefined;
    busy(false);
    refresh();
  }
};
$("clean").onclick = async () => {
  start.disabled = true;
  field("clean").disabled = true;
  const results = await Promise.allSettled([cleanup(), cleanupRecovery()]);
  const errors = results.filter((x) => x.status === "rejected");
  notice(
    errors.length
      ? "Opruimen onvolledig. " + errors.map((x) => String(x.reason)).join(" ")
      : "Tijdelijke bestanden gewist. Rapporten blijven in dit tabblad.",
  );
  start.disabled = false;
  field("clean").disabled = false;
};
$("save").onclick = () => download(reports[0]);
function download(report: Report) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    }),
  );
  link.download = "hydra-" + Date.now() + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
$("import").onclick = () => field("file").click();
field("file").onchange = async () => {
  const file = field("file").files?.[0];
  if (!file) return;
  try {
    if (file.size > 8 * Mi) throw Error("Rapport groter dan 8 MiB.");
    reports.unshift(parse(await file.text()));
    reports.splice(10);
    refresh();
    notice("Rapport toegevoegd.");
  } catch (e) {
    notice(String(e));
  }
  field("file").value = "";
};
$("info").onclick = () => document.querySelector("dialog")!.showModal();
async function init() {
  for (const field of document.querySelectorAll<HTMLInputElement>(
    "input[type=number]",
  ))
    field.required = true;
  start.disabled = true;
  redraw();
  supported = await capabilities();
  const space = await navigator.storage?.estimate?.().catch(() => undefined);
  for (const b of backends) {
    const label = document.createElement("label");
    label.innerHTML = '<input type="checkbox" id="use-' + b + '">' + names[b];
    $("choices").append(label);
    field("use-" + b).disabled = !supported[b];
  }
  for (const s of [
    100,
    Ki,
    4 * Ki,
    16 * Ki,
    64 * Ki,
    256 * Ki,
    Mi,
    4 * Mi,
    8 * Mi,
    16 * Mi,
    64 * Mi,
    128 * Mi,
    256 * Mi,
    512 * Mi,
    Gi,
    2 * Gi,
    4 * Gi,
    8 * Gi,
    16 * Gi,
  ]) {
    $<HTMLSelectElement>("size").add(new Option(fmt(s), String(s)));
    if (s >= 4 * Ki && s <= 16 * Mi)
      $<HTMLSelectElement>("chunk").add(new Option(fmt(s), String(s)));
  }
  patterns.forEach((p, i) =>
    $<HTMLSelectElement>("pattern").add(
      new Option(
        [
          "Lezen en schrijven",
          "Lezen",
          "Schrijven",
          "Willekeurig",
          "Gelijktijdig",
          "Cache",
          "Gemengd",
          "Bestandsbeheer",
          "Bijwerken",
          "Buffers",
          "Overdracht",
        ][i],
        p,
      ),
    ),
  );
  suites.forEach(([icon, name], i) => {
    const btn = document.createElement("button");
    btn.innerHTML = '<i data-lucide="' + icon + '"></i>' + name;
    btn.onclick = () => choose(i);
    $("suites").append(btn);
  });
  for (const line of [
    navigator.userAgent,
    navigator.hardwareConcurrency + " logische processors",
    "Vrij quotum (schatting) · " +
      (space?.quota ? fmt(space.quota - (space.usage ?? 0)) : "onbekend"),
    ...backends.map(
      (b) =>
        names[b] + " · " + (supported[b] ? "API gevonden" : "niet beschikbaar"),
    ),
    "Cross-origin isolatie · " + (crossOriginIsolated ? "ja" : "nee"),
    "Revisie " + import.meta.env.REVISION,
  ]) {
    const p = document.createElement("p");
    p.textContent = line;
    $("caps").append(p);
  }
  $("options").oninput = cost;
  choose(0);
  start.disabled = false;
}
init().catch((e) =>
  notice("Detectie mislukt. Herlaad de pagina. " + String(e)),
);
