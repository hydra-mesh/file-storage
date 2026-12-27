> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Stresstest van File Storage 0.2

**Belangrijkste bevinding** — In 0.1 kon een beschadigde verwijzing ervoor zorgen dat het verwijderen van A ook de inhoud van B verwijderde. Ook kon een foutieve herstelregel een geldig bestand opruimen. De nieuwe versie controleert eigendom en verwijzingen voordat ze opruimt. Bij twijfel moet ze de operatie weigeren en het andere bestand behouden.

De [Hydra-review](https://github.com/hydra-mesh/prompts/blob/d5e3438c6100887470a2d4c51dbc92859900eade/library-review/README.md) en de [eerste kwalificatie](library.md) vormen de basis. Elke runner gebruikt synthetische gegevens in een apart profiel. De metingen hieronder horen bij de genoemde bronrevisies. De plaatsingsgrens blijft 256 KiB inclusief voor kleine blobs.

## Wat fout ging en wat nu gebeurt

| Proef op Linux | Gecontroleerde uitkomst | Bewijs |
| --- | --- | --- |
| Dubbele verwijzingen, kapotte catalogus of herstelregels, gewiste of gewijzigde bytes | Per engine van 8/34 naar 34/34 conform de nieuwe criteria. 102 uitvoeringen, met gedeelde oorzaken. | [Voor](../../../results/corrupt-before.json) · [Na](../../../results/corrupt-library.json) · [Scenario's](../scripts/corrupt-library.md) |
| Ontbrekende of geweigerde browserfuncties, herhaalde versie-ID's, gewiste opslag en vastgelopen providers | 28/28 per engine. Een signaal kan een wachtende provider-read afbreken. Een vertraagd antwoord mag de inventaris niet terugzetten. | [84 uitvoeringen](../../../results/capabilities-library.json) |
| Reeks met seed 47291 in Chromium 161, Firefox 162 en WebKit 27.2 | Per engine dezelfde 5.000 acties, 103 openingen en 434.069.881 gecontroleerde bytes. Daarnaast 25.000 ongeldige aanroepen per engine met `INVALID`. | [Fuzzing](../../../results/chaos-library.json) |
| Lange sleutels en twee versies tegelijk | De eerste verkorting van locknamen liet op Chromium en Firefox twee schrijvers winnen. 97ce1bb behoudt waar mogelijk de bestaande lock. De tweede schrijver krijgt `CONFLICT`. WebKit 0.1 kan de lange naam zelf niet gebruiken. | [Voor](../../../results/upgrade-before.json) · [Na](../../../results/upgrade-library.json) |
| Proces gedood tijdens opslag, quotum, tabblad gesloten en gelijktijdige updates | Controle van zichtbare versie en inhoud na heropening, inclusief stops aan beide kanten van publicatie. | [Resultaten](../../../results/fault-deep.json) · [Methode](../scripts/fault-library.md) |

Deze herhalingen gebruiken 97ce1bb. De volgende proeven zijn uitgevoerd op 17d5885, vóór de laatste aanpassing voor gelijktijdig gebruik met 0.1.

## Vertraging, pieken en grote bestanden

[27 rondes](../../../results/shock-library.json) met een gepauzeerde OPFS-write van minstens één seconde en daarnaast een stilgevallen bron. Alle 1.008 wachtende schrijvers werden geannuleerd. Alle 1.008 onafhankelijke taken voltooiden. Na afloop waren er geen achtergebleven locks, wachtrijen, testbestanden, paginaworkers of gemeten timers. Zie de [nulmeting](../../../results/shock-before.json) en [meetmethode](../scripts/shock-library.md).

| Mediaan van de p95 per ronde in ms | Vooraf, 8 taken | Tijdens piek, 16–64 taken | Herstel, 8 taken |
| --- | ---: | ---: | ---: |
| Chromium | 37 | 142,3 | 39,2 |
| Firefox | 73 | 235 | 71 |
| WebKit | 61 | 203 | 58 |

Vergelijk vooral de twee reeksen met acht taken. De piek verandert tegelijk de belasting en de vertraging. Deze cijfers zijn geen prestatienorm.

[4 GiB plus 4.097 bytes](../../../results/large-verified.json) in Chromium kostte 20,79 s inclusief genereren en opslaan, 12,37 s voor heropenen met onafhankelijke bytecontrole en 8,13 s voor expliciete verificatie. De nieuwe controlewaarde kost bij schrijven een extra leesgang. Voor een grote overdracht gebruik je **verify(entry)** en vervolgens **withFile** met dezelfde versie. Bij gelijke lengte en tijdstempel controleert een snelle openactie boven 4 MiB niet alle bytes. Oude versies blijven leesbaar zonder controlewaarde. Zie [garanties en grenzen](../../../src/library/README.md#controle-op-beschadiging).

## Browsers en apparaten

- [Desktop](https://github.com/hydra-mesh/file-storage/actions/runs/52017154470) op Linux en Windows met Chrome 159, Edge 159 en Firefox 162. Op macOS met Chrome 159, Safari 27.2 en Firefox 162. Alle negen slaagden via de library. Safari schreef rechtstreeks voor een deelbuffer vier bytes in plaats van twee. Met de begrensde kopie bleven alleen de gevraagde twee bytes over.
- [Android](https://github.com/hydra-mesh/file-storage/actions/runs/52017148793) met Pixel 6-emulators op Android 14, 15 en 16 en respectievelijk Chrome 113, 124 en 133. Het systeembeeld identificeert de Android-versie, omdat de user-agent soms Android 10 meldt. De [twaalf platformproeven](../../../results/hosted-library.json) omvatten elk zes rondreizen met verificatie, drie conflicten bij vier schrijvers, behoud na een te korte stream en 32 piekcycli.
- [Lokale profielen](../../../results/matrix-library.json) op 97ce1bb gaven 11 geslaagde en 2 geblokkeerde uitkomsten. In beide vluchtige WebKit-profielen weigerde de browser de OPFS-map met `UnknownError`. De aanroeper kreeg `IO`. [Herhalen en interpreteren](../scripts/matrix-library.md).
- Eerdere CI-pogingen liepen vast op Linux-afhankelijkheden, de uitvoeringscontext van de Firefox-driver en een te korte offline-wachttijd op Windows. De runner installeert nu de afhankelijkheden, voert de controle in de pagina uit en geeft Windows meer tijd. De inhoudscontroles bleven behouden.

De desktop- en Android-proeven zijn korter dan de lokale stresstest. Fysieke telefoons, iOS Safari, stroomverlies, defecte opslaghardware en echte externe modelproviders blijven open. Een lokale controlewaarde detecteert achteraf gewijzigde bytes. Ze herstelt die niet en valideert geen bronbestand. Een vastgelopen native commit kan nog altijd tijd kosten.

## Reproduceren

Voer zware metingen na elkaar uit op een geïsoleerde runner met Node 24. Voor de [uitgebreide CI-reeks](https://github.com/hydra-mesh/file-storage/actions/runs/52017167060) gebruikt de workflow 3.000 acties en vijf minuten duurbelasting. De platformproeven starten afzonderlijk via de workflows Hosted desktop compatibility en Android storage.

```sh
npm ci
npm run build
npx playwright install --with-deps chromium firefox webkit
mkdir -p results/local
node scripts/chaos-library.mjs 47291 5000
node scripts/capabilities-library.mjs
node scripts/corrupt-library.mjs
node scripts/fault-library.mjs
node scripts/matrix-library.mjs results/local/matrix.json
node scripts/shock-library.mjs 9 results/local/shock.json
node scripts/load-library.mjs 300 results/local/load.json
git worktree add --detach ../storage-01 6da1120
(cd ../storage-01 && npm ci && npm run build:lib)
node scripts/upgrade-library.mjs ../storage-01/lib/index.js
```

Voer afzonderlijk `node scripts/large-library.mjs --4gib` uit met ruim 8 GiB vrije tijdelijke schijfruimte én vrij browserquotum. De runner controleert beide reserves vooraf.

## Aanvullende herhaling op 9463ff0

Startwaarden 314159 en 4294967295 gaven per engine nog 3.000 geslaagde acties en 15.000 verwachte afwijzingen. De vijf minuten duurbelasting op 17d5885 omvatten 43.614 cycli met een p95 van 15–17 ms per meetvenster. De [herhaling op Android 14](https://github.com/hydra-mesh/file-storage/actions/runs/52018090770) meldde één onverwachte `CONFLICT`. De log bevatte geen aanroepstack. De oorzaak is onzeker. De runner registreert voortaan afzonderlijke testdocumenten, geeft elk document een eigen namespace en voert de volledige controle drie keer na elkaar uit in diezelfde namespace. De vier concurrerende schrijvers blijven dezelfde sleutel delen. Een onverwacht conflict blijft een testfout.

Een controle met twee gelijktijdige Chromium-pagina’s die elk driemaal dezelfde platformproef uitvoeren, reproduceerde dezelfde fout bij gedeeld gebruik van de namespace. Met afzonderlijke namespaces slaagden beide pagina’s. Dit is een mogelijke verklaring voor de Android-waarneming. Het aantal actieve documenten op de oorspronkelijke emulator was onbekend.
