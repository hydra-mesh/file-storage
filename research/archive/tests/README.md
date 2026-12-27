> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Testmatrix

Voer vanaf de hoofdmap `npm run build`, `npm test` en `npm run e2e` uit. De kernproeven zijn klein genoeg voor iedere push. De [zwaardere reeksen](../results/README.md) hebben eigen scripts en draaien na elkaar. De projectnaam en browserengine staan in elke Playwright-uitkomst. Een geslaagde test voor een verwachte blokkade betekent geen ondersteuning van het geblokkeerde pad.

| Risico | Proef en vooraf bepaald criterium | Uitkomst en bewijs |
| --- | --- | --- |
| Overloop, korte laatste blokken, ongeldige bereiken | Fast-check met seed 0x5eed. Splitsen van een fixture en wijzigen van de uitlijning moeten exact dezelfde bytes geven. Een ongeldige read moet vóór toegang falen | PASS in [core.test.ts](../../../src/core/core.test.ts). Echte reads op de grenzen in [boundary](../../../results/boundary.jsonl) |
| Publiek contract en stateful fuzz | 48 opdrachten per adapter, seed 1729 en blokken van 257 bytes. Onafhankelijk model, dezelfde verwachte inhoud over zes adapters, ongeldige argumenten, sluiten en nieuwe pagina binnen dezelfde context | PASS voor 18 combinaties in [fuzz](../../../results/fuzz.jsonl). [Herhaling en minimalisering](../examples/README.md) |
| Verloren fouten | Een afwijzing met reden undefined blijft een fout. Een mislukking na voltooide samples is PARTIAL. Parallelle taken moeten uitlopen vóór opruiming | PASS in [kerntests](../../../src/core/core.test.ts) |
| Onveilige retentie of verloren alias | Verwijderen van de pincontrole moet de tests breken. Controleer omgekeerde volgorde en gemengde gesimuleerde vrijgaven | PASS na reparatie van ontbrekende await in de test. [Mutatieresultaat en verkleind voorbeeld](../src/recovery/README.md) |
| Half geschreven inhoud, corruptie, schemawijziging | Injecteer op iedere stap één fout en daarna blijvende fouten. Heropen tweemaal en controleer bytes, actieve generatie en opruiming | PASS, inclusief afgebroken upgrade in de [herstelresultaten](../../../src/recovery/results.json) |
| Te vroeg vrijgegeven lock of verdwenen tab | Gelijktijdige workers en tabs. Oude versie leesbaar tot publicatie. Overname na stop, sluiting en reload | PASS, met aparte harde Chromium-stop. [Lifecycle](../src/recovery/README.md) |
| Te veel gegevens in een subarray | Schrijf vier bytes via een weergave van twee. Verwacht uitsluitend de twee zichtbare bytes | Ruw FAIL bij Playwright WebKit, expliciete deelkopie PASS. [Regressie](../src/recovery/README.md) |
| Oplopende wachtrij | Test onder normale druk, sprong van 1 naar 10 taken en trapsgewijs tot 32. Eis alle bytes juist, geen taakverlies en daarna weer een succesvolle enkele taak | PASS in [load](../../../results/load.jsonl). Aantal actieve taken is begrensd door de lus. De interne browserwachtrij is niet waarneembaar |
| Geheugen en latency gedurende lange sessies | Vijf minuten dezelfde mix. Stop bij ontbrekende bytes, toenemende teller van niet-beëindigde workers of mislukte herstart. Vergelijk begin, midden en eind | PASS voor integriteit en herstel. PARTIAL voor stabiliteit van RSS. [Duurproef](../../../results/endurance.json) en [diagnose](../../../results/retention.json) |
| Trage bron of sink, onderbroken verbinding | Iedere write afwachten. Geen vroegtijdige publicatie. Bij hervatten mogen er geen gaten of dubbele bytes zijn | PASS na reparatie van de lokale testserver, [14 peer-proeven](../../../results/peer.json) |
| Service worker en offline | Installeer alleen lokaal een shellcache. Na offline reload moeten annuleren, opnieuw starten en opruimen werken zonder de shellcache te raken | PASS, nul verzoeken bij de server in de offlinefase. [Resultaat](../../../results/offline.json) |
| Ongeldig importbestand of bediening met toetsenbord | Manipuleer discriminanten en veldtypen. Na fout moet een geldig rapport opnieuw te importeren zijn. Activeer met Enter, vergelijk en controleer de externe sentinel | PASS in [rapportfuzz](../../../src/ui/report.test.ts) en [browserproeven](../../../tests/lab.spec.ts) |
| Mobiele layout en toegankelijkheid | 320, 390, 768 en 1.360 px, vergroting, verminderde beweging, focus en axe in Chromium. Geen horizontale paginaoverloop. Screenshots per engine in Actions | Eerste overloop FAIL, na flexibele regels PASS. [Vaste vergelijkingsrun](https://github.com/hydra-mesh/file-storage/actions/runs/51987398957). Handmatige schermlezer UNTESTED |

## Zwaardere belasting

De belastingstrap gebruikt dezelfde 32 bestanden van 256 KiB. Wissel van één naar tien taken en terug, daarna 2, 4, 8, 16, 32 en weer 1. Elke trap heeft één opwarming en drie meetronden. Bij fouten blijven meetrijen zichtbaar. Stop bij onvoldoende quota of de ingestelde taaklimiet. Gebruik de volledige verificatie en de laatste enkele taak als functionele herstelgrens. Een verzadigingspunt boven 32 is UNTESTED. Testen van individuele plotselinge spanningsuitval is BLOCKED zonder apart apparaat.

De duurproef controleert iedere cyclus twee verwachte rijen, vier herhalingen per operatie en een nulbalans na het beëindigen van de worker. De losse diagnose doet vervolgens 200 cycli per profiel met nieuwe workers of één gedeelde worker. Meet rustpunten, DOM-tellers, V8-heap, RSS en zichtbare workers met Chromium CDP. Een geforceerde garbage collection is uitsluitend diagnostiek. Deze ingreep maakt geen deel uit van de gewone tijdmetingen.

## Visueel en handmatig controleren

De browserproeven bewaren de werkelijke screenshots in de workflow-artifacts. Vergelijk bij wijzigingen het overeenkomende formaat en browser met de vaste vergelijkingsrun. De automatische regressie-eis controleert geometrie en bediening. Verschillen in antialiasing of systeemfonts zijn geen pixelcontract. Controleer op een echt apparaat ook toetsenbordfocus, VoiceOver of TalkBack, scrollen van tabellen en de oriëntatiewissel. Kies in de openbare site eerst Snelle controle en exporteer het rapport. Herhaal met willekeurig lezen, foutherstel en Hydra-mix. Controleer daarna pas zware bestandsgroottes en zet het apparaat niet onder kritieke opslagdruk.
