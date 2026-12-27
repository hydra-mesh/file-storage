> Historical research in Dutch. See the [current guide](../README.md).

# Wat garandeert de browser?

## Ondersteuning volgens compatibiliteitsdata

Bron is [MDN Browser Compat Data 8.1.14](https://www.npmjs.com/package/@mdn/browser-compat-data/v/8.1.14), gegevens van 17 december 2026. De tabel toont de eerste gemelde versie voor de genoemde ingang. Een streep betekent geen ondersteuning in deze dataset. Versies gelden **niet** als geteste minimumversies. In het bijzonder kan een oudere implementatie van een sync-handle voor sommige methoden nog een Promise geven. Test werkelijk openen, schrijven, sluiten en teruglezen in de bedoelde context.

| Ingang | Chrome desktop | Firefox desktop | Safari macOS | Chrome Android | Safari iOS |
| --- | ---: | ---: | ---: | ---: | ---: |
| `StorageManager.getDirectory` | 86 | 111 | 15.2 | 109 | 15.2 |
| `FileSystemFileHandle.createWritable` | 86 | 111 | 26 | 109 | 26 |
| `FileSystemFileHandle.createSyncAccessHandle` | 102 | 111 | 15.2 | 109 | 15.2 |
| `Window.showSaveFilePicker` | 86 | – | – | 132 | – |
| `Blob.stream` | 76 | 69 | 14.1 | 76 | 14.5 |
| `ReadableStreamBYOBReader` | 89 | 102 | 26.4 | 89 | 26.4 |
| `Cache` | 40 | 41 | 11.1 | 40 | 11.3 |
| `IDBTransaction.durability` | 83 | 126 | 15 | 83 | 15 |
| `StorageManager.estimate` | 61 | 57 | 17 | 61 | 17 |
| `StorageManager.persist` | 55 | 57 | 15.2 | 55 | 15.2 |
| `LockManager` | 69 | 96 | 15.4 | 69 | 15.4 |
| `StorageBucketManager` | 122 | – | – | 122 | – |

Zoek in `data.api` op de rijnaam, daarna op `__compat.support[browser]`. Neem bij reeksen de ongeprefixte variant en controleer notes en partial_implementation. Voorbeeld met Node na installatie van de genoemde versie in een lege map.

```js
const {api} = require('@mdn/browser-compat-data')
for (const name of ['createWritable', 'createSyncAccessHandle']) {
  const operation = api.FileSystemFileHandle[name]
  console.table(operation.__compat.support)
  console.table(operation.mode.__compat.support)
}
```

**Chrome 121** voegt opties voor de lockmodus toe aan beide openfuncties. Firefox en Safari staan voor deze opties op afwezig. Een browser kan onbekende woordenboekvelden negeren. Een geslaagde openpoging met `mode: 'read-only'` bewijst dus geen gedeelde toegang. Probeer op een wegwerpkopie een tweede handle en controleer tevens het schrijfverbod. Vermijd `readwrite-unsafe` voor gebruikersdata. De eerste gemelde versie voor `move` in Chromium omvat volgens MDN alleen bestanden ([issue 40198034](https://crbug.com/40198034)). Een gewone kopie naar een nieuwe sleutel gevolgd door verwijderen is kwetsbaar bij onderbreking.

## Opslag en toegang

| Pad | Geschikt voor | Prijs en foutgedrag |
| --- | --- | --- |
| [OPFS](https://fs.spec.whatwg.org/) via directory → file handle → `getFile()` | Een privémappenstructuur per opslagcontext. `File` past direct in bestaande consumers. `slice(start,end)` geeft een bereikbaar interval, einde exclusief. | HTTPS of loopback. Een bestaande File kan onleesbaar worden als de inhoud wijzigt of verdwijnt. Houd de generatie vast zolang een lezer leeft. Vraag voor een nieuwe versie opnieuw een File. |
| [WritableFileStream](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createWritable) | Opeenvolgende writes, seek, truncate, pipeTo en complete vervanging. Het resultaat wordt bij succesvol sluiten zichtbaar in de entry. | Een nieuwe lege entry kan al eerder bestaan. De browser kan een tijdelijk bestand gebruiken. Bij `keepExistingData` kan een kleine wijziging kopie van het oude bestand kosten. Budgetteer de tussenversie. Abort is geen rollback na close. |
| [SyncAccessHandle](https://web.dev/articles/origin-private-file-system) | Dedicated worker, OPFS, herbruikbare bestemming, korte reads en in-place writes. Lees met expliciete bytepositie en verwerk korte resultaten in een lus. | Standaard exclusief. Wijzigingen kunnen vóór flush zichtbaar zijn. Flush en daarna close in finally. Geen bestandsbrede transactie. Een writer op de actieve generatie kan een beschadigde versie achterlaten. |
| [File System Access](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access) | Door gebruiker gekozen bron of exportmap, veelal Chromium. Vraag de picker vanuit een klik. Voor import kan een gewoon file-input volstaan. | Toestemming voor externe bestanden kan vervallen. Een in IndexedDB bewaarde handle geeft geen blijvend leesrecht. Behandel annulering, hernoemen buiten de app en ingetrokken rechten apart. OPFS heeft geen dialoog voor een externe map. |
| [IndexedDB 3](https://www.w3.org/TR/IndexedDB-3/) | Sleutels, indexen, manifesten en veel kleine records. Eenvoudige variant met Blob per bestand, of blokken onder [generatie, nummer]. Dedicated worker en venster. | Structured clone per waarde. Bij een grote typed array kan een klein bereik duur zijn. Blob kan na ophalen gesliced worden. Blokken beperken de waardeomvang en verhogen transactiekosten. Eén transactie beschermt alleen haar eigen stores in één database. |
| [Cache Storage](https://w3c.github.io/ServiceWorker/#cache-put) | Request → Response. Geschikt voor onveranderlijke HTTP-assets en bestaande runtimes. Ook beschikbaar zonder eigen service worker. Response.body kan door een streamconsumer gelezen worden. | Gebruik GET-sleutels op HTTP(S), revisie en variant. Geen interne range-index, append of TTL-handhaving voor de app. `put` weigert 206 en `Vary: *`. Een body is eenmalig. `clone()` kan bij een trage tak veel bufferen. `match` geeft een nieuwe Response. |
| RAM | Tijdelijk venster, samengesteld uit vaste blokken of een file-referentie. | Verlies bij processtop. In een Map blijft een kleine subarray de hele backing store vasthouden. Tel uniek vastgehouden buffers. |

**Transacties.** Zet alle IDB-bewerkingen klaar terwijl de transactie actief is. Wacht niet tussendoor op een file, timer of netwerkantwoord. Een verzoek kan slagen vóór een latere abort. Wacht op `complete` of `tx.done` en vang ook de fouten van de individuele verzoeken af. Gebruik waar nodig `durability: 'strict'` als hint voor de publicatiestap. De browser en het besturingssysteem bepalen de fysieke schrijfgang. Een open oude tab moet bij `versionchange` sluiten en de nieuwe tab moet `blocked` kunnen tonen. Migreer omvangrijke inhoud na de korte schemawijziging met hervatbare generaties.

**Welke variant meten we?** [blocks.ts](../src/core/blocks.ts) vergelijkt blokken plus lengte met dezelfde indeling voor twee IDB-paden. De zichtbare lengte kan tussen de blokken veranderen. [store.ts](../src/core/store.ts) bouwt voor de Cache API een volledige Blob op en vraagt een Blob terug bij openen. Dat meet die conversies mee. Een applicatie die een reeds beschikbare Response rechtstreeks doorgeeft, kan andere kosten hebben. [opfs.ts](../src/core/opfs.ts) scheidt de bestandsreferentie van de exclusieve handle. [Herstel](../src/recovery/experiment.ts) onderzoekt de extra publicatiestap.

## Geheugen en werkverdeling

- **Referentie, view en kopie.** Volgens de [File API](https://w3c.github.io/FileAPI/) bevat een Blob die uit veranderlijke BufferSource-data wordt samengesteld een momentopname. Een Blob-slice kan gedeelde opslag gebruiken. `arrayBuffer()` levert een nieuw logisch bufferobject met de gevraagde data. `new Uint8Array(buffer, offset, length)` en `subarray` delen opslag. `new Uint8Array(otherTypedArray)`, `slice` op een typed array en `destination.set(source)` kopiëren waarden. Een engine mag de fysieke uitvoering optimaliseren.
- **Transport.** [Structured clone en transfer](https://html.spec.whatwg.org/multipage/structured-data.html) onderscheiden kopiëren van eigendomsoverdracht. Bij een transfer verliest de afzender alle views van de overgedragen ArrayBuffer. Stuur geen kleine view van een pool met andere data mee. Laat de worker lokaal verwerken of wissel twee eigen buffers terug. SharedArrayBuffer vraagt in de praktijk [cross-origin isolation](https://web.dev/articles/coop-coep), gedeeld eigendom en expliciete synchronisatie met Atomics. Een Worker alleen vereist deze headers niet. Test `crossOriginIsolated` en de werkelijke allocatie. Geen blokkerende Atomics.wait op de hoofddraad.
- **Streams.** [WHATWG Streams](https://streams.spec.whatwg.org/) bepaalt backpressure via wachtrijen. Wacht op write of gebruik pipeTo met AbortSignal. Een TransformStream kan bijvoorbeeld de lengte bewaken. Stel bytegrenzen in en begrens ook het grootste losse blok en de producent. `highWaterMark` regelt vraag en is geen harde RAM-limiet. Een BYOB-reader werkt alleen op een byte stream. Een gewone TransformStream kan die eigenschap verliezen. Gebruik na read de geretourneerde view, de oorspronkelijke buffer kan detached zijn. Annuleer de reader bij vroeg afbreken en geef de lock vrij.
- **WASM.** Bij een compatibele heap kan een sync-handle in een verse Uint8Array-view op `memory.buffer` lezen. Beperk offset en lengte tot een door de runtime gereserveerd gebied en maak de view opnieuw na groei. Dit kan een JS-tussenbuffer uitsparen. Geen van deze API’s biedt rechtstreeks een geheugenmapping van een OPFS-bestand op de WASM-heap. Bestandsoffset, lengte van een JS-buffer en adresruimte van wasm32 zijn verschillende grenzen. Gebruik veilige integers, geen bitbewerkingen op bestandsoffsets. Controleer 64-bit velden uit een formaat als BigInt vóór omzetting.
- **Observatie.** [measureUserAgentSpecificMemory](https://web.dev/articles/monitor-total-page-memory-usage) is beperkt beschikbaar, vereist isolatie en meet op momenten die mede van GC afhangen. JS-heap, proces-RSS, externe buffers, GPU en bestandscache overlappen of ontbreken. Geen van deze cijfers telt fysieke kopieën. Tel afzonderlijk gelezen payload, expliciete kopieerbewerkingen, live buffers en samples van procesgeheugen.
- **Coördinatie.** Gebruik [Web Locks](https://w3c.github.io/web-locks/) voor samenwerkende tabs en workers, met een naam per database of logisch bestand en een vaste volgorde voor meerdere locks. Houd de Promise van de callback open tot de kritieke sectie klaar is. Gebruik AbortSignal om wachtenden te annuleren. Een bevroren tab is geen beëindigde tab. Bied bij bezet een afbreekbare wachtrij of `ifAvailable` en controleer de generatie opnieuw. Een BroadcastChannel kan invalidatie melden, maar berichten kunnen gemist worden.

## Ruimte, toestemming en verwijdering

[Storage Standard](https://storage.spec.whatwg.org/), [WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/) en [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) beschrijven bovengrenzen. Voorbeeld voor Firefox in best-effortmodus is het minimum van 10% van de schijf en de gedeelde sitegrens van 10 GiB. Een bestand van 16 GiB past daarin al op papier niet. Chromium hanteert doorgaans maximaal circa 60% van de totale schijf per origin. WebKit noemt vanaf Safari 17 tot 60% voor browsers en 15% voor andere apps. Partities, totale druk en inbedding kunnen dit verder verlagen. Dit zijn geen vrije bytes.

1. Vraag direct vóór een grote taak `estimate()` op. Houd rekening met afronding, metadata, tijdelijke vervanging en andere tabs. Gebruik de kleinste van de expliciete limiet en een conservatief deel van de geschatte ruimte. Geen grote proef als de schatting ontbreekt. Stop bij QuotaExceededError, breek tijdelijke schrijvers af en hercontroleer. Een tweede backend op dezelfde origin vergroot het quotum doorgaans niet.
2. Laat de app indien passend vanuit een venster `persisted()` controleren en `persist()` verzoeken. De browser beslist. De benchmark hoeft geen permanente status te vragen. Private vensters kunnen minder ruimte krijgen, opslag weigeren of alles bij afsluiten wissen. Gebruikers kunnen altijd sitegegevens verwijderen. Behandel herstart met een lege of inconsistente index als een normale toestand.
3. [Storage Buckets](https://developer.chrome.com/docs/web-platform/storage-buckets) kunnen waar beschikbaar herdownloadbare en belangrijke data scheiden, met een eigen termijn en opslagbeleid. Blijf een draagbaar pad met eigen naamruimte ondersteunen. Noch een bucket noch een pad op GitHub Pages vormt een beveiligingsgrens tussen scripts op dezelfde origin. Gebruik uitsluitend bekende namen voor de proef en scan of wis nooit willekeurige zustertoepassingen.
4. Informeer de aanroeper over geschatte ruimte, behoefte inclusief tijdelijke opslag, releasable bytes, tekort en oorzaak. Onderscheid geheugenbuffers vrijgeven van persistent verwijderen. [Het retentiemodel](../src/recovery/pressure.ts) groepeert logische verwijzingen per inhoud en weigert ruiming bij actieve lezers, pins, eigendom, bescherming of ontbrekende vrijgave. Verifieer in productie nogmaals onder het publicatieslot, tel gedeelde inhoud eenmaal en markeer een ontbrekend beschermd bestand als verlies. Voor onvervangbare bestanden blijft een afzonderlijke export of reservekopie nodig.
