> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../../README.md).

# Experimentele opslagkern

[Consumenten in JavaScript en TypeScript](../../../../examples/) · [Contract](../../../../src/core/types.ts) · [Meetlus](../../../../src/core/benchmark.ts) · [Geheugengrenzen](../../../../src/core/plan.ts) · [Tests](../../../../src/core/core.test.ts)

Deze adapters bewaren uitsluitend synthetische proefbestanden. Ze hebben geen productieschema, herstelprotocol of duurzame retentiegarantie. Gebruik voor alle blokken van dezelfde verzameling dezelfde blokgrootte. De adapter leidt de positie van een blok uit die instelling af.

## Contract en eigendom

`run(config, signal, progress)` start één aparte moduleworker. De opgegeven adapters draaien achter elkaar. De aanroeper bepaalt de volgorde. `progress` meldt de actuele proef en herhaling, daarna elke voltooide meetrij. Verwerk `row` ook tijdens de uitvoering om resultaten bij annuleren te behouden. `run` wijst af bij afbreken of een defecte worker. Een individuele meetfout blijft als rij zichtbaar en de volgende adapter krijgt een eigen kans.

Voor directe proeven voert de aanroeper persistente bewerkingen binnen `exclusive(async () => …)` uit. Open de adapter met `openStore(backend, chunk)`. Sluit alle readers en daarna de adapter in `finally`. Verwijder vervolgens de testbestanden met `cleanupStore(backend)` binnen dezelfde lock. De algemene functie `cleanup()` neemt zelf de lock en mag dus buiten die callback worden gebruikt. De worker krijgt maximaal acht seconden om na annulering af te sluiten. Na geforceerd stoppen kan expliciet opruimen nodig zijn.

- Namen zijn vlak, 1–120 kleine ASCII-letters, cijfers, koppeltekens of underscores. Alleen het vaste voorvoegsel `hydra-mesh-file-storage-phase1-fixtures-v1-` plus adapternaam wordt voor persistentie gebruikt. Voor Cache Storage zijn de sleutels lokale URL’s. Er volgt geen netwerkverzoek.
- `put` vraagt blokken op via een asynchrone iterator. Geef uitsluitend `Uint8Array` op een gewone `ArrayBuffer`. Elk blok heeft precies `chunk` bytes behalve een eventueel kort eindblok. Een lege reeks levert een leeg bestand. Hergebruik het brongeheugen pas wanneer de iterator verdergaat.
- `read(at, length, into?)` accepteert veilige gehele byteposities binnen het bestand. De exclusieve eindgrens is `at + length`. Een nullengte op EOF is geldig. Behandel het resultaat als een **geleende, alleen-lezen weergave**. Kopieer het voor mutatie, overdracht of langer bezit. Ook met `into` kan de adapter een andere buffer teruggeven.
- `patch` overschrijft of voegt toe vanaf een bestaande positie of EOF. Een ontbrekende functie betekent dat de adapter deze operatie niet ondersteunt. Een gedeeltelijk geslaagde update kan zichtbaar zijn.
- `close()` is idempotent. Verkeerde typen en vormen geven `TypeError`, ongeldige bereiken `RangeError`, gebruik na sluiten `InvalidStateError`. Browserfouten zoals `QuotaExceededError` blijven behouden. Een vermelding in `list()` bewijst alleen aanwezigheid. Een afgebroken schrijfactie kan een onvolledig bestand achterlaten.

## Wat de adapters werkelijk meten

| Adapter | Eenheid en leespaden | Wanneer schrijven gereed is | Belangrijkste beperking |
|---|---|---|---|
| `opfs` | `getFile()` eenmaal per open, daarna `slice().arrayBuffer()` of Blob-stream | Na `close()` van de writable, bij fouten poging tot `abort()` | Een deelupdate met `keepExistingData` kan het hele bestand kopiëren |
| `sync` | Exclusieve sync-handle in worker, leeslus in bestaand geheugen | Na alle korte writes, `flush()` en `close()` | Vervanging begint met truncate en kan na uitval een prefix tonen |
| `indexeddb` | Eigen object stores voor lengtes en blokken met sleutel [naam, index] | Per blok één voltooide readwrite-transactie voor bytes en bereikte lengte | Geen transactie voor meerdere blokken samen |
| `idb` | Hetzelfde schema en dezelfde bewerkingsvolgorde via de idb-wrapper | Wachten op verzoeken en `tx.done` | Wrapper versnelt de opslagengine zelf niet |
| `cache` | Eén Response per bestand. `match` en `response.blob()` vallen binnen openen | Na `cache.put` met Blob-snapshots | Hele respons bij openen, geen echte range- of wijzigingsinterface |
| `memory` | Eigen kopie bij schrijven, vaak een bestaande weergave bij lezen | Na verwerking van de iterator | Vluchtig en begrensd door RAM |

