> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../README.md).

# Managementsamenvatting

**Kies voor Hydra Mesh OPFS voor bestandsinhoud, een kleine IndexedDB-catalogus via `idb` voor versies en beleid, en één vaste terugvaloptie bij eerste ingebruikname.** Laat een dedicated worker grote bestanden rechtstreeks in herbruikbare buffers lezen met `FileSystemSyncAccessHandle`. Gebruik de asynchrone OPFS-API voor bestandsreferenties, streams en waar een sync-handle ontbreekt. Als OPFS bij eerste ingebruikname onbruikbaar is, kan dezelfde publieke interface op blokken in IndexedDB werken.

Drie waarnemingen bepalen het advies.

1. Bij een **geverifieerde vervanging van 4 MiB** kostte het sync-pad inclusief publicatie en opruiming mediaan 20,5–34,5 ms in de drie Linux-engines. Het IDB-blokpad kostte 61,5–70,8 ms. Bij **4 KiB** won IndexedDB in Chromium en Firefox, maar asynchrone OPFS in Playwright WebKit.
2. **Automatische plaatsing** hielp vooral in Firefox. Bij een wisselende werklast daalde de mediaan daar van 417 naar 275 ms, exclusief 800 ms training. Chromium ging van 75,6 naar 96,4 ms. WebKit koos bij beide methoden steeds OPFS. Een algemene automatische migratielaag mist daarmee een onderbouwing.
3. **Onderbreking is een normaal scenario.** In de herstelproef bleef bij drie harde Chromium-stops precies de verwachte oude of nieuwe generatie actief. Bewaar nieuwe inhoud apart totdat verificatie en indextransactie klaar zijn. Het browserproces beëindigen test geen stroomuitval.

