> Historical research in Dutch. See the [current guide](../README.md).

# Welke opslagfouten moeten we opnieuw kunnen uitlokken?

De [reviewopdracht van Hydra Mesh](https://github.com/hydra-mesh/prompts/blob/d5e3438c6100887470a2d4c51dbc92859900eade/library-review/README.md) bundelt belastingproeven, codekwaliteit, documentatie en oplevering. De onderstaande scenario’s komen uit de foutgeschiedenis tot en met [2b8194d](https://github.com/hydra-mesh/file-storage/tree/2b8194da987256ef4e55bc83adcfd5376055b9cd) en uit gerichte inspectie van externe testwijzigingen. Ze formuleren acceptatiecriteria voor de publieke API. Een geslaagde proef met de [onderzoeksadapter](risks.md) geldt alleen voor die adapter.

## Bewijzen uit Hydra

- **Een deelbuffer mag geen aangrenzende bytes lekken.** In de [eerste WebKit-proef](../src/recovery/first-full.json) klopten de teruggelezen bytes bij publicatie niet. [adc95e4](https://github.com/hydra-mesh/file-storage/commit/adc95e4) is de verkleinde reproductie en correctie. Geef `Uint8Array.of(1,2,3,4).subarray(1,3)` door, ook als blok in een stream. Alleen 2 en 3 mogen na heropenen zichtbaar zijn. Test beide opslagroutes. Dezelfde aanname zit in [wa-sqlite #344](https://github.com/rhashimoto/wa-sqlite/pull/344), opgelost door [exact de pagina te kopiëren](https://github.com/rhashimoto/wa-sqlite/commit/07ad48cf2f682d279f9cd69818cc1d39b2ccda86).
- **Een geopende map garandeert geen werkende schrijver.** Windows Playwright WebKit accepteerde de root en weigerde de eerste write. [7f3a09e](https://github.com/hydra-mesh/file-storage/commit/7f3a09e) voegde een schrijfproef toe. [9bfad31](https://github.com/hydra-mesh/file-storage/commit/9bfad31) onderscheidde in de UI een tijdelijk uitgeschakeld veld van afwezige ondersteuning. Toets een geweigerde write onafhankelijk van ontbrekende API’s. Publiceer geen nieuwe verwijzing en wissel nooit ongemerkt van opslag.
- **Een volle schijf heeft meerdere foutsignalen.** [a2284ff](https://github.com/hydra-mesh/file-storage/commit/a2284ff) legt een fout in de browserdatapijp vast. Laat een nieuwe generatie halverwege mislukken. Controleer de oorspronkelijke bytes en de volgende geldige schrijfactie. Een willekeurige I/O-fout is onvoldoende bewijs om het quotum als oorzaak te melden.

## Gereproduceerd in de library · heropenen boven het quotum

De controle bij openen schreef één byte. Die beveiliging tegen onbruikbare OPFS-implementaties blokkeerde daardoor ook het lezen van bestaande bestanden zodra de origin boven het quotum kwam. [De correctie](https://github.com/hydra-mesh/file-storage/commit/25b3ad0) laat uitsluitend een `QuotaExceededError` tijdens deze proef toe. Schrijfacties blijven hun eigen fout melden.

Dezelfde proef is uitgevoerd op Linux met Playwright Chromium 161.0.8219.4 en twee afzonderlijke tijdelijke profielen. De herstelde ESM-bundel had SHA-256 `26f24ac279d35ea6427ff64d3e8e3591650ce1adef97238d10027154061057dc`.

| Revisie | Gebruik vóór heropenen | Eerste opening met 1.024 B quotum | Vervolg |
| --- | ---: | --- | --- |
| [ab0696e](https://github.com/hydra-mesh/file-storage/commit/ab0696e) | 528.817 B | Tweemaal `QUOTA` bij initialisatie | Na verruimen tot 2 MiB waren alle oorspronkelijke bytes leesbaar |
| [25b3ad0](https://github.com/hydra-mesh/file-storage/commit/25b3ad0) | 528.971 B | Alle 524.288 bytes correct | Extra write geweigerd met `QUOTA`, verwijderen geslaagd, catalogus leeg na heropening |

**Herhalen.** Voer na de build `node scripts/fault-library.mjs` uit voor de [automatische heropeningsproef](archive/scripts/fault-library.md). De aanvullende verwijderproef hierboven is los via de publieke API gedraaid. Gebruik hiervoor per revisie een leeg persistent profiel en dezelfde localhost-origin gedurende alle stappen.

1. Open namespace `full`. Schrijf `new Uint8Array(524288).fill(13)` naar `model` en wacht op `close()`.
2. Zet via een Playwright CDP-sessie `Storage.overrideQuotaForOrigin` op `{origin, quotaSize: 1024}`. Controleer met `Storage.getUsageAndQuota` dat `overrideActive` waar is en het gebruik boven de limiet ligt. In deze proef bleef `navigator.storage.estimate()` een ruim quotum tonen.
3. Heropen en controleer lengte en waarde van elke byte. Probeer `extra` met 300.000 bytes te schrijven. Verwijder daarna `model` en controleer dat `remove` waar oplevert en `list` leeg is. Sluit de instantie.
4. Heropen op dezelfde limiet en daarna met 2 MiB. Bij de vroegere fout kon pas bij 2 MiB worden gelezen. Na de reparatie bleef de catalogus bij beide heropeningen leeg. Dit is een opgelegd browserquotum. Een fysiek volle schijf kan ook de transacties voor het verwijderen blokkeren.

## Externe regressies vertaald naar de browser-API

| Onderzochte wijziging | Waarom deze proef | Verwachting voor Hydra |
| --- | --- | --- |
| [wa-sqlite #393, herstelde journalcontrole](https://github.com/rhashimoto/wa-sqlite/blob/205eed588e60ac43401292df6583dbdc7c7fe966/test/vfs_hot_journal.js) | De test met een al geopende verbinding reproduceerde de fout. Alleen een nieuwe verbinding openen miste hem. | Tab B blijft open terwijl A een vervanging schrijft. Sluit A vóór publicatie. B en een nieuwe C lezen de eerder bevestigde versie. Een volgende vervanging slaagt. |
| [wa-sqlite #384, controle na beëindigen van de worker](https://github.com/rhashimoto/wa-sqlite/blob/ced5652ee7b65d22da3efeb0ef628977b64383cd/test/vfs_commit_survives.js) | Een uitgegeven IDB-verzoek kon nog een niet-voltooide transactie hebben. De test stopt de worker direct na de bevestiging van sluiten en telt daarna de opgeslagen rijen. | Wacht na de laatste write op `close()`, stop de context onmiddellijk en controleer bij heropening de eerder bevestigde versie. Behandel een vóór publicatie afgebroken write apart. |
| [wa-sqlite #404, voorgestelde regressietest](https://github.com/rhashimoto/wa-sqlite/blob/fd5b1141d3a0f9123614d5619c57525819134389/test/IDBBatchAtomicVFS.test.js) | De proef injecteert een IDB-fout bij locken en vrijgeven, telt achtergebleven locks en probeert opnieuw. De wijziging stond tijdens de review open. | Breek de publicatietransactie af onder de schrijflock. Controleer afwijzing, onveranderde oude versie, vrijgave en voortgang van een volgende schrijver in een andere tab. |
| [idb #326](https://github.com/jakearchibald/idb/issues/326) en [voorgestelde wijziging #338](https://github.com/jakearchibald/idb/pull/338/files) | Een generieke AbortError kan een concretere verzoekfout verbergen. De voorgestelde wijziging bevatte geen aparte regressietest. | Controleer verzoek én transactieresultaat. Registreer `unhandledrejection` ook na afwijzing. Test een expliciete abort apart van een falend verzoek en behoud de concrete oorzaak indien beschikbaar. |
| [wllama #381, eerste download en toegangsbeleid](https://github.com/ngxson/wllama/blob/c653ea6c6da1b61d7d5ed3fc4da9f732505858a7/src/testing/cos.test.ts) | De onderliggende opslag bleek pas tijdens de eerste echte aanroep geblokkeerd. De gewijzigde proef inspecteert expliciet de eerste hervattingskeuze. | Laat een geregistreerde bron bij de eerste inventarisatie of bij openen uitvallen. Houd de gezonde bronnen bruikbaar. Een gelijknamige lokale kopie mag niet stilzwijgend het gevraagde model vervangen. Herhaal na herstel van de bron. |

## Grenzen aan de interpretatie

Gebruik voor een processtop een tijdelijk profiel. Sluit bij de aparte tabproef alleen de schrijvende tab. Een processtop sluit immers ook de bestaande lezer. [Web Locks](https://w3c.github.io/web-locks/) regelen samenwerking tussen clients. Een lock opzoeken bewijst op zichzelf geen correcte publicatie. Vergelijk ook bytes en versie. Een [OPFS File](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/getFile) kan onleesbaar worden als de achterliggende inhoud verandert of verdwijnt. Herhaal een langzame deelread tijdens vervanging en controleer dat geen gemengde versie wordt uitgeleverd.

Test stroomuitval en fysieke Safari afzonderlijk. Houd bij terugnavigeren het [daadwerkelijke herstel uit bfcache](https://web.dev/articles/bfcache) bij via `pageshow.persisted`. De aangehaalde SQLite-implementaties en de gedeelde cache van wllama zijn geen runtimeafhankelijkheden van File Storage.