De IndexedDB-paden publiceren na ieder blok de bereikte lengte. Het eerste blok verwijdert de oude blokken in dezelfde transactie. Voor grote bestanden biedt dit beperkte werkbuffers en een risico op een zichtbaar tussenresultaat. Bij de native uitlezing wachten we op het geslaagde leesverzoek. De wrapper kan eigen transactielogica toevoegen. De proef meet het geheel van deze verschillen. Een benchmark van deze configuratie voorspelt geen uitkomst voor bijvoorbeeld één database-transactie per duizend bestanden.

**WebKit-regressie.** De Linux-proef met Playwright WebKit 27.2 en een persistent profiel schreef bij async OPFS 8.192 bytes voor een bestand van 4.353 bytes in blokken van 4.096 bytes. Het laatste blok was een korte weergave van de hergebruikte buffer. [opfs.ts](../../../../src/core/opfs.ts) kopieert uitsluitend schrijfdelen die de backing buffer niet volledig beslaan. Dezelfde proef verifieert de lengte en alle bytes na heropening. Daarnaast bleek een kort `blocked`-event bij databaseverwijdering mogelijk terwijl de net gesloten verbinding afbouwde. De opruiming wacht maximaal drie seconden na dit event op bevestiging.

## Meetmethode

1. Controleer invoer, mogelijkheden en budget, ruim alleen de betreffende proefruimte op en open de adapter. Een API op een prototype is een aanwijzing. Succesvolle verwerking en controle bepalen bruikbaarheid.
2. Genereer binaire blokken op aanvraag uit seed, bestandsnummer en woordpositie, inclusief hoge offsetbits. De comprimeerbare variant herhaalt tekst met om de 512 bytes een positieafhankelijk woord. Vergelijk elke gelezen byte met onafhankelijk opnieuw gegenereerde inhoud. De generatieve browsertest gebruikt daarnaast een afzonderlijk model zonder deze generator.
3. Voer per operatie één volledige, ongepubliceerde opwarmronde uit. Meet daarna `repeats` keer. Schrijven in de gewone sequentiële proef meet na de opwarming dus vervanging. De beheerproef meet creatie op een lege verzameling. Leesproeven profiteren van recente schrijfacties en controlelezingen. Geen van deze tijden bewijst een koude fysieke schijflezing.
4. `wallMs` omvat het volledige meetvenster. `ms = max(0, wallMs − generateMs − verifyMs)`. Na schrijven wordt het bestand apart geopend en gecontroleerd. De duur van een aanvullende stap na de meting staat in `postcheckMs`. Tel die bij `wallMs` voor de looptijd inclusief nacontrole. Setup en de opwarming ontbreken in beide. Voor de totale tijd van een reeks is er de looptijd van het buitenste harnas.
5. De afgetrokken tijd is uitsluitend de gemeten JS-tijd in de generator en controle. Bij parallelle taken, vooruitlezen en asynchrone opslag kan I/O daarmee overlappen. Vergelijk dan ook `wallMs`. De aangepaste tijd bevat onder meer API-aanroepen, promises, meting, boekhouding en af en toe een onderbreking voor annuleren. Interpretatie als apparaattijd of fysieke doorvoer is onjuist.
6. Een sample is een **hele proef**. `operations` telt de logische bestanden, bereiken of bewerkingen voor die proef. `bytes` telt geleverde of geschreven nuttige bytes, inclusief cachehits. `readCalls` telt gecontroleerde delen. Bij beheer zijn er bewerkingen zonder payload. `firstByteMs` loopt tot de eerste teruggegeven bytegroep, dus voor een heel-bufferproef tot de hele buffer beschikbaar is.
7. Rapporteer de mediaan van de tijden en afzonderlijk de mediaan van `bytes / (1000 × ms)` in decimale MB/s. Bij onmeetbaar korte intervallen staat er nul. Gebruik dan meer bestanden en rapporteer geen snelheid uit die nul. P95 en p99 gebruiken de dichtstvolgende rang naar boven. Bij minder dan twintig samples is p95 het maximum, met weinig bewijs over de staart.

