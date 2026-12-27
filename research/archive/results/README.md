> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Meetgegevens en herhaling

Begin bij [de vergelijkende tabellen](../../../results/TABLES.md) en [de conclusie](../REPORT.md). De ruwe gegevens staan in deze map, met de [herstelmetingen](../../../src/recovery/results.json) naast hun harness. Alle bestanden zijn lokaal gemaakt of afkomstig uit de eigen Actions-runs. De publicatie bevat uitsluitend synthetische fixtures als code. Er zijn geen opnamen, transcripten, modelgewichten, sessiebestanden of KV-caches toegevoegd.

## Reproduceerbaar uitvoeren

Gebruik Node 24, een schone checkout en `npm ci`. Installeer de engines met `npx playwright install --with-deps chromium firefox webkit`. De browserproeven starten afzonderlijke wegwerpprofielen. Voer de meetopdrachten achter elkaar uit. De webpagina is handig voor handmatig vergelijken. De scripts automatiseren reeksen en geven meer instrumentatie. `ISOLATE=1` voegt COOP en COEP toe aan de lokale Vite-server. Pages heeft die headers normaal niet.

Kies voor nieuwe uitvoer een **leeg pad**. De matrixrunner hervat op de ID in een bestaand uitvoerbestand en kan dus een oudere configuratie overslaan. Andere scripts voegen regels toe of vervangen hun uitvoer. Gebruik een aparte checkout voor herhaling van de historische versies. De revisie in de meetgegevens verwijst naar de uitgevoerde bron, niet naar de latere commit die de resultaten toevoegde.

```sh
mkdir -p results/local
ISOLATE=1 node scripts/matrix.mjs basic chromium,firefox,webkit results/local/basic.jsonl
ISOLATE=1 CASE_IDS=webkit-basic-11,webkit-basic-12,webkit-basic-13 node scripts/matrix.mjs basic webkit results/local/retest.jsonl
node scripts/matrix.mjs chunk chromium results/local/chunk.jsonl
node scripts/matrix.mjs calibration chromium results/local/calibration.jsonl
node scripts/matrix.mjs load chromium results/local/load.jsonl
node scripts/matrix.mjs counts chromium results/local/counts.jsonl
node scripts/matrix.mjs soak chromium results/local/soak.jsonl
node scripts/placement.mjs chromium,firefox,webkit results/local/placement.jsonl
node scripts/placement.mjs chromium,firefox,webkit results/local/publication.jsonl publish
node scripts/model.mjs chromium,firefox,webkit results/local/model.jsonl
node scripts/fuzz.mjs chromium,firefox,webkit 1729 48 results/local/fuzz.jsonl
npm run build
node scripts/offline.mjs
node scripts/endurance.mjs 300 results/local/endurance.json
```

**Alleen bij voldoende vrije ruimte.** De volgende opdrachten genereren bestanden tot 16 GiB plus 4.097 bytes op schijf als het quotum dit toestaat. Controleer zelf het fysieke volume van de tijdelijke profielen. De quota-API kan een vereenvoudigde schatting geven. Houd minimaal het dubbele van de te testen omvang vrij. Voor de hele range is een apart volume met ruim 34 GiB vrije ruimte verstandig. Kies zo nodig alleen de eerste configuratie met `CASE_IDS=chromium-large-0`.

```sh
node scripts/matrix.mjs large chromium results/local/large.jsonl
node scripts/boundary.mjs results/local/boundary.jsonl
```

Voor nieuwe Markdown-tabellen leest `node scripts/analyse.mjs` de standaardnamen in `results/`. De generator verwacht dezelfde configuratievolgorde en volledige basisreeks. De alleenstaande JSON-bestanden en JSONL zijn onderzoeksformaten. De importknop op de site leest een door de site geëxporteerd rapport van versie 1. De knop **Exporteren** schrijft het bovenste rapport. Per rapport is er ook een eigen downloadknop. Maximaal tien rapporten blijven in de pagina tot herladen.

## Herkomst en grenzen

