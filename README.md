# Hydra Mesh · File Storage

Onderzoek naar lokale bestandsopslag in de browser. **Fase 1**, met werkende experimenten. Geen productie-API.

[Start de benchmark](https://hydra-mesh.github.io/file-storage/) · [Lees het advies](REPORT.md) · [Vergelijk de cijfers](results/TABLES.md)

## Zelf testen

Kies **Snelle controle** en **Start benchmark**. De site test bij het laden de toegang tot OPFS met één byte per route. De suites gebruiken alleen tijdelijke, synthetische bestanden. Er wordt geen meetrapport verzonden. Exporteer JSON en importeer het op een tweede apparaat. Vergelijk dezelfde configuratie en houd het tabblad zichtbaar. Testdata wissen raakt geen andere mappen of caches.

Controleer voor grote bestanden de echte vrije ruimte en pas zo nodig het opslagbudget aan. De opgegeven RAM-raming betreft de proefbuffers, exclusief browserinterne kosten. Kies bij een beperkt apparaat eerst één methode en een klein bestand. Een geblokkeerde methode levert geen snelheidsscore op.

## Ontwikkelen

Gebruik Node 24 en npm. Start in deze map.

```sh
npm ci
npm run dev
```

Open `/file-storage/` op de lokale URL van Vite. De gebouwde site en de worker worden getest op hetzelfde projectsubpad.

```sh
npm run build
npm test
npx playwright install --with-deps chromium firefox webkit
npm run e2e
node scripts/live.mjs
```

## Wegwijzer

- [Technologie, bibliotheken en Hydra-integratie](research/README.md)
- [Adaptercontract en meetmethode](src/core/README.md) en [JS- en TS-voorbeelden](examples/)
- [Herstel, retentie en processtops](src/recovery/README.md)
- [Meetgegevens en herhaalcommando’s](results/README.md) en [testmatrix](tests/README.md)
- [Voorlopige API](API.md), [onafhankelijke toets](research/review.md) en [onderzoekslog](JOURNAL.md)

De site gebruikt [Hydra Brand](https://github.com/hydra-mesh/brand), lokaal geladen lettertypen, Lucide en idb. De notices staan in [public](public/). De modellen en peer-library worden alleen in aparte integratieproeven gebruikt en niet met de site verspreid.

## Vervolgproef voor plaatsing

[Bronnen uit Distributed LLM en Transcription en een gemeten groottegrens voor losse bestanden](research/providers.md) · [Meetreeksen](results/THRESHOLD.md)
