> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Kwalificatie van de browserlibrary 0.1

Voor de volgende versie zie [stresstest 0.2](deep.md).

Volg de [Hydra-review](https://github.com/hydra-mesh/prompts/blob/d5e3438c6100887470a2d4c51dbc92859900eade/library-review/README.md). De [foutgeschiedenis](../../library-risks.md) koppelt externe en eigen regressies aan de proeven. De nulmeting op 2b8194d slaagde in een schoon werkpad met build, 18 unit-tests en 15 browsertests. Die revisie had nog geen installeerbare library.

## Opnieuw uitvoeren

Vanuit de projectroot op Linux met Node 24, een schone checkout en voldoende tijdelijke schijfruimte.

```sh
npm ci
npm run build
npm run lint
npm test
npx playwright install --with-deps chromium firefox webkit
npm run e2e
npm run test:consumer -- 1729 40
npm run test:faults
```

De build controleert strikt TypeScript en maakt de bundel en de afzonderlijke site. De lintopdracht controleert de opmaak van de nieuwe library en testprogramma's met Prettier. De [consumer](../../../scripts/consumer-library.mjs) installeert een tarball offline in een tijdelijk leeg project, compileert een TS-consument en draait het eerste README-voorbeeld en de JS-contractproeven in drie persistente profielen. Het publieke pakket moet zonder externe runtime-installaties werken. Een fout geeft een niet-nul exitcode. Voor een gegenereerde reeks rapporteert de runner seed en stap.

Uitgebreide proeven draaien na elkaar op een rustige machine. Geef de consumer 1–10.000 stappen per engine. Vanaf 500 stappen schrijft hij ook een synthetische stream van 64 MiB in 256 blokken en leest alle bytes in afwijkende volgorde. De [belastingproef](../scripts/load-library.md) en [storingsproef](../scripts/fault-library.md) beschrijven de grenzen en herstartcriteria.

```sh
node scripts/consumer-library.mjs 47291 500
node scripts/fault-library.mjs > results/fault.local
node scripts/load-library.mjs 300 results/load.local
```

Iedere push naar main voert de kernproeven uit in Browser lab. Start de workflow **Storage qualification** voor de langere proeven. Het artifact `storage-qualification` bevat de twee JSON-rapporten. De consumerresultaten staan in de log. De website houdt eigen [layout- en toegankelijkheidsproeven](README.md).

## Risico en acceptatie

| Risico | Proef | Verwacht |
|---|---|---|
| Verkeerde plaatsing | 2.000 gegenereerde beleidsgevallen en 262.143, 262.144 en 262.145 bytes | Grens inclusief. Geen ongevraagde verhuizing bij heropenen |
| Verkeerde bytes | Deelbuffer, mutatie direct na save, vijf blokverdelingen, beide backends | Alleen de aangeboden bytes komen terug |
| Verlies bij ongeldige invoer | Verkeerde JS-types, foutieve lengte, gebroken en stilstaande streams | Gerichte fout, vorige versie intact en onafhankelijke sleutel bruikbaar |
| Verwarring tussen bronnen | Dubbele namen, ontbrekende bron, foutieve lengte, herimport | Expliciete provider, zichtbare storing, laatste volledige inventaris behouden |
| Verouderde of dubbele gegevens | Twee tabs, leeslock, sluiting tijdens save, retry met oude versie | Eén succesvolle voorwaardelijke update en consistente heropening |
| Verlies na processtop | SIGKILL op drie punten, echte transactie afbreken | Oud of nieuw volgens commit en één fysiek bestand na herstel |
| Quota en corruptie | CDP-quotum, ontbrekend of ingekort bestand | Leesbare vorige versie of CORRUPT, hergebruik na herstel |
| Onverwachte mutatie | Bewust de inclusieve vergelijking exclusief maken | De grensproef moet falen |
| Achterstand en geheugen | Piek, trapbelasting en zes gelijke duurvensters | Geen bytefouten, geen openstaande locks bij rust, geslaagde herstart |

## Buiten de dekking

- De tests gebruiken Playwright op Linux. Herhaal op fysieke Android- en iOS-apparaten via een HTTPS-consumer met het pakket. Sla de grensgevallen en een groot model op, onderbreek een overdracht met een achtergrondpauze, hervat en controleer versie en inhoud. Een onvolledige versie mag niet zichtbaar worden. Playwright WebKit is geen fysieke Safari-test.
- Er bestaat nog geen vorige productieversie of migratie. Test bij de eerste schemawijziging met twee tabs en oude en nieuwe builds. Controleer expliciete blokkering of correcte heropening en terugkeer naar de eerdere build.
- De onafhankelijke providers in deze proef zijn synthetisch. Voor de werkelijke modules moet een geïnstalleerd model na geautoriseerde overdracht naar een tweede apparaat offline laden, inclusief alle onderdelen en zonder tweede permanente kopie. Verifieer ook gelijktijdige inferentie.
- Een OS-stroomonderbreking, een fysiek volle schijf en dagenlange werking zijn niet gesimuleerd. Meet deze alleen op geschikte testhardware. Gebruik onafhankelijke reservekopieën.

## Gemeten resultaten op Linux

- **PASS voor het pakket.** Chromium 161.0.8219.4, Firefox 162.0.1 en Playwright WebKit 27.2 doorliepen de installatie en kernhandelingen. Seed 1729 met 40 acties en seed 47291 met 500 acties per engine slaagden. Bij de lange reeks zijn alle bytes van 64 MiB per engine gecontroleerd. De browserproef gebruikt de geïnstalleerde ESM-export via een importmap. Het TypeScript-voorbeeld compileert in een apart project.
- **PASS voor de grenscontrole.** 22 unit-tests inclusief de bestaande 18. Vervanging van `size <= threshold` door `size < threshold` in een aparte checkout van 406d950 liet precies de test `keeps the approved boundary inclusive` falen op 262.144 bytes. De ongewijzigde suite slaagde.
- **PASS voor storingen.** Alle elf [uitkomsten](../../../results/fault-library.json) kwamen overeen met de verwachtingen. Twee fouten uit de eerste versie zijn [gereproduceerd en hersteld](../scripts/fault-library.md). De zware Chromium-proeven hieronder gebruiken dezelfde librarycode.
- **PASS voor een groot bestand.** De [aparte Chromium-proef](../../../results/large-library.json) schreef een synthetisch bestand van 4 GiB plus 4.097 bytes in blokken van 4 MiB, sloot de instantie, opende een nieuwe en controleerde elke byte. Schrijven inclusief genereren duurde 22,49 s. Heropenen en controleren duurde 13,04 s. Herhaal met `node scripts/large-library.mjs --4gib` na de build. Gebruik een wegwerpprofiel met minstens tweemaal het bestand aan vrije ruimte en quotum. Dit is geen meting van inferentie of een RAM-minimum.
- **PASS voor de afgesproken belasting.** De [ruwe metingen](../../../results/library-load.json) op een gedeelde Linux-VM met AMD EPYC 9V45 zijn één reeks, geen garantie voor fysieke apparaten. In 300 s duurbelasting voltooiden 56.604 cycli zonder bytefouten. Na beide afsluitingen waren er nul OPFS-bestanden, wachtende of bezette Web Locks en workers. De V8-heap na geforceerde collectie ging in de zes vensters van 1.052.608 naar 1.064.924 bytes met een maximum van 1.067.504. Het aantal listeners bleef twee. Dit sluit een langetermijnlek of groei van procesgeheugen niet uit.

| Fase | Gelijktijdig | Cycli/s | p95 in ms |
|---|---:|---:|---:|
| Basis | 2 | 117 | 29 |
| Piek van één golf | 20 | 174 | 113 |
| Eerste herstelvenster na 1,007 s | 2 | 127 | 26 |
| Stress | 4 | 201 | 27 |
| Stress | 8 | 271 | 37 |
| Stress | 16 | 287 | 69 |
| Stress | 32 | 178 | 336 |
| Stress | 64 | 231 | 314 |
| Begin duurproef | 2 | 168 | 16 |
| Vierde venster | 2 | 198 | 13 |
| Einde duurproef | 2 | 186 | 14 |
| Herstart | 2 | 146 | 20 |

De hoogste doorvoer in deze korte trapmeting lag bij zestien gelijktijdige cycli. Daarboven steeg de wachttijd sterk. De aanroeper moet de instroom begrenzen. De library heeft geen eigen maximum voor wachtende aanvragen. De 64 aanvragen waren de vooraf ingestelde testgrens.
