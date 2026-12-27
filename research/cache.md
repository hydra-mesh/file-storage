> Historical research in Dutch. See the [current guide](../README.md).

# Wat moet zich aanpassen?

**Houd drie beslissingen los.** Plaatsing kiest de duurzame kopie. Caching kiest welke gelezen bytes in RAM blijven. Voorlezen bepaalt welke nog niet gevraagde bytes de app alvast leest. Een winst bij warme reads bewijst geen voordeel van verplaatsing tussen databases.

## Strategieën

| Beleid | Kosten en risico | Wanneer onderzoeken |
| --- | --- | --- |
| Eén OPFS-pad | Eén representatie. Veel open- en sluitoperaties bij kleine objecten. Een onbeschikbare writer blokkeert opslag. | Referentie voor grote bestanden en eenvoudige beheerslast. |
| Alles in IDB | Eén transactiegebied. Bij grote inhoud zelf blokken, indexen en streamadapter beheren. | Referentie bij veel kleine updates en als OPFS ontbreekt. |
| Vaste grootteknip | Twee herstelpaden. Een bestand dat groeit kan van klasse veranderen. | Alleen als opeenvolgende afmetingen op meerdere apparaten dezelfde omslag vertonen. Leg keuze bij creatie vast. |
| IDB-catalogus en OPFS-inhoud | Extra openactie en herstel over twee API’s. | Wanneer opzoeken, aliassen en versiepublicatie belangrijker zijn dan het minimaliseren van het aantal API’s. |
| Handmatige voorkeur per taak | De app kan een complete Response, File of sync-lezer kiezen. | Bij een bekend consumercontract, bijvoorbeeld een runtime met eigen cache. |
| Apparaatkalibratie | Starttijd, meetruis en verouderde resultaten. | Alleen vergelijken op aanvragen die niet gebruikt zijn voor het bepalen van de regel. |
| Plaatsing volgens gebruik | Vereist versiehistorie, voorspelling en hysterese. | Bij langdurige, stabiele patronen en voldoende vrije ruimte. Wisselende workloads zijn het tegenvoorbeeld. |
| Begrensde RAM-blokken | Extra kopie, lookup en geheugen. Vervalt goedkoop bij druk. | Herhaalde kleine bereiken, headers en thumbnails. Sla eenmalige scans bij voorkeur over. |

De bekende [SQLite-proef met kleine bestanden](https://www.sqlite.org/fasterthanfs.html) vond bij eigen native workloads winst voor BLOBs. Die vergelijking bevat andere systeemaanroepen, processen en buffers. Ze motiveert een proef met veel kleine bestanden en levert geen grenswaarde voor OPFS versus IndexedDB.

## Cache-algoritmen

- **LRU** verplaatst een opgevraagd blok naar de nieuwste positie. Een scan langer dan de capaciteit verdringt de hele actieve werkset. **LFU** telt treffers, waardoor een oude populaire set nieuwe blokken kan verdringen. Verval vraagt tijdsvensters of periodieke herschaling.
- **2Q** scheidt een eerste FIFO-bezoek van hergebruik en onthoudt recent verwijderde sleutels. Zie Johnson en Shasha, [2Q, VLDB 1994, p. 439–450](https://www.vldb.org/conf/1994/P439.PDF). [ARC](https://www.usenix.org/conference/fast-03/arc-self-tuning-low-overhead-replacement-cache) balanceert recentheid en frequentie met twee extra lijsten van verdwenen items. Beide vragen extra administratie. Variabele bestandsgroottes vereisen een aparte bytegrens.
- [TinyLFU](https://arxiv.org/abs/1512.00727) schat recente frequenties voor toelating. De kandidaat moet het te verdringen item rechtvaardigen. Dit loont mogelijk bij veel verschillende blokken. De schets, veroudering en afstemming verhogen de kosten bij een klein budget.
- [GreedyDual-Size](https://pages.cs.wisc.edu/~cao/papers/gd-size.html) ordent op kosten per byte met veroudering. Dat is nuttig bij sterk verschillende kosten om een bestand opnieuw te lezen. CPU-tijd voor decoderen hoort alleen bij deze prijs als de cache ook de gedecodeerde vorm bevat.
- **Voorlezen** kan één overlappend volgend blok gebruiken na twee aangrenzende reads. Stop bij een sprong, annulering of geheugendruk. Boek ongebruikte bytes en wachttijd. Laat deze laag uit wanneer de consumer al vooruit leest, zoals bij wllama.

[De proef](../src/core/cache.ts) beperkt zich tot geen cache, LRU en **toelating bij het tweede bezoek**. De laatste bewaart maximaal 256 recent gemiste sleutels. Dit is eenvoudiger dan 2Q. De gegevenscache bezit een kopie per blok, begrensd door bytes en 1 024 entries. De test gebruikt één onveranderlijk bestand. Voor meerdere bestanden moet de sleutel ten minste inhoudsversie, blokgrootte en bloknummer omvatten. Geef geleende views niet onbeperkt aan applicaties door.

De 192 opvragingen bevatten twee fasen met verschillende populaire bereiken, willekeurige afwijkingen en een doorlopende scan. Vergelijk bij gelijke seed per backend de tijd voor opzoeken, ophalen en invoegen, ook de weggegooide ongebruikte blokken, gekopieerde bytes, maximaal bezette payload, treffers per verzoek en per byte. De invoegtijd omvat verdringing. Het byteplafond sluit JS-objecten en de administratie uit. Bij even grote blokken vallen beide trefferpercentages samen. Een tweede seed varieert het spoor, terwijl de vorm van de synthetische belasting gelijk blijft.

## Vooraf vastgelegde beslisregel voor een vervolgproef

1. Bepaal met de kalibratiereeks in [matrix.mjs](../scripts/matrix.mjs) per browser een eenvoudige keuze. Bewaar ook het snelste vaste pad uit diezelfde reeks. Gebruik de aparte maten en seed van de controle voor vergelijking met het vastgezette beleid. Een achteraf per controlegeval gekozen winnaar is alleen een theoretische bovengrens.
2. Vergelijk totale tijd, p95 en foutdekking van gematchte gevallen inclusief openen, kalibratie, vullen, verificatie en opruimen. Bij ontbrekende metingen geen fictieve nul. Rapportage per operatie voorkomt dat één groot bestand alle kleine aanvragen maskeert.
3. Schat de verwachte besparing als het aantal nog te verwachten reads en writes maal het relevante verschil in kosten per operatie. Trek het lezen van de oude versie, schrijven en controleren van de nieuwe, publiceren, extra ruimte en besliskosten af. Deel de volledige verhuistijd door het positieve tijdsverschil per read voor een omslagpunt in aantal reads. Bij nul of een negatief verschil is er geen omslagpunt door lezen.
4. Houd automatische verhuizing uit tenzij de ondergrens van de besparing in meerdere onafhankelijke tijdvakken positief blijft. Bevries beslissingen bij actieve handles, druk of verouderde observaties. Leg na verhuizing een wachttijd vast. Wissel vervolgens de populaire set om en meet hoeveel onnodige verhuizingen en wachtrijen ontstaan.
5. MIME en extensie zijn hoogstens hints voor een nog onbekend toegangspatroon. Een PDF die volledig wordt geëxporteerd en dezelfde PDF met alleen paginaselectie vragen verschillende I/O. Respecteer bij alle beslissingen de opslag- en geheugengrens van de aanroeper.

Dit is een toetsingskader. Een niet-uitgevoerde variant heeft geen gemeten winst. De paperresultaten komen uit andere systemen.
