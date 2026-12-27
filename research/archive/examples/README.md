> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Consumentproef

Start na `npm ci` de lokale Vite-server met `npm run dev` en open **/file-storage/examples/index.html** op de getoonde host. Het verwachte resultaat is “Hydra · JavaScript-leesproef en TypeScript-worker geslaagd.”

- [JavaScript](../../../examples/consumer.js) schrijft een synthetische tekst met een asynchrone generator. De leesactie beslaat twee blokken. De functie sluit zowel de reader als de adapter.
- [TypeScript](../../../examples/consumer.ts) stuurt een proef van 4.097 bytes naar de benchmarkworker. De aanroeper kan annuleren via een `AbortSignal`. Het [HTML-bestand](../../../examples/index.html) controleert alle vier de meetwaarden.

Beide voorbeelden gebruiken vluchtig RAM. De imports verwijzen naar de broncode van fase 1 en vereisen een bundler met TypeScript- en workerondersteuning. Er is geen gepubliceerd npm-pakket of definitief opslagcontract.

## Zelfstandige build en generatieve browsertest

Voer vanaf de hoofdmap uit, los van doorvoermetingen.

```sh
npx playwright install chromium firefox webkit
node scripts/fuzz.mjs chromium,firefox,webkit 1729 48 results/local-fuzz.jsonl 257
```

De argumenten zijn engines, seed, aantal stappen, uitvoerbestand en blokgrootte in bytes. Het script voegt per engine één JSON-regel toe. Met `node scripts/fuzz.mjs build` controleer je alleen de zelfstandige bundel. De test serveert de gecompileerde voorbeelden en workerbestanden via een tijdelijke lokale server, zonder de benchmarkinterface of Vite-ontwikkelserver.

**Slaagcriterium**
De consument moet slagen. Elke adapter moet na iedere stap dezelfde sleutels, lengte, volledige bytes en aangevraagde deelreeksen als het onafhankelijke model opleveren. De eerste acht schrijfacties testen 0, 1, blok−1, blok, blok+1, 2×blok−1, 2×blok en 2×blok+1 bytes. Vervolgens kiest de generator onder meer vervanging, verwijdering, aanpassing en toevoegen. Cache Storage vervangt het hele bestand bij een deelupdate. `replacements` telt die gevallen.

De schrijfgenerator overschrijft zijn bronbuffer direct nadat de adapter het volgende blok vraagt. Elke weergave heeft een niet-nul beginpositie. Bij bereikuitlezing detecteren twee controlebytes een overschrijving buiten de doelweergave. Een foutieve lezing, ontbrekende afwijzing of afwijkende diagnosereeks geeft `FAIL`. De korte reeks in `transcript` dient alleen voor vergelijking tussen adapters. De primaire controle vergelijkt werkelijk alle bytes.

**Heropening en vrijgave**
De tweede fase gebruikt een nieuwe pagina en worker binnen hetzelfde tijdelijke browserprofiel. Persistente adapters moeten de eindtoestand teruggeven. De RAM-adapter moet leeg zijn. De test opent resterende bestanden herhaaldelijk, sluit readers dubbel, telt openingen en afsluitingen en verwacht een fout na vrijgave. Dit vindt achtergebleven exclusieve handles die een volgende opening verhinderen. Deze controle zegt niets over stroomuitval, koude OS-caches, een geheugenlek in de browser zelf of de precieze timing van garbage collection.

**Fout reproduceren**
Lees `engine`, `config`, `rows[].backend`, `apply.prefix` en `apply.last`. Herhaal met dezelfde seed en blokgrootte en gebruik de falende prefix als stappenaantal. Verkort de reeks stap voor stap zolang dezelfde fout optreedt. Voor fouten tijdens heropening is de eindtoestand bepalend. Voer die eerst met alle oorspronkelijke stappen opnieuw uit.
