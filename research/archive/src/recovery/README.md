> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../../README.md).

# Herstel en bewaarbeleid

**Besluit voor fase 1.** Geef pas een bestandsversie vrij na controle van de inhoud. Gebruik per logische sleutel één schrijver. Een IDB-transactie kan een verwijzing publiceren, maar omvat geen OPFS-bestand. De proef combineert die twee opslaglagen om te laten zien waar de extra herstelplicht ontstaat.

## Herhalen

Voer uit vanaf de projectroot na `npm ci`. Het tweede commando installeert op Linux ook systeembibliotheken en kan beheerdersrechten vragen.

```sh
npx vitest run src/recovery
npx playwright install --with-deps chromium firefox webkit
RECOVERY_OUTPUT=recovery.local node src/recovery/lifecycle.mjs
```

Stel eventueel `ENGINE=webkit`, `ENGINE=chromium` of `ENGINE=firefox` in. De runner bouwt [lab.ts](../../../../src/recovery/lab.ts) als afzonderlijke browsermodule, serveert die op een willekeurige lokale poort en verwijdert zijn tijdelijke profielen. Hij sluit alleen zijn eigen processen. De Linux-proef met een harde processtop start headless Chromium zonder sandbox in een wegwerpprofiel voor uitsluitend deze lokale code. Voer die proef uit op een geïsoleerde testmachine. De controles gebruiken een time-out van 35 s per scenario en 6 s voor overname van de lock. Een mislukking geeft een niet-nul exitcode.

De webpagina draait alleen de 28 gecontroleerde proeven van [runRecovery](../../../../src/recovery/index.ts). De tijdelijke OPFS-map, database en Web Lock heten alle drie `hydra-mesh-file-storage-recovery-v1`. Alleen deze map en database worden gewist. Een tweede tab krijgt bij een actieve proef BLOCKED. Stoppen gebeurt tussen twee proeven, na opruimen. Na een gesloten tab ruimt een volgende start de restanten op. Deze proef vraagt geen permanente opslag aan.

## Een regressie met gedeeltelijke buffers

Een eerste proef op WebKit miste een afgekapt bestand. Bij acht publicatieproeven waren ook de gecontroleerde bytes onjuist. [Ruwe resultaten voor de correctie](../../../../src/recovery/first-full.json) op revisie `4d29de6`. Met vier bytes is de oorzaak zichtbaar.

```js
const bytes = Uint8Array.of(1, 2, 3, 4)
await writer.write(bytes.subarray(1, 3))
await writer.close()
```