**Fase 1 eindigt met een architectuurkeuze voor de eigenaar.** De [benchmark](https://hydra-mesh.github.io/file-storage/), [adapters](../../src/core/), [herstelproeven](../../src/recovery/) en [API-schets](API.md) zijn experimenteel. De productiebibliotheek is niet gestart.

## Beslistabel

De cijfers hieronder komen van één gedeelde Linux-VM. Voor een onderlinge vergelijking omvat de publicatieproef in elke rij dezelfde aparte pointertransactie. De test meet dus ook bij IDB een extra publicatiestap. De alternatieve, volledig geïntegreerde IDB-transactie is nog niet gemeten.

| Keuze | Mogelijkheden en meting | Betrouwbaarheid en beperkingen | Onderhoud | Bewijs |
| --- | --- | --- | --- | --- |
| **OPFS, worker en kleine IDB-catalogus** | Bereiken, streams, WASM-bestemming, versie-index. Sync 4 MiB inclusief publicatie 32,45 / 34,5 / 20,5 ms in Chromium / Firefox / WebKit | Geen gedeelde transactie over beide API's. Versiewissel en herstel vereist. Exclusieve handles begrenzen parallelisme | Middel, aparte catalogus en worker | Sterk voor gemeten VM-paden, middel voor gezamenlijk herstel, laag voor mobiel |
| Alleen asynchrone OPFS met mappen | Eenvoudige File- en Blob-toegang. Publicatieproef mét externe index 55,55 / 53 / 61 ms | Individueel sluiten is bruikbaar. Voor aliassen, pins en herstel is een eigen manifest nodig. Zuivere mapvariant niet integraal gemeten | Laag voor alleen losse bestanden, hoger met eigen index | Middel |
| Alleen IndexedDB in blokken | Atomair binnen één DB mogelijk. Gemeten 4 MiB 70,8 / 67 / 61,5 ms. Kleine dossiers sterk | Zelf streaming, blokindeling en versieopruiming maken. Huidige benchmark commit per blok | Middel | Sterk voor dit schema, beperkt voor andere transactiegroottes |
| Handmatige IDB-keuze voor kleine documentverzamelingen | 10.000 nieuwe bestanden van 100 B in Chromium in 3,21 s tegen 19,73 s met sync OPFS | Extra fysiek formaat. Logische plaatsing moet stabiel blijven | Middel tot hoog | Middel voor kleine objecten, één zware telronde |
| Automatische keuze per bestand | Firefox profiteerde bij documenten en de wisselproef. Vaste 64 KiB-grens verloor bij bereikreads op alle engines | Training, verkeerde voorspellingen, dubbele ruimte bij migratie, twee herstelpaden | Hoog | Wisselend, onvoldoende voor standaardbeleid |
| Cache Storage of eigen runtimecache | Volledige URL-responses. Warme Tiny Q8-invoer via Cache API 72,5 ms in Chromium | Geen passende willekeurige updates, afhankelijk van cache-eigendom en quota | Laag binnen een bestaande runtime, hoog voor bestandssemantiek | Middel voor complete artefacten |
| SQLite WASM met VFS | SQL-indexen, transacties, mogelijk minder openkosten bij kleine rijen | Extra WASM-heap, VFS en lockbeleid, transacties omvatten externe OPFS-objecten niet | Hoog | Brononderzoek. Geen gemeten voorsprong, UNTESTED als adapter |

## Welke bestaande library en welke native API’s?

**Gebruik `idb` voor de catalogus.** De onderzochte 8.0.4-distributie heeft geen directe runtimeafhankelijkheden en mat 1.413 gzip-bytes in de gebruikte bundelproef. De reden is de kleine Promise-interface en expliciete `tx.done`. Bij tien keer 4 KiB lezen mat Chromium 2,08 ms via de wrapper en 1,99 ms direct. Bij 16 MiB 59,07 versus 58,05 ms. Andere combinaties wisselden van volgorde. Dit bewijst geen vaste overhead. Houd databasewerk binnen de transactie en wacht op verzoek én voltooiing.

Gebruik rechtstreeks OPFS, File, Blob, typed arrays, streams, workers, Web Locks, AbortSignal en StorageManager. Laat een picker een optionele import- of exportadapter zijn. Dexie is interessant voor rijkere query’s. localForage, browser-fs-access, virtuele filesystems en contentnetwerken lossen andere deelproblemen op. SQLite WASM biedt zinvolle transacties als SQL zelf een eis wordt. De onderhouds- en bundelkosten zijn voor alleen bestandsbytes moeilijk te rechtvaardigen. Zie de [technologiematrix](../libraries.md), [platformbronnen](../browser.md) en [bekende fouten](../risks.md).

## Is OPFS universeel? Wanneer is IndexedDB geschikter?

**Nee.** Toegang tot de root bleek in een tijdelijk WebKit-profiel onmogelijk. In de Windows-versie van Playwright WebKit kon zelfs een geopende root samengaan met falende writes. Test daarom schrijven, sluiten, opnieuw openen en vergelijken van bytes per route. Sla de keuze bij initialisatie op. Bij tijdelijk verlies van de gekozen route moet de app een herstelbare fout krijgen. Open dan geen tweede lege catalogus.

| Werklast | Synchrone OPFS | Asynchrone OPFS | IndexedDB |
| --- | ---: | ---: | ---: |
| Chromium, tien bestanden van 4 KiB lezen | 5,64 ms | 5,50 ms | 1,99 ms |
| Firefox, tien bestanden van 4 KiB lezen | 39,72 ms | 6,24 ms | 3,02 ms |
| WebKit, tien bestanden van 4 KiB lezen | 3,36 ms | 16,78 ms | 5,18 ms |
| Chromium, één bestand van 16 MiB lezen | 2,26 ms | 43,96 ms | 58,05 ms |
| Firefox, één bestand van 16 MiB lezen | 12,52 ms | 50,96 ms | 92,26 ms |
| WebKit, één bestand van 16 MiB lezen | 2,16 ms | 69,18 ms | 64,18 ms |
| Chromium, 35 delen van één bestand van 16 MiB | 0,65 ms | 13,38 ms | 22,92 ms |
| Firefox, dezelfde 35 delen | 4,78 ms | 5,18 ms | 37,16 ms |
| WebKit, dezelfde 35 delen in een nieuw profiel | 0,50 ms | 22,54 ms | 32,08 ms |

Hier gaat het om warme, voor JS-generatie en bytecontrole gecorrigeerde API-tijden. Voor 16 MiB in Chromium was de volledige gecontroleerde leestijd via sync OPFS 20,11 ms. De 2,26 ms uit de tabel zijn geen koude schijfmeting. Bij 1 GiB en blokken van 4 MiB waren de overeenkomstige medianen 1.983,3 en 172,25 ms, met slechts twee herhalingen. [Alle samples en spreiding](../../results/TABLES.md).

De telling laat zien waar een index helpt. Het opsommen van 10.000 namen duurde 8,3 ms in IndexedDB, 224,4 ms in de sync-OPFS-proef en 281,8 ms in de async-proef. Beide OPFS-varianten gebruiken dezelfde asynchrone directory-API. Individueel verwijderen duurde bij IDB juist 8,97 s tegen 1,78 s bij het sync-pad. Meet batched deletes vóór een productieoptimalisatie. Stop toepassingsspecifieke JSON-tabellen in de toepassing.

## Hoe slim moet plaatsing zijn?

Een **hybride opdeling naar verantwoordelijkheid** is gerechtvaardigd. Eén kleine index vereenvoudigt versies, verwijzingen en het beheren van grote aantallen namen. De inhoud blijft op één gekozen plaats. Kies daarnaast een leespadspecialisatie op basis van de consumer. Bestandsnaam, MIME-type of extensie zijn onvoldoende bewijs van toekomstig hergebruik.

De [plaatsingsproef](../../scripts/placement.ts) roteerde vijf methoden op 24 ongeziene bestanden met andere groottes en seeds dan de training. Bij wisselen van volledige naar verspreide toegang kostte een vaste grens van 64 KiB 211,7 / 381 / 235 ms. Een toegangshint kwam op 92,8 / 301 / 96 ms. Vaste sync-OPFS kwam op 75,6 / 417 / 62 ms. Het gekalibreerde pad kostte 96,4 / 275 / 72 ms. In WebKit koos kalibratie telkens sync. Het tijdsverschil bij dezelfde keuze illustreert de ruis. De beslisfunctie zelf bleef bij deze proef onder 1 µs per bestand. De eenmalige training kostte 482–800 ms.

In Firefox zou de gemeten winst van 142 ms per identieke wisselproef de training na ongeveer zes herhalingen kunnen terugverdienen. Dit is een **berekening** bij gelijkblijvende toegang. De gecontroleerde verhuizing van één shard van iets meer dan 8 MiB kostte al 58,5–180,25 ms afhankelijk van engine en richting. Vermijd migratie in de eerste versie. Eventuele latere migratie vergt een minimumverblijftijd, een reproduceerbare winst die kopie en verificatie ruim compenseert, vrije stagingruimte en een expliciete uitsluiting voor actieve of beschermde inhoud.

## Welke cache is praktisch?

Begin met **geen eigen RAM-cache** op het snelle sync-pad. Bied optioneel een bytegrens per versie met toelating bij het tweede bezoek en LRU-verdringing voor herhaalde dure reads. Sla eenmalige scans over. Gebruik de cache van een runtime wanneer die het model al bezit.

Bij 192 aanvragen, blokken van 64 KiB en 512 KiB ruimte kregen LRU en toelating bij de tweede vraag allebei 83 treffers, 43,23% van de bytes. De tweede aanpak kopieerde 1.344 KiB in plaats van 6.976 KiB en verdreef 8 ongebruikte blokken tegenover 89. De Chromium async-route ging van 99,63 ms zonder cache naar 53,87 ms. Firefox IDB profiteerde iets meer van gewone LRU, 34,20 ms tegenover 41,26 ms. In WebKit was LRU bij async OPFS veel sneller dan de tweede-toegangsstrategie. Op de oudere onafhankelijke Chromium-trace met seed 8113 kostte sync zonder cache 2,3 ms en met uitgestelde toelating 2,9 ms. De rangorde is onvoldoende stabiel voor een algemene winnaar. [Alternatieven, waaronder ARC, LFU, 2Q en TinyLFU](../cache.md).

## Hoeveel RAM en hoeveel kopieën?

Een **streamende lezer** heeft ruimte nodig voor de actieve blokken en de consumer. Een volledig gematerialiseerde buffer kost minimaal de bestandsgrootte aan adresseerbaar geheugen. Een tweede volledige kopie verdubbelt dat deel van het budget. Een losse allocatie van meerdere GiB kan al eerder falen. Een WASM32-adresruimte is maximaal 4 GiB inclusief codegerelateerde data, heap en overige buffers.

| Logische grootte | Werking met twee blokken van 4 MiB | Wat daadwerkelijk is vastgesteld |
| --- | --- | --- |
| 1 GB of 1 GiB | 8 MiB expliciete bron en bestemming plus runtime | 1 GiB + 4.097 B PASS. Chromium-procesgroep piekte op 537,4 MiB, 58,8 boven de beginmeting |
| 4 GB of 4 GiB | Dezelfde 8 MiB in de proef | 4 GiB + 4.097 B PASS. Piek 571,3 MiB, 10,6 boven de al opgewarmde beginmeting |
| 16 GB of 16 GiB | Zelfde blokbudget **geraamd** bij streaming | BLOCKED op 10 GiB browserquotum, evenals 8 GiB. Geen gemeten RAM-minimum of bewijs van toegankelijkheid |

GB is 1.000.000.000 bytes. GiB is 1.073.741.824 bytes. De [grensproef](../../results/boundary.jsonl) controleerde onder meer de byte net onder, op en boven 2 en 4 GB en GiB, schreef de hele fixture en verifieerde daarna drie volledige scans. De som van proces-RSS telt mogelijk gedeeld geheugen dubbel en bevat de browser, workers en instrumentatie. De tweede en derde proef hergebruiken dezelfde browser. De kleinere stijging bij 4 GiB bewijst geen lagere geheugenbehoefte.

- Een typed-arrayview voegt geen JS-payloadkopie toe. Een File of Blob is een referentie met implementatieafhankelijke interne kosten. Een `slice().arrayBuffer()` levert een nieuwe zichtbare bestemming. Daarna kost `heap.set` nog één expliciete volledige kopie van dat deel.
- Het sync-pad vulde een bestaande WASM-bestemming in alle drie de engines. Na de read volgden **nul extra JS-kopieën** voor de consumer in dezelfde worker. De browser kan intern kopiëren. Er is geen draagbare mmap-garantie.
- Bij 4 MiB aan blokken gebruikte de echo één expliciete stagingkopie per blok. Structured clone maakt twee logisch onafhankelijke payloads voor heen- en terugweg. Transfer geeft eigendom door en detacht de afzender. SharedArrayBuffer deelt de bestemming en vereist isolatie en synchronisatie. Chromium sync inclusief ophalen en echo kostte 7,64 / 5,35 / 3,09 ms voor clone / transfer / gedeeld. De publieke site kan zonder isolatie het gedeelde pad als UNSUPPORTED rapporteren.
- In de Chromium-blokproef ging het async-leespad van 14 MB/s bij 4 KiB naar 556 MB/s bij 1 MiB. Sync piekte bij 64 KiB op deze warme proef. **Startvoorstel** is 256 KiB tot 1 MiB voor sequentiële overdracht en een passende kleine range voor headers. Voorlezen en BYOB zijn optionele optimalisaties. Extra gelijktijdige buffers gaan van het gezamenlijke budget af.

## Wat betekent dit voor Hydra?

**Whisper.** Twee werkelijke, gepinde ONNX-bestanden van Xenova Whisper Tiny Q8, samen 40.852.675 bytes, werden in Chromium geladen en als twee ONNX Runtime Web-sessies geïnitialiseerd. Beide sessies bleven tegelijk actief. De herhaalproef gebruikte één WASM-thread. Onderstaande tijden zijn sommen over beide bestanden. De vier warme rondes geven een mediaan.

| Situatie | Cache API naar runtime | OPFS naar runtime | Initialisatie na lezen, Cache / OPFS |
| --- | ---: | ---: | ---: |
| Eerste vulling, lokale bron | 854,9 ms | 1.151,0 ms | 731,3 / 176,1 ms |
| Warme heropening | 72,5 ms | 45,7 ms | 164,4 / 158,8 ms |
| Alleen encoder opnieuw ophalen | 263,7 ms | 160,7 ms | 167,9 / 165,3 ms |

De eerste Cache-ronde startte ook de WASM-runtime. De lokale fetch via Playwright voegt aanzienlijke transportkosten toe. Het procesmaximum van circa 925 MiB omvat onder meer JS, modelbuffers en ORT. Beide routes materialiseren één volledige component per aanroep. Het betreft de Cache API als representatie van de gebruikelijke responsecache en rechtstreeks ORT, geen gemeten Transformers.js-pipeline of tijd tot eerste transcript. Laat een bestaande runtimecache eigenaar blijven als hergebruik buiten de runtime niet nodig is. Vermijd twee duurzame exemplaren. [Ruwe herhaling](../../results/whisper-repeat.json).

**GGUF en verdeelde lagen.** De [modelproef](scripts/model.md) parseerde twee synthetische GGUF-v3-indexen. Op het Chromium-sync-pad kostten de headers samen 2,8 ms, twee geselecteerde tensoren van elk 1 MiB 4,65 ms en beide volledige shards 26,9 ms. De selectieve route vereist kennis van offsets en eventueel uitlijning, gedeelde tensoren en afhankelijkheden. De opslag kan delen leveren. Daaruit volgt nog geen gedeeltelijke initialisatie van llama.cpp. Een bestaande wllama-cache kan een snellere interne route hebben dan een aangeleverde Blob. Gebruik de [consumeranalyse](../integration.md) vóór vervanging van die cache.

**Inkomende bestanden.** De echte peer-network-interface kan rechtstreeks naar een tijdelijke OPFS-writer schrijven. Accepteer alleen een geautoriseerd aanbod en valideer offset en lengte. Wacht binnen `write` op de sink en publiceer pas bij geverifieerde voltooiing. In [14 loopbackproeven](../../results/peer.json) stond maximaal één write van 256 KiB tegelijk open. Voor 4.194.957 bytes was de mediaan 275 ms, bij een trage bron 550 ms en bij een trage sink 510 ms. Beide onderbrekingen behielden uitsluitend een gecontroleerde prefix van 1 MiB. Bij hervatten kwamen nog 3.146.381 bytes binnen. Dit begrenst de actieve sinkbuffer. Interne netwerkbuffers zijn niet meegeteld. De geteste peer-revisie heeft zelf een grens van 8 GiB. Grotere modellen vragen om shards buiten de opslaglaag.

**Kaarten en gelijktijdige belasting.** De sessieproef bevat kleine configuraties, miniaturen, SVG, tekst en PDF. In de Chromium-modelproef steeg de mediane tijd voor het lezen van de assets van 12,9 naar 38,85 ms bij sync OPFS en van 7,05 naar 50,05 ms bij IDB tijdens modelscan, overdracht en rekenbelasting. Bij de afzonderlijke gemengde proef steeg de Chromium-p95 per kleine aanvraag voor sync van 0,45 naar 4,23 ms. Dit zijn I/O-waarnemingen. Er is geen beelddecodering, echte GPU-inferentie of uitkomst over ervaren vloeiendheid. Geef korte interactieve reads voorrang boven bulkvoorlezen en laat de applicatie de globale planning doen.

## Blijft de belasting beheersbaar?

De [vijfminutenproef](../../results/endurance.json) op Chromium voltooide 850 gemengde cycli en een nieuwe proef na opruiming. Elke cyclus verwerkte twee scenario’s met vier herhalingen na opwarming. De werkerteller stond na iedere cyclus op nul. De gemeten doorvoer bleef vergelijkbaar. De **geheugenstabiliteit is PARTIAL**.

| Venster | Mediane logische MB/s | p95 proeftijd | Mediaan proces-RSS |
| --- | ---: | ---: | ---: |
| 0–60 s | 388 | 38,6 ms | 541 MiB |
| 120–180 s | 380 | 43,1 ms | 629 MiB |
| 240–300 s | 398 | 41,9 ms | 685 MiB |

Daarom volgden twee aparte [diagnoses](../../results/retention.json) met ieder 200 cycli per profiel. Bij een nieuwe worker per cyclus daalden de listener-tellers na geforceerde garbage collection van 535 naar 47, met nul zichtbare workers in rust. De V8-heap van de pagina zakte naar 4,41 MiB. De [herhaling met expliciete callbackopruiming](../../results/retention-repeat.json) eindigde op dezelfde 47 listeners en 4,41 MiB. Het procesgeheugen keerde in beide gevallen niet helemaal naar het beginniveau terug. De oorzaak kan onder meer in browsercaches, allocators en meetinstrumentatie zitten. De proef kan een browserintern lek niet uitsluiten.

Hergebruik van één worker verlaagde de mediane volledige cyclustijd in de herhaling van 332 naar 298 ms. Na opruiming en gedwongen GC bleef de procesgroep op 559 MiB tegen 567 MiB bij nieuwe workers. Dit is een reden om de productievariant één begrensde worker per actieve opslaginstantie te laten onderzoeken. Het is geen bewijs dat hergebruik alle groei voorkomt. Herhaal urenlange sessies op beperkte apparatuur en meet ook de runtime die de bytes consumeert.

## Wat blijft er over na uitval?

**Meerdere tabs en workers zijn bruikbaar met expliciete coördinatie.** Web Locks zijn coöperatief. Een exclusieve sync-handle op één bestand kan een tweede opener blokkeren. Gebruik één eigenaar per actieve handle, deel werk binnen die worker en begrens de wachtrij. Gebruik een gedeeld leesrecht per generatie en een exclusief publicatierecht per logische sleutel. Bescherm actieve versies tegen opruiming tot de laatste lezer weg is. Een geparkeerde tab kan een lock vasthouden. Geef de caller dan een annuleerbare wachttijd en overschrijf geen lock op grond van alleen een klok.

1. Reserveer ruimte voor de oude en de nieuwe generatie. Maak onder een nieuwe fysieke naam een stagingbestand. Een mislukte sync-write kan een zichtbaar bestandsdeel achterlaten.
2. Sluit de writer, gebruik `flush` waar van toepassing en controleer lengte en inhoud. Een opgeloste write zegt niets over afwerking van de hele versie.
3. Controleer de verwachte vorige versie en wissel de actieve verwijzing in één korte IDB-transactie. Wacht op voltooiing. Een succesvolle losse IDB-request kan nog worden gevolgd door een abort. Gebruik waar nodig de strikte duurzaamheidsoptie. De transactie omvat geen OPFS-bytes.
4. Houd bij herstel eerst de actieve gegevens tegen het licht. Houd onzekere of beschermde inhoud apart. Verwijder een oude versie of een achtergebleven bestand pas na controle van catalogus, aliassen en lezers. Maak de procedure veilig bij een tweede uitvoering. Bij een verloren antwoord kan de nieuwe versie al actief zijn.

De [herstelmatrix](src/recovery/README.md) telt 47 geslaagde scenariocontroles met daarbinnen 28 injectie- en integriteitsproeven per engine. Na een geforceerde Chromium-stop tijdens schrijven, na sluiten en na publicatie verscheen respectievelijk oud, oud en nieuw. De proef onder quotumdruk liet de vorige versie intact. Een herstart en een processtop zijn beide zwakker bewijs dan herstel na fysieke stroomuitval. Een catalogus kan ook naar ontbrekende bytes wijzen. Herstel dan een gecontroleerde oudere versie, bied opnieuw downloaden aan bij reproduceerbare bestanden of meld expliciet gegevensverlies.

De tijdelijke, reproduceerbare, eigen, beschermde, gepinde en actieve categorieën krijgen **een veto per verwijzing**. Pas nadat alle logische verwijzingen vrijgegeven zijn, mag dezelfde inhoud één keer als vrij te maken ruimte meetellen. De [beleidsproef](../../src/recovery/pressure.ts) geeft advies en wist zelf niets. Voer geen automatische deduplicatie van privé-inhoud in de eerste versie in. Laat de app om persistentie vragen en een export- of back-uproute bieden. Browserbeleid, profielverwijdering en expliciet wissen kunnen iedere pin tenietdoen.

## Browsergrenzen en bewijskracht

| Testomgeving | Bewijs | Grens |
| --- | --- | --- |
| Linux-VM, Chromium 161, Firefox 162.0.1, Playwright WebKit 27.2 | PASS voor volledige geverifieerde basis-I/O, worker- en herstelscenario's. Zes geblokkeerde budgetcontroles slaagden bij herhaling in een vers profiel | Interne opslag en timing verschillen. De oorspronkelijke weigeringen blijven in de resultaten |
| Playwright WebKit, Linux | FAIL voor ruwe asynchrone OPFS-write van een subarray. PASS met een buffer van exacte lengte | Een deelweergave van twee bytes kon alle vier bytes opslaan. Een poolbuffer kan zo onbedoelde gegevens lekken |
| Windows-runner | PASS voor de snelle test met geïnstalleerde Chrome 159, Edge 159 en Firefox 162 | Windows Playwright WebKit exposeerde onbruikbare OPFS-interfaces. Na schrijfprobe bleven vier bruikbare methoden over. Herstel daar BLOCKED |
| macOS-runner | PASS voor de snelle test met Chrome 159 en echte Safari 27.2 via safaridriver | Dit is een afzonderlijke smokeproef. Playwright WebKit is geen vervanging voor Safari |
| Tijdelijke profielen, offline en lifecycle | PASS voor de geteste fallback, offlineheropening via een lokale service worker en gecontroleerde freeze/resume in Chromium | Niet alle privévensters gedragen zich hetzelfde. Headless achtergrondtabs bleven zichtbaar |
| Android Chrome, iOS/iPadOS Safari, fysieke consumentenapparaten | BLOCKED door ontbrekende apparaten | Geen afgeleide cijfers of gesimuleerde mobiele prestaties |

**Grootste beperkingen.** De resultaten meten browserpaden op virtuele hardware, met veel warme herlezingen, weinig staartsamples en geen onafhankelijke fysieke schijfmeting. De structuur van IDB, één transactie per blok, is één keuze. Eén grote transactie voor veel kleine bestanden kan anders presteren. De proefopstelling met gedeelde buffers gebruikt cross-origin isolatie, de publieke site gewoonlijk niet. Controleer browserondersteuning bij ieder gebruik. Zie de [onafhankelijke toets](../review.md).

## Prioriteiten na expliciete goedkeuring

1. **Correctheid en herstel eerst.** Leg namespace, versiecontract, eigendom van buffers, annulering en foutcodes vast. Bouw één catalogus en één betrouwbare OPFS-route. Herhaal alle injectiepunten, ook rond de sync- en blokpaden en bij oudere pagina’s tijdens een schemawijziging.
2. **Begrensde lees- en schrijfpaden.** Implementeer een worker met begrensde aanvragen, korte range-reads, streams met tegendruk en beschermde snapshots. Controleer overdracht en de levensduur van leningen. Voeg de IDB-fallback alleen bij initialisatie toe, met hetzelfde herstelcontract.
3. **Integreer via de applicatie.** Koppel de optionele device-profiler-invoer, transfer-sink en schedulerstatistiek. Meet Tiny en echte GGUF-shards met de daadwerkelijke consumers en vergelijk opnieuw met de ingebouwde caches. De bibliotheken blijven onafhankelijk.
4. **Toets op fysieke apparaten.** Vergelijk de twee dominante werksets, stroomverbruik, langdurige sessies en druk op opslag op minstens een zuinige Android-telefoon, iPhone, iPad en een laptop met beperkte RAM. Herhaal op Safari en in privévensters na een echte achtergrondpauze. Voer een stroomuitvalproef uitsluitend uit op een daarvoor bestemd apparaat.
5. **Optimaliseer selectief.** Overweeg pas na die metingen handmatige documentprofielen, een begrensde tweedebezoekcache, veilige resumable writes en eventueel plaatsingsregels. Neem migratie- en beheerkosten mee.

**Aan de eigenaar.** De voorgestelde keuze is één vaste inhoudsbackend per namespace met een onafhankelijke catalogus, een snel workerpad en een expliciete IDB-terugval bij ingebruikname. De [API](API.md) is voorlopig. Verdere productieontwikkeling wacht op jouw besluit.
