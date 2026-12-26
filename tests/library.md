# Kwalificatie van de browserlibrary

Volg de [Hydra-review](https://github.com/hydra-mesh/prompts/blob/d5e3438c6100887470a2d4c51dbc92859900eade/library-review/README.md). De [foutgeschiedenis](../research/library-risks.md) koppelt externe en eigen regressies aan de proeven. De nulmeting op 2b8194d slaagde in een schoon werkpad met build, 18 unit-tests en 15 browsertests. Die revisie had nog geen installeerbare library.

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

De build controleert strikt TypeScript en maakt de bundel en de afzonderlijke site. De lintopdracht controleert de opmaak van de nieuwe library en testprogramma's met Prettier. De [consumer](../scripts/consumer-library.mjs) installeert een tarball offline in een tijdelijk leeg project, compileert een TS-consument en draait het eerste README-voorbeeld en de JS-contractproeven in drie persistente profielen. Het publieke pakket moet zonder externe runtime-installaties werken. Een fout geeft een niet-nul exitcode. Voor een gegenereerde reeks rapporteert de runner seed en stap.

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
