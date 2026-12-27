> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# GGUF-bereiken, sessiebestanden en verplaatsing

[model.mjs](../../../scripts/model.mjs) bouwt [model.worker.ts](../../../scripts/model.worker.ts) in het geheugen. Voer de proef na `npm ci` en installatie van de Playwright-engines uit vanaf de projectroot. Gebruik een nieuwe uitvoernaam per experiment. De runner voegt regels toe en bewaart ook mislukte proeven. Start geen andere prestatietest tegelijk.

```sh
node scripts/model.mjs chromium,firefox,webkit results/model.jsonl
```

Kies eventueel één engine via het eerste argument. Per browser start een tijdelijk persistent profiel op een willekeurige loopbackpoort. Een worker schrijft, controleert en verwijdert uitsluitend de fixtures van de benchmark onder de bestaande Web Lock. De proef vereist minimaal 128 MiB geschatte vrije ruimte. Elke rij heeft een time-out van 90 seconden. Na een time-out beëindigt de runner de worker. Het tijdelijke browserprofiel wordt na de laatste herhaling gesloten.

## Wat de proef meet

**Bestandsindeling.** Twee synthetische [GGUF v3](https://github.com/ggml-org/ggml/blob/master/docs/gguf.md)-bestanden hebben little-endian velden, splitmetadata, acht tensorbeschrijvingen per deel, uitlijning van 32 bytes en deterministische payloads met seeds 4217 en 4218. Iedere tensor is 512 × 1024 × 2 bytes volgens de F16-beschrijving. De waarden zijn willekeurige testbytes. De compacte metadata is alleen voldoende voor de ingebouwde parser. Deze fixtures bevatten geen bruikbare gewichten, vocabulaire of volledig netwerk. Ze toetsen de opslagvraag rond shardtoegang. Ze meten geen modelinitialisatie of inferentie.

**Uitvoering.** Drie adapters worden per browser serieel gemeten. Ronde nul warmt op, daarna volgen vier ronden in afwisselende volgorde. Per rij schrijft een nieuwe opslagworker de bestanden opnieuw in blokken van 256 KiB. De browser en het OS kunnen de data nog in cache hebben. Openen en lezen volgen direct op schrijven. De volgorde volledig of selectief lezen wisselt, net als de volgorde van afzonderlijk en gelijktijdig bladeren. Parallelle I/O betekent gelijktijdige aanvragen binnen dezelfde worker. Het synchrone deel van OPFS voert ze daar na elkaar uit.

| Veld onder `metrics` | Meting en interpretatie |
| --- | --- |
| `setupMs` | Openen van de adapter, genereren en schrijven van beide shards en vijf sessiebestanden |
| `headers` | Per deel de bekende headerlengte lezen, velden decoderen en uitgelijnde offsets berekenen. `loadMs` omvat openen en sluiten. `parseMs` bevat de controle van alle verwachte velden. Een meting van nul valt binnen de klokresolutie |
| `random` | 32 deterministische onuitgelijnde of uitgelijnde aanvragen van 4 KiB in de tweede shard |
| `full` | Beide bestanden achtereenvolgens volledig lezen en controleren |
| `partial` | Twee aanvragen naast elkaar voor tensor 7 en 8, elk uit een andere shard. De vooraf gelezen headers zijn buiten deze tijd gehouden |
| `isolated` | Directory bekijken, achtmaal gelijktijdig JSON en een kleine SVG openen, daarna SVG-kaart, PDF en tekst lezen |
| `simultaneous` | Hetzelfde bladeren onder `assets`, tegelijk met een volledige shardread, een synthetische inkomende stroom van 2 MiB en rekenbelasting |
| `migration` | Eén hele shard in blokken naar een tweede backend kopiëren en volledig teruglezen. Van beide OPFS-varianten naar native IndexedDB en van native IndexedDB naar synchrone OPFS |

De gemengde proef gebruikt een extra worker met twee Float32-vectoren van 524.288 waarden per stuk. Deze rekent per taak een inwendig product uit en geeft tussendoor de eventloop vrij. `dotProducts` telt ook de eerste berekening die het startsignaal geeft. Bij een telling van één is geen extra berekening tijdens de opslagproef aangetoond. `uploadMs` omvat generatie en schrijven, `verified` controleert de ontvangen bytes afzonderlijk. Dit scenario modelleert lokale opslag tijdens ontvangst. Netwerkvertraging en modeluitvoer zitten er niet in.

**Selectieve toegang.** Bekijk per engine en backend de gekoppelde waarden van `full.ms` en `partial.ms` na opwarming. De tweede leest 2 MiB aan tensorbytes, tegenover 16 MiB plus de headers voor de volledige scan. Een deelnemer die de index nog niet heeft, moet beide headers toevoegen. De vereiste deelverzameling moet door de runtime bekend zijn. Een runtime die bij initialisatie alles naar WASM kopieert profiteert hier niet automatisch van. De parser is specifiek voor de fixture, geen veilige parser voor externe modellen.

**Verplaatsing.** `migration.copyMs` bevat het openen van de bestemming en bron, lezen, schrijven en afronden. `migration.ms` omvat bovendien de volledige bytecontrole van de kopie. De oorspronkelijke versie blijft beschikbaar tot de opruimfase. Voor productie komen daar publicatie, afhandeling van conflicten en opruiming bij. Een optimistische terugverdientijd bij gelijkblijvende vraag is de geverifieerde kopieertijd gedeeld door de gemeten winst per volgende lezing. Als die winst niet positief of niet reproduceerbaar is, vervalt het argument voor verplaatsen.

## Meetgrenzen

- Alle tijden zijn milliseconden. De algemene `wallMs` omvat workerstart en opruimen. `metrics.ms` loopt van vóór openen tot en met de geverifieerde kopie. De afzonderlijke reads registreren `bytes`, `operations`, `firstByteMs` tot terugkeer van het eerste blok, `ioMs` binnen de leesaanroepen en `verifyMs` voor het genereren en vergelijken van de verwachte bytes. De totale leestijd `ms` omvat ook openen en sluiten. Gebruik de wandtijd bij gelijktijdige aanvragen. De som van parallelle bewerkingstijden kan groter zijn.
- Voor interactie telt de wachttijd per configuratiebestand en miniatuur in `samples`. Vergelijk de vier gepaarde ronden. Acht herhaalde reads in één ronde zijn geen acht onafhankelijke browserstarts. `maxLagMs` meet de grootste vertraging boven 20 ms van een timer in de pagina, inclusief setup en migratie. De proef meet geen schermweergave of beelddecodering.
- Alleen bij Linux Chromium verzamelt de runner met CDP proces-ID's en ongeveer elke 20 ms de som van `VmRSS` in bytes. `rss` bevat beginwaarde, waargenomen maximum, laatste waarde en aantal monsters voor de hele rij. Gedeelde pagina's kunnen dubbel tellen, zeer korte pieken kunnen ontbreken en de browser kan geheugen van vorige proeven vasthouden. De meting omvat beide workers en alle procesoverhead. Zij levert geen aan één bestand toe te schrijven RAM-eis. Bij de overige engines is `rss` leeg.
- De dynamische fixturegegevens zijn begrensd per blok. De test bewaart de kleine sessieassets en twee korte headers in RAM. De gegevensgenerator en verifier delen de deterministische bron. Bytecontrole detecteert discrepanties tussen opslag en de verwachte fixture, geen gedeelde specificatiefout in die generator.
