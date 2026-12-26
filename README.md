# Hydra Mesh · File Storage

Eén browser-API voor lokale bestanden en bestanden uit aangemelde modelbibliotheken. De library vereist HTTPS of localhost, werkende OPFS, IndexedDB en Web Locks. **0.2.0 is een interne kandidaat** voor integratie. Het pakket is niet op npm gepubliceerd.

[API en garanties](src/library/README.md) · [Stresstest 0.2](tests/deep.md) · [Testverslag 0.1](tests/library.md) · [Opslagbesluit](DECISIONS.md) · [Publieke benchmark](https://hydra-mesh.github.io/file-storage/)

## Installeren en gebruiken

Bouw met Node 24 vanuit een checkout. De tarball bevat één ESM-bundel met idb, TypeScript-declaraties en documentatie. Voer de laatste opdracht uit vanuit het consumerproject met het juiste pad.

```sh
npm ci
npm pack
npm install /pad/naar/hydra-mesh-file-storage-0.2.0.tgz
```

Gebruik in een browsermodule met een bundler of importmap.

```ts
import { createFileStorage } from "@hydra-mesh/file-storage";

const storage = await createFileStorage({ namespace: "demo" });
try {
  const entry = await storage.save("kaart", new Blob(["Maanvallei"]));
  const file = await storage.get(entry);
  console.log(await file.text());
} finally {
  await storage.close();
}
```

Dezelfde sleutel opnieuw opslaan vervangt de versie. Gebruik `expectedVersion: null` voor uitsluitend aanmaken. Voor onmisbare gegevens blijft een onafhankelijke kopie nodig. De browser of gebruiker kan de volledige lokale opslag wissen.

Voor nieuwe lokale bestanden controleert `await storage.verify(entry)` de volledige inhoud. Gebruik dit vóór verzending van grote modellen. Bij bestanden groter dan 4 MiB met ongewijzigde tijdstempel vermijdt de standaard OPFS-leesroute een volledige scan. Lees de [garanties en beperkingen](src/library/README.md).

## Onderzoek en benchmark

De publieke site draait de experimentele fase 1-adapters in een eigen opslagruimte. De hieronder beschreven snelheden zijn onderzoeksresultaten. De [libraryproeven](tests/library.md) draaien op de afzonderlijke pakketbuild.

[Oorspronkelijk onderzoek](REPORT.md) · [Historische meettabellen](results/TABLES.md)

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