| Data | Bron | Inhoud |
| --- | --- | --- |
| [basic](../../../results/basic.jsonl) | 4e643b7 | Alle zes methoden, drie engines, aparte persistente testprofielen, geïsoleerd. Blokgrootte 256 KiB tenzij anders vermeld |
| [retest](../../../results/retest.jsonl) | d65315b | De drie WebKit-configuraties met een geblokkeerde methode opnieuw in een vers profiel. Alle zes eerdere budgetweigeringen verdwenen. Een append of patch in Cache Storage blijft UNSUPPORTED |
| [chunk](../../../results/chunk.jsonl), [large](../../../results/large.jsonl), [counts](../../../results/counts.jsonl), [load](../../../results/load.jsonl), [calibration](../../../results/calibration.jsonl) | a2284ff | Niet-geïsoleerd Chromium. Oudere fixturemixer en dubbele reservering ook voor in-place OPFS. Eerdere en latere seeds hebben daardoor niet noodzakelijk dezelfde bytes |
| [boundary](../../../results/boundary.jsonl) | 4e643b7 | Eén sync-bestand tegelijk. 4 MiB herbruikbare bestemming in WASM plus 4 MiB JS-bron voor generatie en verificatie. Chromium op Linux, CDP-trace aan |
| [placement](../../../results/placement.jsonl) | 4e643b7 | Rotatie van vijf plaatsingsstrategieën op drie onafhankelijke invoerreeksen per engine |
| [publication](../../../results/publication.jsonl) | 7f3a09e | Dezelfde afzonderlijke, strikte pointertransactie en volledige bytecontrole bij drie inhoudspaden, inclusief verwijderen van de vorige generatie |
| [model](../../../results/model.jsonl) | 4e643b7 | Twee synthetische GGUF-shards, sessieassets, gelijktijdige rekenbelasting en migratie. [Recept en meetgrenzen](../scripts/model.md) |
| [whisper](../../../results/whisper.json), [herhaling](../../../results/whisper-repeat.json) | cb18836 en 7f3a09e | Twee geverifieerde Tiny Q8 ONNX-componenten, ORT 1.31.1. Gebruik `sh scripts/whisper.sh` met internet in een wegwerpcheckout. Verwijder daarna de gemelde tijdelijke map |
| [peer](../../../results/peer.json), [eerste fout](../../../results/peer-initial.json) | 02bb3f6 en 7f3a09e | [Lokale WebRTC-proef](../scripts/peer.md), oorspronkelijke verbindingstime-out bewaard |
| [soak](../../../results/soak.jsonl) | 4e643b7 | 120 opeenvolgende gemengde configuraties, 47,96 s cumulatieve individuele wandtijd |
| [fuzz](../../../results/fuzz.jsonl), [offline](../../../results/offline.json) | 4e643b7 en d65315b | Herhaalbaar model en consumer, herstel na reload, service worker in een lokaal profiel. De SW hoort alleen bij deze proef |
| [macOS](../../../results/macos.json), [Windows](../../../results/windows.json) | 9bfad31 | [Hosted Actions](https://github.com/hydra-mesh/file-storage/actions/runs/51987398957). Smoke-uitvoer van geïnstalleerde browsers, tijden als Nederlandse tabeltekst. Geen hardwarevergelijking |

## Methode en interpretatie

- **Linux-VM.** AMD EPYC 9V45, 5 zichtbare logische processors, CPU-limiet 4 cores, geheugengrens 16 GiB en overlay van 32 GiB. Headless Playwright 1.66.1, Chromium 161.0.8219.4, Firefox 162.0.1 en WebKit 27.2. Geen controle over de hostcache of buren op de host. De GitHub-runners zijn aparte machines.
- **Volgorde.** De grote runs draaien serieel. Testvolgorde wisselt per configuratie. De enginevolgorde is vast. Korte bronchecks en automatisering op dezelfde VM kunnen extra spreiding veroorzaken. De eerste kalibratie en Whisper-pilot vielen deels samen met functionele browserchecks. Gebruik voor besluitvorming vooral de onafhankelijke plaatsing en Whisper-herhaling. Die gebruiken aparte profielen en invoer. Opnieuw openen is geen garantie van een koude cache.
- **Tijdsmeting.** [Meetlus en rekenregels](../src/core/README.md) beschrijven opwarming, telling en verificatie per patroon. In JSONL staat één object per regel. `config` bevat bytes, taken en herhalingen. `plan` is de maximale raming over gekozen methoden. De uitvoering toetst elke methode apart. De quota in de kop zijn een momentopname bij profielstart. De latere budgetcontrole raadpleegt de API opnieuw. Bij de zes tijdelijke WebKit-weigeringen ontbreekt de precieze waarde van die tweede schatting. Er is geen bewijs van werkelijk schijftekort.
- **Spreiding.** P95 en p99 zijn rangstatistieken van volledige samples. De gemengde UI-latentie is een afzonderlijke p95 over 32 kleine aanvragen per herhaling. Met twee tot zeven metingen zijn staartpercentielen geen servicegarantie. Doorvoer deelt de nuttige bytes door de gemeten tijd, inclusief cachehits. Gebruik geen quotiënt van nul of afgeronde tijden. `wallMs` bij een sample is de operatietijd, bij een buitenste record de gehele configuratie. Een 20 ms timer registreert extra hoofdthreadvertraging. Geen tik betekent geen waarneming.
- **Kalibratie.** Het pilotbestand met seeds 1729 en 8113 bevat vergelijkende baselines. De plaatsingsproef traint zelf op 1 KiB, 64 KiB en 1 MiB, steeds vier rondes waarvan de eerste afvalt. Zij kiest per toegangstype de goedkoopste methode bij de logaritmisch dichtstbijzijnde grootte. Test op 24 andere bestanden van 100 B, 4 KiB, 16 KiB, 128 KiB en 4 MiB, deels herhaald. Volledig lezen, 24 bereikreads per bestand en halfweg wisselen zijn afzonderlijke scenario’s. De statische grens is 64 KiB, de hint gebruikt IDB alleen voor kleine volledige reads. Geen migratie. De extra volledige controle na bereikreads valt buiten de tijd. De kosten van de beslisfunctie komen uit een aparte lus met 4.800 beslissingen per ronde.
- **Toelating tot RAM.** De cachetrace vergelijkt dezelfde aanvragen bij drie strategieën. Alle opgeslagen trace-seeds zijn oneven, dus de beleidsvolgorde is gelijk. De onafhankelijke plaatsingsproef roteert wel. Het effect van JIT en volgorde op de zeer korte sync-tijden blijft onzeker.
- **Procesmetingen.** De Linux-scripts bemonsteren VmRSS voor door CDP gerapporteerde Chromium-processen. Gedeelde pagina's kunnen dubbel tellen. Peaks tussen samples ontbreken. Bij de grensproef is de periode ongeveer 100 ms. CPU is cumulatief per nog zichtbaar proces. GC telt alleen volledige trace-events met de namen MinorGC en MajorGC. Publieke browser-API’s tellen geen interne kopieën of fysieke SSD-reads. De grensproef hergebruikt één browser voor oplopende groottes. Trek de verschillen tussen opeenvolgende pieken niet door naar grotere bestanden.
- **Bewijsclassificatie.** PASS bij bevestigde criteria, FAIL bij concrete afwijking, PARTIAL bij onvolledige uitvoering, BLOCKED bij omgevings- of budgetgrens, UNTESTED bij ontbrekende proef en UNSUPPORTED bij afwezige semantiek. Overgeslagen combinaties leveren geen impliciet succes op.

## Belastingsdiagnose

```sh
node scripts/retention.mjs 200 results/local/retention.json
```

[Endurance](../../../results/endurance.json) op 163a822 bevat per ronde de logische doorvoer, vier meettijden en vier p95-waarden voor de sessieassets, opgetelde RSS in bytes en cumulatieve proces-CPU in seconden. De 300 seconden zijn een ondergrens. Een begonnen ronde wordt afgemaakt vóór de afsluitende herstartcontrole.

[Retention](../../../results/retention.json) op 2515afc vergelijkt nieuwe en hergebruikte workers in twee schone Chromium-profielen. [De tweede meting](../../../results/retention-repeat.json) op ed0c05c herhaalt dezelfde opzet nadat de callbacks van de afgesloten worker expliciet zijn losgekoppeld. De volgorde is vast en de metingen omvatten de kosten van het aanroepen vanuit Playwright. De RSS-metingen na herladen of vrijgave zijn sommen over nog zichtbare processen. CDP meet alleen de doelpagina voor de V8-tellers. Een nulbalans van terminate-aanroepen is iets anders dan directe verdwijning van een proces uit de browseradministratie.

De aanvullende [Windows-proef](../../../results/windows-probe.json) op 60a6583 omvat ook Firefox via geckodriver. De velden `rawStatus` en `subview` betreffen de ruwe weergave en de gecontroleerde exacte kopie. De algemene status geldt voor de veilige route. `node scripts/check-results.mjs` verifieert de vorm en volledigheid van de kernreeksen, herhalingsaantallen, byteaantallen en koppeling van de WebKit-hertests. De controles worden bij iedere push herhaald.
