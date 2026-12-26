import { readFileSync, writeFileSync, existsSync } from "node:fs";
const load = (name) =>
  existsSync("results/" + name + ".jsonl")
    ? readFileSync("results/" + name + ".jsonl", "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map(JSON.parse)
    : [];
const median = (a) => {
  const s = [...a].sort((a, b) => a - b);
  return (s[Math.floor(s.length / 2)] + s[Math.floor((s.length - 1) / 2)]) / 2;
};
const fmt = (x) =>
  typeof x === "number"
    ? Number.isFinite(x)
      ? x.toLocaleString("nl-NL", { maximumFractionDigits: 2 })
      : "–"
    : x;
const text = [];
const line = (s) => text.push(s + "\n");
const title = (s) => line("## " + s);
function table(header, rows) {
  const row = (cells) => "| " + cells.map(fmt).join(" | ") + " |";
  line(
    [row(header), row(header.map(() => "---")), ...rows.map(row)].join("\n"),
  );
}
const basic = load("basic");
const engines = ["chromium", "firefox", "webkit"];
const methods = ["opfs", "sync", "indexeddb", "idb", "cache", "memory"];
const summarize = (data, operation, field, backends = methods) =>
  backends.map((b) => {
    const entry =
      data.rows.find((r) => r.backend === b && r.operation === operation) ||
      data.rows.find((r) => r.backend === b && r.operation === "setup");
    if (!entry) return "–";
    if (entry.status !== "PASS") return entry.status;
    return typeof field === "function" ? field(entry) : entry[field];
  });
const trial = (engine, i) => basic.find((x) => x.id === engine + "-basic-" + i);
line("# Vergelijkende meettabellen");
line(
  "Gegenereerd door `node scripts/analyse.mjs`. De JSONL-bestanden bevatten alle samples. Tijden in ms zijn medianen van een volledige proef na opwarming, met generatie en bytevergelijking afgetrokken tenzij anders vermeld. Doorvoer is in decimale MB/s. Bij gelijktijdige taken kunnen generatie en verificatie met opslag overlappen. Nul betekent soms dat de timer onvoldoende onderscheid maakt. Een streep betekent geen waarde.",
);
title("Dekking per meetreeks");
line(
  "Aantal meetrijen per status. Eén configuratie kan meerdere rijen per backend bevatten. Een geblokkeerde setup verhindert alle onderliggende metingen. Herhalingen staan per rij in samples.",
);
table(
  [
    "Bestand",
    "Configuraties",
    "PASS",
    "FAIL",
    "PARTIAL",
    "BLOCKED",
    "UNSUPPORTED",
    "Losse fouten",
  ],
  ["basic", "retest", "chunk", "large", "calibration", "counts", "load", "soak"]
    .filter((f) => load(f).length)
    .map((f) => {
      const data = load(f),
        rows = data.flatMap((x) => x.rows || []);
      return [
        f,
        data.length,
        ...["PASS", "FAIL", "PARTIAL", "BLOCKED", "UNSUPPORTED"].map(
          (s) => rows.filter((r) => r.status === s).length,
        ),
        data.filter((x) => x.error).length,
      ];
    }),
);
for (const operation of ["write", "read"]) {
  title(operation === "write" ? "Volledig schrijven" : "Volledig lezen");
  line(
    "Vijf herhalingen, blokken van 262.144 bytes. Tijden gelden voor het aantal bestanden in de tweede kolom. Lezen omvat openen en sluiten. Schrijven omvat het afronden van de writer of transactie.",
  );
  table(
    ["Engine", "Aantal", "Bytes per bestand", ...methods],
    engines.flatMap((e) =>
      Array.from({ length: 9 }, (_, i) => trial(e, i)).map((x) => [
        e,
        x.config.count,
        x.config.size,
        ...summarize(x, operation, "medianMs"),
      ]),
    ),
  );
}
title("Spreiding en tijd tot eerste blok");
line(
  "Eén bestand van 16 MiB, vijf metingen per engine en methode. P95 en p99 zijn hier beide het maximum. Wandtijd bevat verificatie. Eerste blok loopt vanaf de start van de proef tot de eerste te controleren bytes.",
);
table(
  ["Engine", "Methode", "p50", "p95", "p99", "Eerste blok", "Wandtijd"],
  engines.flatMap((e) =>
    trial(e, 8)
      .rows.filter((r) => r.operation === "read")
      .map((r) => [
        e,
        r.backend,
        r.medianMs,
        r.p95Ms,
        r.p99Ms,
        median(r.samples.map((s) => s.firstByteMs)),
        median(r.samples.map((s) => s.wallMs)),
      ]),
  ),
);
title("Willekeurige toegang");
line(
  "35 bereikaanvragen inclusief kop en staart van één bestand van 16 MiB, maximaal 4.096 bytes per aanvraag, zeven herhalingen. Eén open per reeks. Elke nieuwe rij met het label hertest komt uit een apart profiel.",
);
table(
  ["Engine", ...methods],
  [
    ...engines.map((e) => [
      e,
      ...summarize(trial(e, 11), "random ranges", "medianMs"),
    ]),
    ...load("retest")
      .filter((x) => x.config.pattern === "random")
      .map((x) => [
        "Hertest " + x.engine,
        ...summarize(x, "random ranges", "medianMs"),
      ]),
  ],
);
title("Blokgrootte en doorvoer");
line(
  "Chromium, 16 MiB, drie herhalingen. De waarden zijn warme API-doorvoer. Ze omvatten ook het effect van het aantal transacties en browseroproepen.",
);
table(
  ["Blok in bytes", "Operatie", ...methods.slice(0, 3)],
  load("chunk").flatMap((x) =>
    ["write", "read"].map((op) => [
      x.config.chunk,
      op,
      ...summarize(x, op, "mbps", methods.slice(0, 3)),
    ]),
  ),
);
title("Grote bestanden");
line(
  "Chromium, blokken van 4 MiB. Bij schrijven komt de nacontrole boven op de wandtijd. De aparte grensproef met een enkele versie staat in boundary.jsonl.",
);
table(
  [
    "Bytes",
    "Methode",
    "Operatie",
    "n",
    "Mediaan",
    "MB/s",
    "Wand + nacontrole",
    "Status",
  ],
  load("large").flatMap((x) =>
    x.rows.map((r) => [
      x.config.size,
      r.backend,
      r.operation,
      r.samples.length,
      r.samples.length ? r.medianMs : "–",
      r.samples.length ? r.mbps : "–",
      median(r.samples.map((s) => s.wallMs + (s.postcheckMs || 0))),
      r.status,
    ]),
  ),
);
title("Bestandsbeheer");
line(
  "Chromium, 100 bytes per bestand. Eén meetronde bij 1.000 en 10.000 bestanden. Verplaatsen gebeurt via kopiëren en verwijderen. Individuele deletes zijn geen gezamenlijke transactie.",
);
table(
  [
    "Aantal",
    "n",
    "Methode",
    "Maken",
    "Lijst",
    "Metadata",
    "Kopie van één",
    "Verplaats één",
    "Alles verwijderen",
  ],
  load("counts").flatMap((x) =>
    x.config.backends.map((b) => [
      x.config.count,
      x.config.repeats,
      b,
      ...x.rows.filter((r) => r.backend === b).map((r) => r.medianMs),
    ]),
  ),
);
title("Gegevensverplaatsing");
line(
  "4 MiB, drie herhalingen. De echo via de hoofddraad omvat eerst een expliciete stagingkopie per blok. De drie geïsoleerde omgevingen konden gedeelde buffers gebruiken.",
);
table(
  ["Engine", "Pad", ...methods],
  engines.flatMap((e) => {
    const x = trial(e, 15);
    return [...new Set(x.rows.map((r) => r.operation))].map((op) => [
      e,
      op,
      ...summarize(x, op, "medianMs"),
    ]);
  }),
);
title("Cachevervuiling en veranderende werkset");
line(
  "192 aanvragen van 64 KiB op 8 MiB, cache van 512 KiB. Treffers per aanvraag en per byte zijn gelijk door de vaste blokgrootte. Ongebruikt telt verdrongen blokken die na opname niet meer zijn gelezen.",
);
table(
  [
    "Engine",
    "Methode",
    "Beleid",
    "Tijd",
    "Treffers",
    "%",
    "Kopie KiB",
    "Piek KiB",
    "Verdreven",
    "Ongebruikt",
    "Zoeken",
    "Opnemen",
  ],
  engines.flatMap((e) =>
    trial(e, 18).rows.map((r) => [
      e,
      r.backend,
      r.operation,
      r.medianMs,
      ...[
        "hits",
        "hitRate",
        "cacheCopiedBytes",
        "peakCacheBytes",
        "evictions",
        "unusedEvictions",
        "lookupMs",
        "insertMs",
      ].map(
        (k) =>
          median(r.samples.map((s) => s[k])) *
          (k === "hitRate" ? 100 : k.endsWith("Bytes") ? 1 / 1024 : 1),
      ),
    ]),
  ),
);
title("Gemengde toepassing");
line(
  "32 kleine open- en leesopdrachten per herhaling. Mediaan van de p95 per herhaling, eerst afzonderlijk en dan tegelijk met een inkomend bestand en modelscan.",
);
table(
  ["Engine", "Situatie", ...methods],
  engines.flatMap((e) =>
    ["assets isolated", "assets + model + incoming"].map((op) => [
      e,
      op,
      ...summarize(trial(e, 17), op, (r) =>
        median(r.samples.map((s) => s.uiP95Ms)),
      ),
    ]),
  ),
);
title("Modelshards en sessieassets");
line(
  "Vier herhalingen per combinatie. Wandtijd inclusief controle. Volledig leest twee shards van ieder 8 MiB plus 640 bytes. Selectief leest twee tensoren van 1 MiB na de index. Verhuizen omvat de controle van één shard.",
);
table(
  [
    "Engine",
    "Methode",
    "Headers",
    "Beide shards",
    "Selectief",
    "Assets",
    "Onder druk",
    "Kopiëren",
    "Verhuizen",
  ],
  engines.flatMap((e) =>
    methods.slice(0, 3).map((b) => {
      const items = load("model")
        .filter(
          (x) =>
            x.engine === e &&
            x.backend === b &&
            !x.warmup &&
            x.status === "PASS",
        )
        .map((x) => x.metrics);
      return [
        e,
        b,
        ...[
          (m) => m.headers.reduce((a, v) => a + v.ms, 0),
          (m) => m.full.ms,
          (m) => m.partial.ms,
          (m) => m.isolated.ms,
          (m) => m.simultaneous.assets.ms,
          (m) => m.migration.copyMs,
          (m) => m.migration.ms,
        ].map((fn) => median(items.map(fn))),
      ];
    }),
  ),
);
if (load("placement").length) {
  title("Plaatsing buiten de kalibratieset");
  line(
    "Tijd voor 24 bestanden per proef, exclusief kalibratie en extra controle van de niet-opgevraagde bytes. Vijf geroteerde meetronden. Bij gelijke feitelijke keuzes geven afwijkende tijden een indicatie van ruis.",
  );
  const policies = ["sync", "indexeddb", "static", "hint", "calibrated"];
  table(
    ["Engine", "Werkset", ...policies, "Kalibratie eenmalig", "Keuze in µs"],
    load("placement")
      .filter((x) => x.status === "PASS")
      .flatMap((x) =>
        ["documents", "ranges", "change"].map((mode) => [
          x.engine,
          mode,
          ...policies.map((p) =>
            median(
              x.results
                .filter((r) => r.mode === mode && r.policy === p)
                .map((r) => r.io),
            ),
          ),
          x.calibrationMs,
          median(
            x.results
              .filter((r) => r.mode === mode && r.policy === "calibrated")
              .map((r) => r.decisionUs),
          ),
        ]),
      ),
  );
}
if (load("publication").length) {
  title("Geverifieerde publicatie");
  line(
    "Tien vervangingen per combinatie met een afzonderlijke strikte IDB-transactie. Het totaal is de mediaan van de sommen inclusief genereren, publiceren en verwijderen. De controle na publicatie valt er buiten.",
  );
  table(
    [
      "Engine",
      "Bytes",
      "Methode",
      "Opzoeken",
      "Schrijven",
      "Controleren",
      "Publiceren",
      "Verwijderen",
      "Totaal",
    ],
    load("publication")
      .filter((x) => x.status === "PASS")
      .flatMap((x) =>
        [4096, 4194304].flatMap((size) =>
          methods
            .slice(0, 3)
            .map((b) => [
              x.engine,
              size,
              b,
              ...["lookup", "write", "verify", "commit", "remove", "total"].map(
                (k) =>
                  median(
                    x.rows
                      .filter((r) => r.size === size && r.backend === b)
                      .map((r) => r[k]),
                  ),
              ),
            ]),
        ),
      ),
  );
}
title("Piek en herstellast");
line(
  "32 bestanden van 256 KiB. P95 van drie rondes per trap. Lag is de grootste vertraging boven het timerinterval van 20 ms tijdens beide adapters. De taaklimiet begrenst de actieve aanvragen.",
);
table(
  [
    "Taken",
    "Sync schrijven MB/s",
    "IDB schrijven MB/s",
    "Sync lezen MB/s",
    "IDB lezen MB/s",
    "Sync p95 lezen ms",
    "IDB p95 lezen ms",
    "Lag ms",
  ],
  load("load").map((x) => [
    x.config.concurrency,
    ...["independent writes", "parallel reads"].flatMap((op) =>
      summarize(x, op, "mbps", ["sync", "indexeddb"]),
    ),
    ...summarize(x, "parallel reads", "p95Ms", ["sync", "indexeddb"]),
    x.maxLagMs,
  ]),
);
const soak = load("soak");
if (soak.length) {
  title("Duurproef");
  line(
    "Per ronde een nieuwe worker en tijdelijke namespace. Vergelijk de eerste, middelste en laatste twintig rondes. Vier herhalingen per ronde. Bandbreedte betreft logische bytes, inclusief gemengde aanvragen.",
  );
  table(
    [
      "Rondes",
      "Wand in s",
      "Mediaan MB/s",
      "p95 ms per proef (mediaan)",
      "Mediaan p95 assets",
      "Maximale lag",
    ],
    [0, 50, 100].map((i) => {
      const jobs = soak.slice(i, i + 20),
        rows = jobs.flatMap((x) =>
          x.rows.filter((r) => r.operation === "assets + model + incoming"),
        );
      return [
        i + 1 + "–" + (i + 20),
        jobs.reduce((a, v) => a + v.wallMs, 0) / 1000,
        median(rows.map((r) => r.mbps)),
        median(rows.map((r) => r.p95Ms)),
        median(rows.flatMap((r) => r.samples.map((s) => s.uiP95Ms))),
        Math.max(...jobs.map((x) => x.maxLagMs)),
      ];
    }),
  );
}
writeFileSync("results/TABLES.md", text.join("\n"));
