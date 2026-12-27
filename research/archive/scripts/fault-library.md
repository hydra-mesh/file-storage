> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Herstel van de gebouwde library

Voer deze proef uit op een geïsoleerde Linux-testmachine met Node 24, vanuit de projectroot. Gebruik na `npm ci` de volgende opdrachten.

```sh
npx playwright install --with-deps chromium
npm run build:lib
node scripts/fault-library.mjs > results/fault.local
```

[De runner](../../../scripts/fault-library.mjs) importeert `lib/index.js` in Chromium vanuit een onderschepte localhost-pagina. De uitvoer bevat commit, bundelhash, browserversie en resultaten per proef. Een fout beëindigt de opdracht met een niet-nul exitcode. Tijdelijke profielen bevatten uitsluitend synthetische gegevens. De harde stop gebruikt headless Chromium zonder sandbox, beëindigt uitsluitend het zelf gestarte proces en wordt buiten Linux overgeslagen.

## Wat moet de gebruiker na de storing terugzien?

Alle bevestigde testbestanden bestaan uit 524.288 bytes met één herkenbare waarde per poging. De controle leest alle bytes via de publieke interface en controleert ook de versie en het aantal sleutels. De gedeelde proef met twee tabs heeft 30 seconden om te slagen.

| Risico | Verstoring | Slaagcriterium |
|---|---|---|
| Twee schrijvers | Twee tabs vervangen dezelfde versie. Herhaal met het verouderde versienummer | Eén winnaar. De verliezer en de herhaling krijgen `CONFLICT` |
| Tab verdwijnt | Pauzeer na OPFS-close, lees in een andere tab, annuleer een wachtende mutatie en sluit de schrijver | `ABORTED`. De open lezer én een nieuwe tab vinden de oude versie |
| Mislukte publicatie | Breek de echte IndexedDB-transactie af na het plaatsen van het verzoek voor de nieuwe indexrij | `IO`. De oude versie blijft leesbaar. Een andere tab kan schrijven. Geen onbehandelde Promise-afwijzing |
| Opslag vol | Chromium krijgt via CDP een quotum van 2 MiB. Lever 8 MiB aan in delen van 32 KiB | `QUOTA`. De vorige versie blijft intact. Schrijven lukt weer zodra de limiet wegvalt |
| Bestand beschadigd | Kort het OPFS-bestand in of verwijder het | `CORRUPT`. Expliciet vervangen lukt daarna |
| Processtop | Stuur SIGKILL na de eerste write, na OPFS-close of direct na bevestiging van save | Bij herstart respectievelijk oud, oud en nieuw. Eén fysiek bestand na herstel. Nieuwe vervanging lukt |

De test voor parallelle lezers is geïnspireerd op [Transformers.js #1544](https://github.com/huggingface/transformers.js/issues/1544) en die voor onbehandelde afwijzingen op [idb #320](https://github.com/jakearchibald/idb/issues/320). Zie [verdere foutgeschiedenis](../../library-risks.md). Voor quota gebruiken we kleine blokken omdat de browser bij grote blokken ook een onderbroken dataverbinding kan melden. Een processtop simuleert geen stroomuitval. Beschadiging met gelijke lengte vereist een afzonderlijke inhoudscontrole.

## Twee gereproduceerde regressies op Chromium 161.0.8219.4 onder Linux

- **[ab0696e](https://github.com/hydra-mesh/file-storage/commit/ab0696e)**, bundelhash begint met `80ce2f99`. Na SIGKILL tussen `write` en `close` bleef naast de juiste versie een swapbestand met de suffix `.crswap` van 524.288 bytes staan. Dit trad drie keer op, ook bij gewijzigde testvolgorde. Los daarvan mislukte initialisatie in een nieuwe tab wanneer de origin na het opslaan tot 1 KiB quotum werd beperkt.
- **[25b3ad0](https://github.com/hydra-mesh/file-storage/commit/25b3ad0)**, bundelhash begint met `26f24ac2`. De journalverwijzing omvat nu een hele versiemap. Bij herstel bleef na elk van de drie stops precies één versie met één bestand over. De openingsproef herkent een vol quotum. Heropenen en alle bytes van de vorige versie lezen lukten onder de limiet van 1 KiB.

Gebruik bij vergelijking een apart werkpad per revisie en kopieer de huidige runner naar beide werkpaden. Bouw de library per revisie opnieuw. Voer de normale proef uit voor het quotum en `node scripts/fault-library.mjs --crash-only` om de processtops onafhankelijk van de eerder falende quotumcontrole te herhalen.
