> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Beschadiging van catalogus, hersteljournaal en inhoud

De [runner](../../../scripts/corrupt-library.mjs) gebruikt het gebouwde pakket en injecteert afwijkingen van buitenaf. Iedere engine draait in een apart tijdelijk browserprofiel, iedere proef in een eigen namespace. Playwright onderschept alle verzoeken van de testpagina. De fixture bestaat uit synthetische bytes. Gebruik dit uitsluitend in die wegwerpprofielen.

Voer na `npm ci` de volgende opdrachten uit vanaf de projectroot. De installatie van browserafhankelijkheden kan beheerdersrechten vragen.

```sh
npx playwright install --with-deps chromium firefox webkit
npm run build:lib
node scripts/corrupt-library.mjs > results/corrupt.local
```

Geef desgewenst als enige argument `chromium`, `firefox`, `webkit` of een kommalijst op. De runner rapporteert revisie, bundelhash, versies en afzonderlijke uitkomsten. Een afwijking of onbehandelde paginafout geeft een niet-nul exitcode.

## Controles per proef

De runner maakt A en B in OPFS en C in IndexedDB met elk 64 uniforme, per sleutel verschillende bytes. De controles lezen via de publieke API. Na de verstoring moet B nog alle oorspronkelijke bytes bevatten en een vervanging onder de oorspronkelijke versievoorwaarde accepteren. De nieuwe bytes worden opnieuw gelezen. Bij een dubbele verwijzing herstelt de runner eerst de oorspronkelijke catalogusrij van A. Hij herstelt nooit de inhoud of verwijzing van B.

| Risico | Aantal | Criterium |
|---|---:|---|
| A verwijst naar versie B, met en zonder integriteitsmetadata | 6 | IndexedDB weigert de dubbele verwijzing of de library weigert lezen, vervangen en verwijderen met `CORRUPT`. De fysieke versie van B blijft intact |
| Geldige oude rij zonder integriteitsmetadata, en drie varianten met een beschadigd integriteitsveld | 4 | De oude versie blijft leesbaar en meldt bij expliciete controle `UNSUPPORTED`. Ongeldige aanwezige metadata geeft `CORRUPT` |
| Verkeerde journaalsleutel of eigenaar, ontbrekende indexrij, correct achtergelaten generatie | 7 | Alleen de correct geregistreerde, ongebruikte generatie wordt opgeruimd. Een ongeldige regel kan een andere sleutel niet verwijderen en verhindert heropenen niet. Dubbel herstel slaagt |
| Catalogus met afwijkend veld, null, getal of incompleet object | 8 | `get` en `list` melden `CORRUPT`. De gezonde sleutel B werkt nog |
| Bytes en fysiek type in beide opslagvormen | 8 | Ontbrekende, ingekorte en verkeerd getypeerde inhoud geeft `CORRUPT`. Een volledige vervanging van gelijke lengte wordt bij IndexedDB direct en bij OPFS uiterlijk via `verify` gedetecteerd |
| Veranderde laatste byte in 4 MiB plus 17 bytes | 1 | Eerst slaagt verificatie. Daarna houdt de proef de zichtbare wijzigingstijd gelijk via een tijdelijke getter op de testpagina. Expliciete verificatie weigert het gewijzigde bestand |

## Nulmeting

Op Linux met Chromium 161.0.8219.4, Firefox 162.0.1 en Playwright WebKit 27.2 voldeden per engine **8 van 34** gevallen aan de nieuwe criteria op [68d9b8f](https://github.com/hydra-mesh/file-storage/commit/68d9b8f). De bundel met SHA-256-prefix `26f24ac2` was dezelfde als op 6da1120. In alle drie de engines leidde een dubbele verwijzing tot de verkeerde inhoud bij lezen en verlies van B bij verwijderen of vervangen van A. Ook een foutieve journaalregel kon B verwijderen. Beide opslagvormen accepteerden gewijzigde inhoud van gelijke lengte. De oude versie bood nog geen expliciete verificatie. De aantallen beschrijven scenario's en tellen een gedeelde oorzaak dus meerdere malen mee.

Herhaal de nulmeting in een afzonderlijk werkpad van 68d9b8f met een kopie van de huidige runner en een eigen build. Gebruik de volledige set op beide revisies. De proef controleert lokale consistentie. Hij simuleert geen defecte fysieke schijf en biedt geen bescherming tegen scripts die zowel de bytes als alle bijbehorende controles mogen wijzigen.

## Herhaling na herstel

Op dezelfde Linux-VM slaagden **34 van 34** scenario's per engine met bundelprefix `fb85dabd`, zonder onbehandelde paginafouten. Dat is 102 van 102 uitvoeringen. Ook met de gesimuleerde gelijke wijzigingstijd werd de gewijzigde laatste byte in het tweede blok bij expliciete verificatie opgemerkt. De referentiecontrole voor een gezond bestand liep vóór de wijziging. Deze uitkomst toont detectie, geen automatisch herstel van beschadigde bytes.