## Patronen en werkelijke omvang

| Patroon | Werk per gemeten herhaling |
|---|---|
| `read`, `write`, `sequential` | Volledige verzameling, één bestand tegelijk, één hergebruikte bron of bestemming per bestand. Sequentieel rapporteert schrijven en lezen apart |
| `random` | Per bestand begin, laatste byte, laatste 4 KiB, elke geldige positie op −1/0/+1 rond 2 en 4 GB én GiB, plus 32 seedposities. Lengte hoogstens 4.096 bytes, blokgrootte en resterende lengte |
| `concurrent` | Hoogstens min(aantal, gelijktijdigheid) onafhankelijke schrijvers. Bij meer leestaken dan bestanden delen lezers dezelfde geopende reader en lezen ieder het volledige bestand. Dit zijn taken in één worker. Synchrone aanroepen binnen die worker lopen serieel |
| `management` | Alle bestanden aanmaken, vlakke lijst en metadata controleren, één bestand kopiëren en via kopiëren plus verwijderen verplaatsen, alles individueel verwijderen. De verplaatsing is niet atomair. Geen native rename of geneste mappen |
| `update` | Per bestand één willekeurige overschrijving of append van maximaal 4.096 bytes. Volledige reconstructie vóór en alle bytes controleren na de meting |
| `movement` | Bestand 0, volledig of in delen. Eén extra vooruitgestarte leesactie, native Blob-streams waar beschikbaar, directe WASM-bestemming bij sync en rondreizen via de hoofdthread |
| `cache` | Bestand 0 met 192 blokvragen per strategie en een lege softwarecache aan het begin van elke proef |
| `peer` | Eén extra synthetische inkomende stroom. In twee varianten 2 ms gevraagde vertraging per zestien blokken, vóór levering of na consumptie. Onderbreek na één blok en meet apart het toevoegen van een laatste deel aan een bevestigde prefix. Geen netwerkverkeer |
| `mixed` | Lees 32 maal de eerste maximaal 16 KiB van vier bestanden van 100, 4.096, 65.536 en 262.144 bytes, begrensd door de ingestelde bestandsgrootte. Herhaal naast een volledige scan en een inkomend bestand. `uiP95Ms` en `uiMaxMs` meten openen tot beschikbare bytes, exclusief grafische weergave |

Bij `peer`, `movement` en `cache` staan alle gevraagde bestanden vooraf klaar, maar de meting varieert één bestand of stroom. Gebruik daarom voor deze drie patronen bij voorkeur **één bestand**. De overdrachtstest bewaart één bronblok tegelijk. `maxDemandGapMs` meet hoe lang het duurt voordat de iterator opnieuw kan leveren, inclusief eventuele ingevoegde vertraging. De hervattingsproef maakt expliciet een nieuwe geldige prefix. De afgebroken proef vormt geen herstelgarantie.

## Geheugen en kopieën

Bij sync OPFS en een enkelvoudige scan van bestanden van **1, 4 of 16 GiB** is de eigen bestemming bij blokken van 4 MiB steeds 4 MiB. De controle gebruikt nog eens maximaal 4 MiB. De scan leest dan respectievelijk 256, 1.024 of 4.096 blokken. Dit is een afleiding uit de code. Of het apparaat de bestanden kwijt kan en hoeveel geheugen de browser intern gebruikt zijn andere vragen.