De gemeten Playwright WebKit schrijft alle vier bytes. Chromium en Firefox schrijven 2 en 3. De [WebKit-bron](https://github.com/WebKit/WebKit/blob/0708b3d05eef15f7b585cfea5c54da73f1e44a60/Source/WebCore/Modules/filesystem/FileSystemWritableFileStreamSink.cpp#L86-L95) geeft aan deze kant van de stream de span van de achterliggende buffer door. Dat past bij het experiment. De exacte gebouwde WebKit-revisie van de testbrowser kan afwijken.

**Gevolg.** Een gedeeltelijk gebruikte poolbuffer kan gegevens buiten het bedoelde bereik opslaan. Geef voor asynchrone writes een exclusieve buffer van de juiste lengte door. Kopieer een deelbereik expliciet met `bytes.slice(1, 3)`. Controleer offsets én lengte. Een extra kopie van het deelbereik kost hier twee bytes. De proef `compact view` controleert de oplossing en bewaart de uitkomst van het oorspronkelijke pad afzonderlijk als `rawStatus`. Test echte Safari apart. De bevinding betreft specifiek de asynchrone writer.

## Publiceren en herstellen

[SQLite's I/O-tests](https://www.sqlite.org/testing.html#i_o_error_testing) leverden de methode. [experiment.ts](../../../../src/recovery/experiment.ts) onderbreekt op de grens van elk van elf stappen, met eerst een losse en daarna een aanhoudende fout. Per stap begint een verse proef met 8.192 bytes van de oude versie. De vervanging bevat twee blokken van 4.096 bytes met een andere vaste waarde.

1. Open de index en de map. Maak een afzonderlijke versie aan en open de writer.
2. Schrijf beide blokken. Na een mislukking wordt de writer zo mogelijk afgebroken. Na `close()` volgen `getFile()` en verificatie van lengte en alle bytes.
3. Publiceer pas daarna de nieuwe versie met `db.put`. Deze helper van idb wacht op het afronden van de transactie. Verwijder vervolgens de oude versie onder exclusieve lock.
4. Een eenmalige storing laat onmiddellijke reconstructie toe. Bij aanhoudende uitval faalt ook de eerste herstelpoging vóór de eerste opslagactie. Na beëindiging van de storing opent de proef twee keer opnieuw en controleert beide keren de hele actieve versie vóór verwijdering van de andere. Bij een verloren bevestiging ná publicatie moet de nieuwe versie blijven staan.

De controles omvatten 22 onderbrekingen, twee volledige uitvoeringen en vier vormen van schade. De vier gevallen zijn truncatie, gewijzigde bytes, ontbrekende inhoud en een ongeldige verwijzing naar een ontbrekende generatie. Alleen voor deze reproduceerbare testdata mag de proef de inhoud opnieuw genereren. Herstel van een beschadigd origineel vereist een reservekopie. Deze instrumentatie simuleert grensfouten in de adapter. Een browser of fysieke schijf kan ook midden in een interne bewerking falen.

**Productievoorstel.** Gebruik unieke generaties in plaats van de twee vaste testnamen. Controleer verwachte lengte en een vertrouwde inhoudsdigest. Gebruik als minimale journal de actieve en vorige bevestigde generatie met bewerkings-ID en status. Leg publicatie, referenties en eventuele op te ruimen generaties samen vast in één indextransactie. Begin die pas na de OPFS-bewerkingen. Controleer bij herstart de aangewezen inhoud, houd bij twijfel beide versies vast en meld schade. Herhaal nooit blind een append na een verloren bevestiging. Verwijder restanten pas na controle van de volledige index en alle actieve lezers. Bij verlies van de hele index kan automatisch wissen beschermde inhoud vernietigen. Bied dan herstel of handmatige inspectie aan.

| Signaal | Bewijs | Open risico |
| --- | --- | --- |
| `write()` voltooid | Schrijfactie geaccepteerd | Writer kan nog afbreken |
| `close()` en opnieuw lezen | Gecontroleerde inhoud zichtbaar | Publicatie in IDB ontbreekt mogelijk |
| IDB-transactie voltooid | Verwijzing gecommit volgens IDB | Standaardduurzaamheid kan uitgestelde fysieke opslag toelaten |
| Heropening in ander tabblad | Andere lezer ziet die generatie | OS-cache blijft warm |
| Herstart of harde processtop | Deze concrete proef overleefde de onderbreking indien PASS | Stroomuitval, apparaatdefect en browserverwijdering blijven mogelijk |

Zie [IDB-duurzaamheid](https://w3c.github.io/IndexedDB/#transaction-durability), [OPFS-writers](https://fs.spec.whatwg.org/#api-filesystemfilehandle-createwritable) en [Web Locks](https://w3c.github.io/web-locks/). Vraag zo nodig strikte duurzaamheid aan voor IDB en meet de kosten. Dat geeft geen gezamenlijke opslaggarantie met OPFS. Gebruik voor langdurige downloads een eigen tijdelijke generatie, korte indextransacties en begrensde wachttijd. Gebruik bij gelijktijdige lezers gedeelde locks of versiegebonden leases. Uitstel bij een bevroren houder is veiliger dan zijn lock overnemen. Laat een volgende schrijver een versienummer controleren voordat hij publiceert. Zonder Web Locks is een coördinator of beperking tot één schrijver nodig.

## Bewaarbeleid en druk

[pressure.ts](../../../../src/recovery/pressure.ts) geeft een **advies in bytes**. De aanroeper bepaalt de vereiste vrije ruimte en markeert elke logische verwijzing als vrijgegeven. Alleen tijdelijke en opnieuw verkrijgbare exemplaren komen in aanmerking. Eén pin, actieve lezer, beschermde versie, gebruikersbestand of niet-vrijgegeven verwijzing blokkeert de hele fysieke groep. De planner telt gedeelde inhoud één keer, stopt zodra het doel haalbaar is en meldt een tekort. Hij verwijdert zelf niets.

Voor productie moet de applicatie de keuze expliciet toestaan. Houd verwijzingen en mutaties bij in één transactie per inhouds-ID. Een nieuwe verwijzing of lezer kan het advies onmiddellijk ongeldig maken. Neem de exclusieve lock, controleer opnieuw onder die lock en markeer de inhoud als te verwijderen vóór fysieke verwijdering. Voltooi of herstel die markering na een crash. Gebruik nooit alleen bestandsnaam of grootte als bewijs van gelijke inhoud. Verifieer die inhoud en neem eigenaarschap en toegangsgrenzen mee. Maak onderscheid tussen een applicatie die een eigen origineel verwijdert en automatisch opruimen van afgeleiden.

- Vraag `navigator.storage.estimate()` opnieuw op vóór grote writes en na een fout. Het is een schatting voor de oorsprong, geen reservering. Alle projectpaden op dezelfde GitHub Pages-host delen die oorsprong.
- Houd vrije marge aan voor de vorige generatie, tijdelijke writes en de index. Pauzeer wanneer de marge ontbreekt. Geef de aanroeper gevraagde bytes, geschatte vrije ruimte, terugwinbare bytes, resttekort en reden. Stel bij onbekende quota een begrensde proef voor.
- Behandel `QuotaExceededError` en afgebroken schrijfacties beide als mogelijke opslagdruk. Verifieer na een fout de oude generatie. Laat een mislukte schrijfactie de actieve kopie nooit vervangen.
- Vraag op initiatief van de gebruiker in een window `navigator.storage.persist()` aan voor lokaal onvervangbare data en controleer `persisted()`. Het besluit ligt bij de browser. Persistente opslag beperkt automatische verwijdering maar beschermt niet tegen expliciet wissen, profielverlies of apparaatfalen. Bied export en herstel aan.
- Reken in privévensters op tijdelijke of geweigerde opslag. Controleer schrijfbaarheid daadwerkelijk en exposeer ontoegankelijke data als zodanig. Reconstrueer herdownloadbare delen pas met toestemming. Veronderstel bij een ontbrekende index nooit dat alles opnieuw kan worden gedownload.

Bronnen zijn de [Storage Standard](https://storage.spec.whatwg.org/), [MDN over quota](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) en [WebKit-opslagbeleid](https://webkit.org/blog/14403/updates-to-storage-policy/).

### Eigenschappen en mutatie

[pressure.test.ts](../../../../src/recovery/pressure.test.ts) controleert reeksen referentiewijzigingen tegen een onafhankelijk model van toegestane inhoud minus veto's, ook bij omgekeerde volgorde. Seed 42315, 300 reeksen, maximaal 80 updates per reeks. Inclusief ongeldige aantallen, dubbele ID's en afwijkende grootte. Drie tests PASS. De mutatieproef verwijderde in een afzonderlijke kopie de voorwaarde `&& ref.pinned === false`. Twee voorbeeldtests detecteerden de fout direct. De eigenschapstest meldde aanvankelijk ten onrechte succes doordat fast-check 5 een Promise retourneert. Na teruggave van die Promise detecteerden alle drie tests de mutatie. Het geminimaliseerde tegenvoorbeeld was één vastgezette en vrijgegeven tijdelijke verwijzing, nul lezers en 42 bytes. Bij hetzelfde seed was het pad `0:2:0:1:2:4:4:4`. De mutatie is niet meegeleverd.

## Gemeten uitkomsten

[results.json](../../../../src/recovery/results.json) bevat 47 geslaagde scenariocontroles van revisie `a2284ff`. De onderliggende browserafwijking bij gedeeltelijke writes staat expliciet als FAIL bij de ruwe controle. Testomgeving was een gedeelde Linux-VM met AMD EPYC 9V45, 5 zichtbare logische processors en 18.882.637.824 bytes zichtbaar hostgeheugen. Headless Playwright met persistente profielen, niet-geïsoleerde loopback-origin, geen netwerk tijdens de offlinecontrole. Elke verstoring is eenmaal uitgevoerd per geteste engine. De volgorde ligt vast voor reproduceerbaarheid. Deze functionele controles hebben geen warming-up of koude schijfcache en leveren geen betrouwbare ranglijst op.

| Risico en slaagcriterium | Chromium 161.0.8219.4 | Firefox 162.0.1 | WebKit 27.2 |
| --- | --- | --- | --- |
| Alle onderbrekingen, controles en schade correct afgehandeld | PASS 28/28 | PASS 28/28 | PASS 28/28 |
| Heropening en tweede controle, mediaan en bereik in ms | 4,45 (2,6–33,9) | 7,5 (5–20) | 5 (4–12) |
| Ruwe gedeeltelijke buffer bewaart uitsluitend bytes 2 en 3 | PASS | PASS | FAIL |
| Afzonderlijke buffer bewaart uitsluitend bytes 2 en 3 | PASS | PASS | PASS |
| Geannuleerde writer en afgebroken indextransactie laten oude versie intact | PASS | PASS | PASS |
| Geïnjecteerde weigering en ontbrekende API gevolgd door bruikbare opslag | PASS | PASS | PASS |
| Afgebroken schema-upgrade, opnieuw openen, upgraden en oudere client weigeren | PASS | PASS | PASS |
| Verwijdering wacht op lezer met gedeelde lock, offline lezen lukt | PASS | PASS | PASS |
| Tweede worker ziet oude generatie en kan geen exclusieve lock nemen, overname na beëindiging asynchrone of synchrone schrijver lukt | PASS | PASS | PASS |
| Tweede tab ziet oude versie en kan na sluiten of herladen van de schrijver overnemen | PASS | PASS | PASS |
| Schone browserherstart behoudt de bevestigde inhoud | PASS | PASS | PASS |
| 1 MiB quota via CDP weigert 8 MiB en behoudt originele versie | PASS | UNTESTED | UNTESTED |
| Bevriezen en hervatten via CDP, lock blijft behouden tot sluiten | PASS | UNTESTED | UNTESTED |
| Harde processtop tijdens schrijven, na sluiten en na publicatie | PASS oud/oud/nieuw | UNTESTED | UNTESTED |

De tijden in de tweede rij zijn de 24 waarden `recoveryMs` uit de twee reeksen van twaalf proeven, inclusief de controles. Ze omvatten twee heropeningen met bytecontrole en opruiming, nadat de foutinjectie is uitgezet. De vier schadeproeven meten ook detectie en reconstructie en zijn daarom apart gehouden. `ms` per foutgeval meet de hele proef inclusief opbouw en exclusief de laatste reset. De buitenste looptijd van ieder lifecycle-scenario omvat de aansturing vanuit Node, inclusief profielstart waar van toepassing.

### Afwijkingen en open vragen

- [Eerste meting](../../../../src/recovery/baseline.json) gebruikte een nog niet gecommitteerde testmodule boven op de vermelde startrevisie. De bundelhash staat in het bestand. WebKit miste eerst systeembibliotheken. De uiteindelijke run gebruikte lokaal uitgepakte GTK-, GLES- en bijbehorende bibliotheken. De twee abortproeven faalden eerst door een foutieve verwachting in de test. De [Streams-standaard](https://streams.spec.whatwg.org/#ws-abort) geeft de reden van afbreken door. Zonder expliciete reden kan een latere write verwerpen met `undefined`. De test controleert daarom de afwijzing én de oude inhoud.
- [Tussenmeting](../../../../src/recovery/quota-pipe.json) liet in Chromium bij één 8 MiB-write soms een `AbortError` met melding over een datakanaal zien. De eindproef controleert die uitvoering en eist bovendien een expliciete `QuotaExceededError` bij blokken van 32 KiB. Beide paden verifieerden de oude versie en kregen bij de laatste uitvoering `QuotaExceededError`.
- De tabproef is geïnspireerd op [Transformers.js #1544](https://github.com/huggingface/transformers.js/issues/1544). De oorspronkelijke melding betrof Node-processen. Hier lazen tabs een gedeeltelijk geschreven nieuwe generatie nooit als actief. De beoogde achtergrondtab meldde in alle headless runs `visible`. Automatische achtergrondbeperking blijft UNTESTED. Controleer op fysieke apparaten door tijdens een download naar een andere app te gaan en terug te keren. Verwacht na hervatting dezelfde geverifieerde versie of een expliciet herstelverzoek.
- Echte uitwerping door opslagdruk, ingetrokken toestemming voor een extern bestand, stroomverlies, Safari en mobiele apparaten zijn voor deze lifecycle-run BLOCKED door ontbrekende testhardware of browservergunningen. Test in een wegwerpprofiel de herstelpagina, wis alleen de testorigin en open opnieuw. Verwacht een lege namespace en een nieuwe geslaagde proef. Een extern bestand vereist daarnaast een aparte picker-proef met een wegwerpbestand. Trek toestemming in tussen twee reads en verwacht een machtigingsfout zonder verlies van eerder geverifieerde data. Echte stroomuitval vereist een apart wegwerpapparaat en een harness dat de herstartstatus vastlegt. De Linux-processtop schakelde het besturingssysteem en de schijfcache niet uit.
