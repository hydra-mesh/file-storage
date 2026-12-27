> Historical research in Dutch. See the [current guide](../README.md).

# Bestaande bouwstenen

**Shortlist.** Vergelijk voor dezelfde blokken en transacties `idb` met de oorspronkelijke API. Houd OPFS direct toegankelijk, zodat dezelfde worker de handle, de invoerbuffer en het moment van publiceren beheerst. Gebruik Cache Storage rechtstreeks als controle voor bestaande runtimecaches. Laat een complete database, virtueel bestandssysteem of contentnetwerk pas meedoen als de app zijn specifieke semantiek nodig heeft.

## Gemeten codeomvang en herkomst

De links wijzen naar de onderzochte npm-uitgaven. Inzage in de gepubliceerde bron of distributie én het meegeleverde licentiebestand voorkomt verschillen met een bewegende hoofdbranch. De datum is die van de onderzochte npm-versie, op 26 december 2026 via `dist-tags.latest` gevonden. Dat is een indicatie van releaseactiviteit, geen garantie over onderhoud. Een oude npm-publicatie kan een actieve bronrepository hebben.

| Pakket | Versie | Publicatie | Licentie | Directe deps | JS bytes min / gzip |
| --- | --- | --- | --- | ---: | ---: |
| [idb](https://www.npmjs.com/package/idb/v/8.0.4) | 8.0.4 | 2026-10-06 | ISC | 0 | 3 480 / 1 413 |
| [idb-keyval](https://www.npmjs.com/package/idb-keyval/v/6.3.0) | 6.3.0 | 2026-07-08 | Apache-2.0 | 0 | 1 957 / 741 |
| [Dexie](https://www.npmjs.com/package/dexie/v/4.4.7) | 4.4.7 | 2026-10-19 | Apache-2.0 | 0 | 99 005 / 32 240 |
| [localForage](https://www.npmjs.com/package/localforage/v/1.10.0) | 1.10.0 | 2021-08-18 | Apache-2.0 | 1 | 29 987 / 9 678 |
| [browser-fs-access](https://www.npmjs.com/package/browser-fs-access/v/0.40.0) | 0.40.0 | 2026-12-21 | Apache-2.0 | 0 | 6 118 / 2 351 |
| [opfs-tools](https://www.npmjs.com/package/opfs-tools/v/0.8.1) | 0.8.1 | 2026-10-20 | MIT | 0 | 14 010 / 5 823 |
| [blockstore-idb](https://www.npmjs.com/package/blockstore-idb/v/4.0.1) | 4.0.1 | 2026-05-11 | Apache-2.0 of MIT | 9 | 27 636 / 9 650 |
| [@zenfs/dom](https://www.npmjs.com/package/@zenfs/dom/v/1.4.0) | 1.4.0 | 2026-12-10 | LGPL-3.0-or-later | 0 + 3 peers | 332 194 / 96 081 |
| [@zenfs/core](https://www.npmjs.com/package/@zenfs/core/v/3.0.1) | 3.0.1 | 2026-12-26 | LGPL-3.0-or-later | 7 | 378 789 / 108 077 |
| [wa-sqlite](https://www.npmjs.com/package/wa-sqlite/v/1.0.0) | 1.0.0 | 2024-01-05 | MIT | 0 | 19 539 / 5 902 |
| [@journeyapps/wa-sqlite](https://www.npmjs.com/package/@journeyapps/wa-sqlite/v/2.0.11) | 2.0.11 | 2026-12-08 | MIT | 0 | 19 727 / 6 072 |
| [@sqlite.org/sqlite-wasm](https://www.npmjs.com/package/@sqlite.org/sqlite-wasm/v/3.55.0-build1) | 3.55.0-build1 | 2026-12-09 | Apache-2.0 wrapper, SQLite publiek domein | 0 | 222 279 / 68 896 |
| [@zip.js/zip.js](https://www.npmjs.com/package/@zip.js/zip.js/v/2.29.0) | 2.29.0 | 2026-12-25 | BSD-3-Clause | 0 | 226 697 / 96 403 |
| [StreamSaver](https://www.npmjs.com/package/streamsaver/v/2.0.6) | 2.0.6 | 2022-02-12 | MIT | 0 | 4 244 / 1 888 |

**Meetrecept.** Download in een lege map met `npm pack --ignore-scripts pakket@versie`, pak elk archief uit onder een eigen map en installeer benodigde afhankelijkheden in de bovenliggende map. Gebruikte versies omvatten esbuild 0.28.2, Node 24.22.3, lie 3.1.1, kerium 1.5.0, utilium 3.16.0, multiformats 14.0.8, blockstore-core 7.0.1, idb 8.0.4. Bundel per pakket de module-ingang of anders main met alle exports. Neem voor idb-keyval `dist/index.js` en voor blockstore-idb `dist/src/index.js`. De volgende JS verwacht de ingang als eerste argument.

```js
import {build} from 'esbuild'
import {gzipSync} from 'node:zlib'
const {outputFiles} = await build({
  entryPoints: [process.argv[2]], bundle: true, minify: true,
  write: false, platform: 'browser', format: 'esm', target: 'es2022'
})
const js = outputFiles[0].contents
console.log(js.length, gzipSync(js, {level: 9}).length)
```

Dit zijn losse instappunten. Afhankelijke modules kunnen al in een rij zitten. Tel bijvoorbeeld de ZenFS-rijen niet op. Een consumer die één functie gebruikt kan kleiner uitvallen. Losse assets, workers en WASM buiten de JS-ingang ontbreken. Transitieve versies zijn geen onderdeel van de lablockfile en kunnen het resultaat bij herhaling wijzigen.

**Aanvullende binaire kosten.** Bij wa-sqlite staat naast de API-module nog `dist/wa-sqlite.mjs` plus `dist/wa-sqlite.wasm` van respectievelijk 42 355 en 558 343 ruwe bytes bij 1.0.0, 105 139 en 1 122 069 bij JourneyApps. Daar komt de gekozen VFS bij. De officiële SQLite-versie levert `sqlite3.wasm` van 909 466 bytes en `sqlite3-opfs-async-proxy.js` van 32 436 bytes voor het pad met proxy. Grootte op schijf verklaart geen RAM-piek of doorvoer.

## Vergelijking per taak

In de kolom over RAM staat welke data de API in één keer kan vasthouden. Browsercompatibiliteit volgt de [onderliggende functies](browser.md). Worker betekent een dedicated worker waar de genoemde backend bruikbaar is. De beoordelingen van integratiekosten zijn technische inschattingen. Alleen de gekozen adapters staan in de eigen prestatietests.

| Bronpad in uitgave | Werking, browser en worker | Grote bestanden, ranges, stream en RAM | Betrouwbaarheid en onderhoud voor Hydra |
| --- | --- | --- | --- |
| idb · `build/index.js` | Proxy rond IDBRequest, cursor en transactie. Venster en worker met IndexedDB. | Een waarde per verzoek. Zelf bestand in blokken splitsen en een stroom of range samenstellen. Promise en Proxy per stap. | **Laag.** Behoudt transacties, upgrade- en sluitcallbacks. Wacht op verzoek én tx.done. Geen extra opslagformaat. Vergelijk met de native adapter. |
| idb-keyval · `dist/index.js` | Eén store, update en setMany via transacties. Zelfde contexten als IDB. | Hele waarde, geen ingebouwde seek of stream. Opsplitsen kan zelf. | **Laag** voor één instelling. Bij meerdere stores voor versies, verwijzingen en data vervalt het voordeel. |
| Dexie · `dist/dexie.mjs`, DBCore | Tabellen, schema’s, migraties, indexqueries en observerpatronen boven IDB in venster of worker. | Blob of blok per record. Range over sleutels verschilt van een bytebereik. Een query die alle blokken materialiseert kan bestandsgroot RAM kosten. | **Middel.** Waardevol bij complexe relationele metadata. Blijft afhankelijk van de levensduur van IDB-transacties. Extra schemacontract en grotere update-oppervlakte. |
| localForage · `src/drivers/indexeddb.js`, `src/utils/serializer.js` | Een sleutel en waarde. Kan andere drivers kiezen, waaronder localStorage. Alleen IDB is hier zinvol in een worker. | Volledige waarde. Legacy code kan een Blob coderen. Geen echte seek of stream. | **Middel.** Geen publiek transactiemodel over de beoogde stores. Forceer de driver als de garanties ervan nodig zijn. Oudere distributie en extra fallbacktesten. |
| browser-fs-access · [file-save.mjs](https://github.com/GoogleChromeLabs/browser-fs-access/blob/main/src/fs-access/file-save.mjs) | Picker, invoerelement of download in de UI. Native pad kan naar writable schrijven. | File ondersteunt slice. Een downloadfallback kan eerst een Blob vereisen. Geen duurzame private blokstore. | **Laag** voor import/export. Toestemming, annulering en platformafhankelijk opslaan blijven bij de app. |
| opfs-tools · `dist/file.d.ts`, `dist/opfs-tools.js` | Paden, mappen, eigen worker met OPFS-handle. Vereist werkende worker en passende CSP. | Reader met positie levert ArrayBuffer per read, writer accepteert at, flush en truncate. Stream mogelijk. Bij overdracht van een view gaat zijn volledige buffer mee. | **Middel.** Sterk voor bestandsbeheer. Past minder bij lezen in geleend WASM-geheugen en hergebruik van dezelfde inputbuffer. moveTo kopieert en verwijdert. Sluit handles expliciet. |
| blockstore-idb · `src/index.ts` | Sleutel uit CID-multihash, idb en multiformats. IDB-contexten. | Slaat één blok op. put maakt van een iterable eerst één buffer. Een interval vereist een extern manifest met blokoffsets. | **Hoog** voor alleen lokale bestanden. Levert een sleutelconventie, geen automatisch gecontroleerde inhoud, versiepublicatie of referentietelling. Relevant bij een bestaand CID-netwerk. |
| ZenFS DOM · `dist/access.js`, `IndexedDB.js` | Node-achtige VFS op o.a. File System Access of IDB. Workers afhankelijk van backend. | Access leest via slice en kopieert naar caller. Schrijven met keepExistingData kan veel extra I/O geven. Node-streamlaag boven bestandsoperaties. | **Hoog.** Zinvol voor bestaande Node-code met paden en mounts. Onderhoud van POSIX-verschillen, peers en LGPL-verplichtingen. |
| wa-sqlite · `src/examples` | Zelf gekozen SQLite-VFS op geheugen, IDB of OPFS. Afhankelijk van VFS en build worker, JSPI of Asyncify. | Paginatoegang tot database en eigen bloktabel mogelijk. SQL-BLOB is geen File. WASM-geheugen, paginacache en journaal. | **Hoog.** Keuze van VFS bepaalt lockprotocol en herstel. Controleer onderscheid tussen de oorspronkelijke uitgave en forks. |
| SQLite WASM · `dist/index.mjs` en [VFS-documentatie](https://sqlite.org/wasm/doc/trunk/persistence.md) | SQL in worker, OPFS via proxy, Web Locks-variant of handlepool. | Transacties en queries, geen rechtstreekse Blob.stream over een gewoon bestand. Chunking nodig voor zeer grote objecten. | **Hoog.** Waardevol bij SQL-vereisten. Workerprotocollen, binaire update, reserves voor log en export, extra browsergrenzen. |
| zip.js · `index.js`, `lib/core` | Archieflezer en -schrijver met streams, ZIP64 en optionele workers. | Per entry lezen en sequentieel verwerken. Een bereik in een gecomprimeerde entry kan decompressie vanaf het begin vereisen. Begrens uitgepakte bytes en gelijktijdigheid. | **Middel** als exportadapter. Geen transacties voor losse actieve bestanden. Controleer centrale index en bestandspaden voor import. |
| StreamSaver · `StreamSaver.js` | Pagina en service-workerbrug voor een browserdownload. | Schrijfstroom, soms Blob-fallback. Geen heropenen of willekeurige toegang. | **Ongeschikt** voor de proef. Standaard verwijst de brug naar een externe pagina. Geen externe route voor lokale testdata toestaan. |

### Waarom SQL nu buiten de shortlist blijft

Volgens de [SQLite-limieten](https://www.sqlite.org/limits.html) is SQLITE_MAX_LENGTH standaard **1 000 000 000 bytes**, ook relevant voor de gecodeerde rij. Een enkel veld van 1 GiB past daar al niet in. Een afwijkende build kan andere limieten hebben. Een databasetabel met kleinere blokken kan wel, maar dan beheert de app opnieuw offsets, ranges en de omzetting naar een File voor consumers.

De officiële `opfs`-VFS gebruikt een proxy en SharedArrayBuffer, met isolatieheaders. `opfs-wl` gebruikt Web Locks en vereist ook ondersteuning voor Atomics.waitAsync. `opfs-sahpool` vermijdt de proxy door handles vooraf te openen, met beperkingen bij meerdere gelijktijdige gebruikers. Bij JourneyApps beschrijft `src/examples/README.md` onder meer IDBBatchAtomicVFS, OPFSAnyContextVFS, OPFSAdaptiveVFS, OPFSCoopSyncVFS en OPFSWriteAheadVFS. De laatste vereist een onveilige gedeelde schrijfmodus en verzorgt zelf het logprotocol. Een gunstige SQL-transactieproef met één VFS bewijst niets voor de andere.

Een SQLite-commit kan geen extern OPFS-bestand atomair mee publiceren. Voor alleen een catalogus volstaat eerst een korte IDB-transactie. **Heroverweeg SQL** bij complexe vragen over veel records of als een volledige, exporteerbare SQL-database zelf het gewenste product is. Test dan dezelfde foutreeks in de gekozen VFS voordat de transactiewinst meetelt.

## Rechten bij verspreiding

Bewaar bij de gebouwde app de copyright- en toestemmingsteksten voor idb (ISC), Lucide (ISC, met Feather-delen onder MIT) en de meegeleverde OFL 1.1-teksten bij lokale fonts. De Hydra-huisstijl hoort bij deze Hydra-site. Het pakket geeft daarmee geen algemene rechten op het merk aan andere gebruikers van een toekomstige opslaglibrary. Houd de UI los van elke herbruikbare kern.

Controleer bij hergebruik van Apache-2.0-code ook wijzigingsmarkeringen en beschikbare NOTICE-bestanden. Controleer bij LGPL de mogelijkheid tot vervangen en opnieuw koppelen en de vereiste bron- en licentielevering. De MIT-vermeldingen van de twee wa-sqlite-pakketten en opfs-tools komen uit de losse LICENSE-bestanden. Voor SQLite gelden daarnaast de notices in de gegenereerde bindingen. Alleen lezen van een bron geeft geen reden om die bron of de meegeleverde modelgewichten te bundelen.
