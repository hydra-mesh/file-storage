> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Echte overdracht met peer-network

[peer.mjs](../../../scripts/peer.mjs) gebruikt de publieke sendFile- en onTransfer-functies in twee afzonderlijke Chromium-processen, met één lokale WebSocket-relay voor signalering en geen externe ICE-servers. [peer.ts](../../../scripts/peer.ts) is de experimentele browserconsumer. De openbare benchmark heeft alleen een lokale producent voor de overdrachtsproef. Deze onafhankelijke integratietest draait buiten de website. Hij verwerkt uitsluitend synthetische testdata.

## Opnieuw uitvoeren

Start in de root van file-storage met Node 22.12 of nieuwer, Git en een lege tijdelijke map als doel voor de extra checkout. Gebruik alleen een checkout waarvoor je toestemming hebt. De opgegeven peer-network-revisie heeft geen algemene herdistributielicentie. De code komt niet in de Pages-bundel.

```sh
npm ci
npx playwright install chromium
work=$(mktemp -d)
git clone https://github.com/hydra-mesh/peer-network.git "$work/peer"
git -C "$work/peer" checkout --detach 417eb567d9d34809d522dd0add0045004a953e23
npm ci --prefix "$work/peer"
curl -fLsS 'https://raw.githubusercontent.com/hydra-mesh/benchmark-data/805d613e7e497877f7a71b7d07328904c1ea8410/data/peer-frames/1.0.0/k1-4096-0.bin' -o "$work/frame.bin"
node scripts/peer.mjs "$work/peer" "$work/frame.bin" "$work/result.json"
```

De runner controleert de Git-revisie en SHA-256 van het [4 096-bytevoorbeeld uit peer-frames 1.0.0](https://github.com/hydra-mesh/benchmark-data/blob/805d613e7e497877f7a71b7d07328904c1ea8410/data/peer-frames/1.0.0/manifest.json) vóór uitvoering. De fixture bestaat uit herhalingen van dit blok. Tel bij iedere byte het bloknummer op modulo 256. De zender genereert alleen het opgevraagde bereik. De ontvanger controleert na sluiten elke opgeslagen byte in vensters van maximaal 256 KiB. Voor elke poging is er een nieuw OPFS-bestand, zonder volledige JS-buffer. De bestanden blijven in een testmap in de tijdelijke context en worden na de reeks verwijderd. De eerste fout beëindigt de run met een niet-nulstatus.

## Beoordeling

1. Eén opwarming van 1 MiB. Daarna drie rondes met elk 4 194 957 bytes per overdracht. Wissel de volgorde van normaal, trage bron en trage sink. De vertraging is 12 ms per read respectievelijk write. Controleer de laatste korte write en elke offset. De sink mag slechts één actieve write tegelijk hebben en maximaal 262 144 payloadbytes tegelijk aan writer.write aanbieden.
2. Annuleer via AbortController na 1 048 576 bevestigde bytes. Simuleer in een andere poging een falende bronread op dezelfde positie. Vereis beide keren transfer-interrupted, geen gepubliceerde versie en een intact prefix. Dit zijn gecontroleerde onderbrekingen, geen wegvallende radioverbinding.
3. Hervat na elk van de storingen. De ontvanger schrijft het prefix uit de eerder gecontroleerde File over naar de nieuwe tijdelijke generatie en geeft dezelfde prefix via de netwerkinterface op. Beide kanten lezen het prefix opnieuw. Controleer de eerste bevestiging, de nieuw door de sink geaccepteerde bytes, het volledige bestand en de eindbevestiging. Publicatie betekent hier de vlag in de testconsumer na de bytecontrole. De proef test geen persistente index of peer-authenticatiebeleid.

**Interpretatie.** totalMs loopt bij de zender van vóór sendFile tot resolve of reject en omvat bij succes het wachten op de eindcontrole. Bij een onderbreking kan de ontvanger nog bezig zijn met afronden wanneer de zender stopt. De runner wacht daarna expliciet op de sink. generateMs en verifyMs zijn lokale deelmetingen. writeMs meet wachten op de writer zonder de opgelegde timer. closeMs en het kopiëren van het prefix staan apart. De netwerklaag doet eigen verificatie. incomingBytes meet aan de sink, exclusief protocolheaders en eventuele hertransmissies.

rssBase en rssPeak zijn op Linux sommen van VmRSS voor de door CDP gerapporteerde processen van de ontvangende browser. Samples ongeveer iedere 100 ms en bij afronding. Gedeelde pagina’s kunnen dubbel tellen en korte pieken kunnen ontbreken. Dit is geen meting van uitsluitend payload of vrije RAM. peakWriteBytes telt alleen byteviews in de actieve callback en sluit wachtrijen in WebRTC, de browser en het besturingssysteem uit. Beide processen delen één machine. Gebruik deze looptijden niet om fysieke netwerkdoorvoer te voorspellen.

## Verbinding en eerste fout

De [eerste run](../../../results/peer-initial.json) liep na 30 s vast bij het wachten op de verbinding. Er waren nog geen bestandsbytes verzonden. Een gerichte diagnose wees op `ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS` bij openen van de lokale WebSocket. De test gebruikte een door Playwright nagebootst HTTP-antwoord. Aanpassingen aan alleen de ICE-kandidaten losten de fout niet op. De runner serveert nu de pagina en de twee JS-modules vanaf een echte loopback-HTTP-server op een vrije poort. De gewone browserinstellingen blijven intact. De WebSocket-relay is eveneens alleen op loopback bereikbaar. [De nieuwe meting](../../../results/peer.json) vermeldt de hashes van de gebundelde code en de gestarte Chromium-versie.

## Gemeten overdracht op Linux

**PASS** op revisie `02bb3f6`. Chromium 161.0.8219.4 op de gedeelde AMD EPYC-VM voltooide 14 controles, inclusief één opwarming en twee verwachte onderbrekingen. Alle negen volledige overdrachten na opwarming van 4 194 957 bytes hadden 17 schrijfacties. Er was steeds hoogstens één actieve sink-write met maximaal 262 144 bytes. Zowel de vertraagde bron als de vertraagde ontvanger remde de overdracht.

| Variant | Mediaan totaal in ms | Min–max in ms | Mediaan wachten op writer.write in ms | Mediaan controle in ms |
| --- | ---: | ---: | ---: | ---: |
| Normaal | 275,2 | 212,6–322,5 | 36,5 | 26,2 |
| Trage bron | 550,1 | 421,7–933,6 | 74,7 | 32,4 |
| Trage ontvanger | 509,8 | 421,9–544,3 | 67,2 | 24,9 |

De som van de gemeten RSS van de ontvangende browser bereikte over de hele reeks maximaal 473,1 MiB. Bij de negen volledige overdrachten lag de hoogste waarneming per poging 4,9–19,3 MiB boven de bijbehorende beginwaarde. Deze variatie laat zien waarom de zichtbare blokgrens onvoldoende is als procesbudget. Met drie metingen per variant is de spreiding informatiever dan een p99.

Annulering en de geforceerde bronfout stopten beide na exact 1 048 576 bytes zonder publicatie. In beide vervolgproeven bevestigde de ontvanger eerst dat prefix en accepteerde hij nog 3 146 381 bytes in 13 writes. De hele versie werd daarna geverifieerd. Hervatten duurde respectievelijk 627,8 en 199,6 ms. De besparing in netwerkpayload staat vast, een kortere totale looptijd niet.
