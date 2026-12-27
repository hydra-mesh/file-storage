> Historical research in Dutch. See the [current guide](../README.md).

# Onafhankelijke toets van het architectuurvoorstel

**Advies aan de eigenaar** — Kies voorlopig één vaste opslagplaats voor bestandsinhoud per installatie. Gebruik bij voorkeur OPFS, met een kleine IndexedDB-catalogus via `idb`. Houd de RAM-cache standaard uit. De grootste onzekerheid is de extra kostenpost van betrouwbaar publiceren bij kleine bestanden.

## Waar het voorstel standhoudt

De [kalibratieproef](../scripts/matrix.mjs) op revisie `a2284ff`, Chromium 161.0.8219.4 op de Linux-VM, laat een belangrijk verschil zien. Bij tien bestanden van 4 KiB kostte volledig lezen mediaan 1,6 ms in IndexedDB tegen 3,7 ms met synchrone OPFS. Bij dezelfde bestanden en 35 bereikaanvragen per bestand werd dat 35,6 tegen 7,1 ms. Beide metingen gebruiken vijf herhalingen na opwarming en trekken de directe verificatietijd af. Een vaste grens op basis van grootte verliest dus informatie. Een handmatig gekozen IDB-profiel voor veel kleine documenten verdient een plaats in de afweging.

Voor 8 MiB en 192 aanvragen met seed 8113 scoorden beide cachevarianten 91 treffers. De mediaan met toelating bij het tweede bezoek daalde bij asynchrone OPFS van 87,7 naar 48,7 ms ten opzichte van uitgeschakelde caching. Bij het aanbevolen synchrone pad steeg de tijd van 2,3 naar 2,9 ms. De [implementatie](../src/core/cache.ts) gebruikt dezelfde synthetische vorm en bij beide oneven kalibratieseeds dezelfde beleidsvolgorde. **Geen bewijs voor een universele cachewinnaar.** Activeer een cache alleen op verzoek bij aantoonbaar hergebruik en meet opnieuw met echte traces. Sleutels moeten inhoudsversie, blokgrootte en bloknummer omvatten.

## Voorwaarden vóór productie

1. **Voorkom twee uiteenlopende catalogi.** Probeer bij de eerste initialisatie schrijven, sluiten en teruglezen in de worker. Leg de keuze onder een lock vast in de catalogus. Gebruik bij ontbrekende sync-handles waar mogelijk hetzelfde OPFS via de asynchrone API. Een tijdelijke fout bij heropenen mag nooit een leeg alternatief activeren. Ontbreekt IndexedDB zelf, meld dan expliciet dat duurzame opslag niet beschikbaar is.
2. **Publiceer één generatie tegelijk.** [De adapters](../src/core/blocks.ts) publiceren na ieder IDB-blok een tussentijdse lengte. [De sync-writer](../src/core/opfs.ts) kapt de bestaande inhoud af. Beide zijn meetpaden. Schrijf in productie naar een nieuwe generatie en verwissel de verwijzing pas na verificatie. Gebruik dit protocol ook voor IDB-blokken. Behoud de vorige generatie zolang lezers actief zijn of herstel onzeker is. De [herstelproef](../src/recovery/README.md) onderbouwt deze volgorde voor kleine async-writes. Onderbreek straks ook de volledige sync- en IDB-route tijdens publicatie en opruiming.
3. **Begrens toegang per generatie.** De standaard sync-handle is exclusief. [De parallelproef](../src/core/io.ts) deelt zo nodig één reader binnen één worker. Twee tabs met ieder een eigen exclusieve handle volgen daar niet uit. Serialiseer toegang of kies een geteste deelbare leesroute. Begrens tegelijk actieve blokken, wachtrij en overdrachten. Controleer ook de levensduur van uitgegeven File-objecten en geleende buffers.
4. **Meet de hele publicatie.** Neem voor de definitieve keuze ook de IDB-transactie, controle van inhoud, extra schijfruimte, workercommunicatie en vrijgave van oude versies mee. [De plaatsingsproef](../scripts/placement.ts) schrijft nieuwe taken op lege sleutels. De gerapporteerde I/O omvat geen training, latere verhuizing of herstel. Zelfs winst op die taken rechtvaardigt nog geen automatische migratie.

De aanbeveling beperkt het aantal herstelpaden. Ze laat expliciete keuzes van de applicatie open. Een algemeen prestatievoordeel op consumententoestellen en betrouwbaarheid bij werkelijk stroomverlies blijven onbewezen.
