> Historical research in Dutch. See the [current guide](../README.md).

> Dit voorstel is opgevolgd door het [opslagbesluit](../DECISIONS.md). Een expliciete vervanging creëert een nieuwe versie met een eigen plaatsingskeuze.

# Welke module beheert het bestand?

**Voorstel voor bespreking.** Bij initialisatie geeft de app twee optionele bronnen mee, één uit Distributed LLM en één uit Transcription. File Storage beheert zelf de eigen OPFS-map en de eigen IndexedDB. De app vereist bruikbare OPFS. De concrete modelbibliotheken blijven achter de interface van hun eigen repository.

## Vinden en delen

Een bron biedt een lijst van versies met bijbehorende onderdelen. Een bestand is adresseerbaar met bron, lokale sleutel en versie. Een model kan meerdere bestanden omvatten. Houd per onderdeel de functie, volgorde en grootte bij. Vergelijk inhoud tussen apparaten aan de hand van een geverifieerde digest als die beschikbaar is. Dezelfde bestandsnaam geeft geen bewijs van gelijke inhoud.

```ts
type Part = { key: string, bytes: number, digest?: string }
type Asset = { id: string, version: string, parts: readonly Part[] }
interface FileProvider {
  readonly id: string
  list(signal?: AbortSignal): AsyncIterable<Asset>
  open(id: string, version: string, part: string, signal?: AbortSignal): Promise<Blob>
}
```

Dit is een minimale schets voor lezen. Voor een backend die geen goedkope Blob kan leveren is een begrensde lezer met offset, lengte en close nodig. Toets dit bij de echte runtimes voordat het contract vastligt.

1. Registreer bronnen onder unieke namen. Vraag bij de eerste inventarisatie hun eigen lijst op. Doorzoek uitsluitend de eigen opslagruimte en de expliciet geregistreerde bronnen. Geef bij een fout de onvolledige lijst en de onbereikbare bron terug.
2. Gebruik de catalogus als zoekindex. Open een bekend onderdeel rechtstreeks bij zijn bron. Ververs bij een verouderde verwijzing en laat de gebruiker kiezen bij meerdere gelijknamige resultaten. Verwijder geen verwijzingen omdat een bron tijdelijk offline is.
3. Vraag vóór delen toestemming voor het bestand en de ontvanger. Laat Peer Network de geopende versie in stukken lezen. Stop bij een versiewijziging. Verstuur geen privé-URL's of tokens. Bewaak de grens van 8 GiB per overdracht in de onderzochte peer-versie.
4. Ontvangen vereist een aparte optionele importfunctie in de doelmodule. Die verzorgt tijdelijke opslag, controle van alle onderdelen, publiceren en afbreken. Een alleen-lezen bron kan geen model installeren. Meld dit vooraf. Een algemene download mag alleen als los bestand worden geregistreerd. De catalogus kan een extern bestand niet in dezelfde IndexedDB-transactie vastleggen.

[Brononderzoek per repository](integration.md). De interfaces zijn een voorstel. Offline laden op een tweede laptop en gelijktijdige inferentie en overdracht zijn nog onbewezen.

## Nieuwe algemene bestanden

- Bestaande versies blijven bij hun eigenaar. Een update die over de grens gaat vraagt een expliciete verhuizing als dat nodig is.
- Expliciete modelimport gaat naar de bijbehorende module, inclusief kleine configuratiebestanden.
- Nieuwe losse bestanden met bekende grootte tot en met **256 KiB** krijgen één vormvaste bytewaarde per sleutel in IndexedDB. Grotere bestanden, onbeperkte streams en bestanden voor veel deelreads gaan naar OPFS. Sla bij het aanmaken de keuze op. Herbereken die bij lezen nooit.
- Type en extensie zijn onvoldoende om een gespecialiseerd model te herkennen. Een losse JSON-export volgt de normale grootteregel. Doorzoekbare velden en transacties tussen kleine records horen bij de catalogus.

## Onderbouwing en beperkingen

[Meetoverzicht](../results/THRESHOLD.md) · [Ruwe rondes](../results/threshold.jsonl) · [Worker](../scripts/threshold.ts)

Bij gelijke weging van iedere combinatie van formaat, grootte en engine leverde 256 KiB de kleinste som van mediane tijden in de eerste acht rondes op, zowel voor schrijven als voor schrijven plus direct teruglezen. De grootste bijdrage komt uit Firefox. Bij 256 KiB zelf wint OPFS in Chromium en WebKit. Op WebKit kost de regel over 21 bestanden in de toetsreeks 9,5 ms extra ten opzichte van alleen OPFS. Er is geen exact omslagpunt gemeten tussen 256 KiB en 1 MiB.

De proef gebruikt een nieuw persistent profiel per engine op één Linux-VM. Eén opwarmronde, daarna zestien rondes met wisselende volgorde. Tekst bestaat uit herhaalde woorden en binair uit pseudowillekeurige bytes. Alle inhoud is vooraf in RAM beschikbaar. De tijd omvat aanmaken, schrijven en wachten op een IndexedDB-transactie met strict of een synchrone OPFS-flush en close. Daarna volgt één volledige warme read. Controle van alle bytes en opruiming vallen buiten de timers. Nul ms kan door de klokresolutie komen. De twee routes bieden geen bewezen gelijkwaardige garanties bij stroomuitval.

Dit vergelijkt één IDB-waarde met één bestand. De eerdere [plaatsingsproef](../scripts/placement.ts) gebruikte een blokindeling en ook willekeurige deelreads. Deze nieuwe grens geldt uitsluitend voor de hier geteste gehele bestanden. Er is geen catalogustransactie, parsing, inferentie, mobiele proef of overdracht meegemeten. Een universele prestatiewinst is niet aangetoond.

Voer vanuit de repository na installatie van de browserengines de volgende opdrachten uit. Gebruik een nieuw uitvoerpad omdat de runner regels toevoegt.

```sh
node scripts/placement.mjs chromium,firefox,webkit /tmp/hydra-pairs.jsonl threshold
node scripts/threshold-report.mjs /tmp/hydra-pairs.jsonl
```
