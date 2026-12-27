> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Browserprofielen, workers en terugnavigatie

[De proef](../../../scripts/matrix-library.mjs) serveert de gebouwde ESM-library via een tijdelijke HTTP-server op 127.0.0.1. Iedere rij krijgt een eigen leeg browserprofiel en synthetische gegevens. Een persistent profiel heeft een tijdelijke profielmap, een vluchtig profiel gebruikt een nieuwe Playwright-context. Beide worden na de rij gesloten. De proef doet geen uitspraak over privévensters van andere browsers.

## Uitvoeren

Voer dit uit op Linux met Node 24, vanaf de projectroot. Installeer bij Playwright ook de volledige Chromium-browser voor de speciale terugkeerproef.

```sh
npm ci
npm run build:lib
npx playwright install --with-deps chromium firefox webkit
node scripts/matrix-library.mjs results/matrix-library.local
```

Het argument is het uitvoerbestand en wordt overschreven. De JSON bevat de Git-revisie bij aanvang, SHA-256 van de bundel, browserversies en waarnemingen. De runner probeert ook Chromium, Chrome en Edge als hun uitvoerbare bestanden in `/usr/bin` aanwezig zijn. Een onverwachte fout, verkeerde inhoud of timeout van 45 seconden voor het scenario geeft een niet-nul exitcode. Alleen bij een vluchtig WebKit-profiel mag de native OPFS-root ontbreken en de library gericht weigeren. Dat telt als **BLOCKED**.

## Wat moet kloppen?

1. Bewaar 262.144 bytes in IndexedDB en 262.145 bytes in OPFS. Open een aparte moduleworker. Zet na laden van de scripts de browser offline en controleer `navigator.onLine`.
2. Laat de worker de OPFS-inhoud helemaal lezen, een deelbuffer met uitsluitend 12, 34 en 56 als stream opslaan en sluiten. Open opnieuw, begin het grote bestand te vervangen en laat de bron na het eerste blok wachten. De pagina moet de oude versie nog lezen en precies de drie bytes uit de deelbuffer zien.
3. Beëindig de worker zonder de vervanging af te ronden. De pagina moet offline een voorwaardelijke vervanging met de oude versie kunnen publiceren en teruglezen. Dit test lokaal gebruik na laden. Het opstarten van een webapp zonder netwerk valt buiten de proef.
4. Ga weer online en navigeer door zonder de eerste instantie te sluiten. Vervang op de tweede pagina het bestand nogmaals. Ga terug en lees alle drie bestanden, inclusief de nieuwste versie. Bij `pageshow.persisted` gebruiken we de oorspronkelijke open instantie. Bij een gewone navigatie maken we een nieuwe. Herlaad vervolgens en controleer de bytes opnieuw. Verwijder alles en controleer de catalogus én de fysieke OPFS-map.
5. Playwright schakelt de back-forward cache doorgaans uit. De rij `desktop-bfcache` start de volledige Chromium met de uitschakelvlag weggelaten. Alleen `bfcache: true` in het resultaat bewijst dat de browser werkelijk uit die cache terugkwam. De overige rijen toetsen ook terugnavigatie, ongeacht de keuze van de browser.

## Resultaten op Linux

[Gemeten op 97ce1bb](../../../results/matrix-library.json) met dezelfde bundel als de herstelproef. **11 geslaagd, 2 geblokkeerd, 0 mislukt.** De speciale Chromium-rij gaf `bfcache: true` en de oude instantie las de nieuwe versie. De andere geslaagde rijen kwamen via een gewone navigatie terug.

| Browser en omgeving | Persistent | Vluchtig |
| --- | --- | --- |
| Playwright Chromium 161.0.8219.4 | PASS, inclusief aparte terugkeerproef | PASS |
| Playwright Firefox 162.0.1 | PASS | PASS |
| Playwright WebKit 27.2 | PASS | BLOCKED |
| Chromium met Pixel 8-profiel, 412 CSS-pixels | PASS | PASS |
| WebKit met iPhone 16-profiel, 393 CSS-pixels | PASS | BLOCKED |
| Geïnstalleerde Debian Chromium 156.0.8078.79 | PASS | PASS |

In de twee geblokkeerde rijen gaf `navigator.storage.getDirectory()` al `UnknownError`. De library meldde `IO`. Verdere lees- en schrijfproeven waren daar onmogelijk. De mobiele profielen bootsen browserinstellingen na op Linux. In de iPhone-rij meldde de engine zelfs nul aanraakpunten. Dit is geen bewijs voor Android, iOS of echte Safari. Deze machine had geen geïnstalleerde Chrome, Edge of zelfstandige Firefox, geen gekoppeld Android-apparaat, geen Android SDK, adb of emulator en geen toegang tot /dev/kvm. Gebruik de afzonderlijke platformproeven voor leverancierversies.
