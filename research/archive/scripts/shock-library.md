> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Vertraging, blokkering en herstel

Start [de proef](../../../scripts/shock-library.mjs) vanuit de repository met Node 24, zonder andere zware benchmarks. Vul voor een korte controle 1 in als aantal rondes per engine. Het pad voor het JSON-rapport wordt overschreven.

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm run build
node scripts/shock-library.mjs 9 results/shock.local
```

Playwright laadt de gebouwde ESM-bundel op een geïsoleerde localhost-pagina. Chromium, Firefox en WebKit draaien na elkaar met ieder een leeg persistent profiel. Eén profiel blijft open voor alle rondes van die engine. Elke ronde opent en sluit de library opnieuw. Het rapport bevat de revisie, bundelhash, machine, versies, fouten en afzonderlijke metingen. Bij een fout stopt de betreffende engine. De runner probeert de overige engines en eindigt met een foutcode.

## Gecontroleerde volgorde

De piekbreedte wisselt tussen 64, 16 en 32. Negen rondes leveren drie waarnemingen per breedte en engine. De eerste ronde telt mee. Gebruik voor langdurige, opgewarmde metingen de [belastingproef](load-library.md).

1. Voer acht onafhankelijke taken uit als referentie. Elke taak schrijft 4.096 of 262.145 bytes op een eigen sleutel, leest de versie, controleert alle bytes en verwijdert diezelfde versie.
2. Schrijf een bestaand bestand van 262.145 bytes. Start een vervanging waarvan de bron na één byte blijft hangen. Wacht tot het vereiste aantal schrijvers op diezelfde sleutel zichtbaar is in de wachtrij van Web Locks.
3. Start op een andere sleutel een trage bron van zestien genummerde blokken van 64 KiB. Vóór blok 1, 5, 9 en 13 wacht de bron 12 ms. Geef de schrijver 4 ms extra wachttijd per blok behalve bij het derde blok. Onderbreek daar de aanroep van de echte OPFS-write minstens 1 s en tot de onafhankelijke taken klaar zijn. Alleen de testpagina onderschept deze aanroepen.
4. Annuleer alle wachtende schrijvers tijdens de blokkering. Iedere afwijzing moet `ABORTED` zijn. De oude versie blijft leesbaar. Laat de onafhankelijke taken op piekbreedte slagen terwijl beide streams nog geblokkeerd zijn. De trage bron heeft dan precies drie blokken aangeboden en twee bevestigingen ontvangen.
5. Hervat de vertraagde write en annuleer de hangende bron. De annulering moet exact eenmaal bij de bron aankomen. Beide streams moeten daarna ontgrendeld zijn. Controleer de vorige versie opnieuw en alle bytes van de zestien blokken in volgorde. Met `highWaterMark: 0` mag het verschil tussen aangeboden en voltooide writes nooit groter zijn dan één blok.
6. Houd de oude versie open met `withFile`. Annuleer een schrijver die op publicatie wacht. Laat een nieuwe voorwaardelijke update wachten, controleer de oude bytes en geef daarna de leeslock vrij. De update moet slagen met het oorspronkelijke versienummer. Verwijder beide bestanden en herhaal de acht referentietaken.
7. Controleer de lege catalogus. Na sluiten moeten er nul openstaande paginatimers, Web Locks, wachtende lockaanvragen, items in de OPFS-map van de test en actieve paginaworkers zijn. Een onafgehandelde fout of meer dan 60 s per ronde doet de proef falen.

## Metingen interpreteren

- `baseline`, `duringPause` en `recovered` tonen het aantal gelijktijdige taken, de totale tijd, p95 op de eerstvolgende gehele rang en de traagste individuele taak. Alle tijden zijn in ms. Vergelijk de twee golven van acht voor herstel. Een geslaagde proef vereist correcte hervatting, zonder vaste snelheidsbelofte.
- `pauseMs` omvat ook eventuele uitloop door de onafhankelijke taken. `abortQueueMs` meet van het geven van één annuleringssignaal tot de laatste afwijzing. `abortProducerMs` omvat de afhandeling van de hangende bron.
- `heartbeat` meet het aantal callbacks en het grootste waargenomen interval met een paginatimer van 20 ms tijdens de verstoringen. Er moet minstens één callback plaatsvinden. De meting omvat geen gebruikersinvoer. De timercontrole volgt JavaScript-callbacks die de pagina via timeout of interval inplant. Interne browsertimers en native I/O-buffers zijn onzichtbaar.
- De vertraging is kunstmatig en begrensd. Deze proef meet voortgang bij een geblokkeerde aanvraag. Een fysiek vastgelopen opslagapparaat, stroomverlies en jarenlange slijtage vallen buiten de opstelling.