| Pad | Wat op JavaScript-niveau zichtbaar is |
|---|---|
| `subarray`, TypedArray-weergave | Dezelfde buffer, geen duplicatie van de bytes voor de weergave |
| `Blob.slice` en daarna `arrayBuffer()` | De slice biedt een bereik. De uitlezing levert een nieuwe buffer |
| `Blob.stream()` met BYOB | De reader kan een nieuwe weergave teruggeven en de oude buffer loskoppelen. Gebruik de teruggegeven buffer voor de volgende aanvraag |
| Sync-handle | `destinationUses` telt teruggegeven deelweergaven op de aangeleverde buffer, inclusief een WASM-geheugenproef. Interne browserkopieën blijven onbekend |
| IndexedDB | Een request per geraakt blok. Structured clone kan de hele backing buffer meenemen. Bereiken over meerdere blokken vereisen bovendien samenvoegen met `set` |
| Worker-rondreis | Eén expliciete stagingkopie per bereik. `stagingCopies` telt de nuttige bytes van die kopieën, `roundTripMs` de berichttijd. Clone verstuurt het blok in beide richtingen, transfer verplaatst eigendom en gedeeld geheugen vereist isolatie |
| RAM-cache | Elke opname maakt een eigen kopie. `cacheCopiedBytes` telt de bytes. Een hit geeft een geleende weergave terug |

De rondreis gebruikt in alle drie de gevallen dezelfde blokgrote stagingbuffer. Bij een kort eindblok kan de verzonden buffer dus groter zijn dan de nuttige payload. De ontvanger bevestigt het bericht zonder inferentie. Voor gedeeld geheugen wacht de worker op die bevestiging voordat hij de buffer opnieuw vult. Werkelijke gelijktijdige mutatie vraagt extra synchronisatie. De proef toont geen geheugenmapping of fysieke nul-kopie.

### Grenzen voor uitvoering

`estimate` berekent een **planningsbedrag**. De kern controleert de adapter ook apart, zodat een te dure RAM-referentie de andere metingen niet blokkeert. De basisschatting voor werkbuffers is max(256 KiB, effectieve blokgrootte) × (4 + 4 × aantal taken). Er zijn aparte toeslagen voor bestanden, cache, responsen en volledige buffers. De runtime begrenst deze schatting op 512 MiB en op het ingestelde budget. Dit is geen limiet op het browserproces, heap, GC of bestandscache.

Er geldt maximaal 32 MiB en 8.192 delen per Cache Storage-respons, 64 MiB per bestand voor de geheugenvergelijking, 128 MiB cache voor de trace en 8.388.608 basisblokken per collectie. De reguliere persistente schatting reserveert twee keer de payload plus overhead. De sync-adapter vervangt op dezelfde plaats en reserveert één keer plus overhead. Voor de adapter mag de schatting hoogstens de helft van de gerapporteerde vrije quota innemen. Ontbreekt een schatting, dan ligt de grens op 32 MiB. Quota zijn indicatief. Controleer vóór handmatige GiB-proeven ook de feitelijk vrije apparaatruimte.

## Cachevergelijking

[cache.ts](../../../../src/core/cache.ts) vraagt blokken van maximaal 64 KiB op, steeds binnen de ingestelde blokgrootte. In beide helften van 96 vragen zit een reeks van 32 opeenvolgende aanvragen. Buiten die reeks komt ongeveer 80% uit maximaal vier populaire blokken. In de tweede helft verschuiven die naar het einde. Meet dezelfde reeks zonder cache, met LRU en met opname bij de tweede waarneming. De laatste strategie onthoudt maximaal 256 recente gemiste sleutels. De opslag is begrensd op nuttige bytes en maximaal 1.024 blokken. Weggooien van een ongebruikt blok telt als `unusedEvictions`.

Vergelijk `hitRate`, `byteHitRate`, `fetchMs`, `lookupMs`, `insertMs` inclusief verdringing, `peakCacheBytes` en de totale tijd. De kern meet alleen de opslag van gegevens in de cache. De Map- en Set-administratie zit buiten de byteteller. Even en oneven seeds keren de beleidsvolgorde om. Houd seeds voor keuze en onafhankelijke validatie uiteen. Bij een andere bestandsversie moet de hele cache van die versie vervallen.

Deze kleine vergelijking stelt een concrete vraag over vervuiling door scans. LFU kan oude populariteit vasthouden na een wisseling. 2Q of ARC voegt meerdere wachtrijen of een adaptieve balans toe. TinyLFU vraagt extra frequentietellers met veroudering. Variabele blokgroottes en dure herlaadpaden kunnen selectie op grootte of bespaarde tijd rechtvaardigen. Deze alternatieven hebben hier geen gemeten rangorde. Voor één doorlopende scan kan zelfs het vullen van een cache verspilling zijn.
