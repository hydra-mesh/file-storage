# File Storage 0.2 · browsercontract

Dit pakket gebruikt uitsluitend de eigen map en database `hydra-files-v1-<namespace>` en expliciet aangemelde providers. Een namespace scheidt samenwerkende onderdelen van dezelfde origin. Scripts van dezelfde origin kunnen ook rechtstreeks bij de lokale gegevens. Gebruik uitsluitend vertrouwde providers.

## Openen

```ts
import { createFileStorage, type FileProvider } from "@hydra-mesh/file-storage";

async function openHydra(llm: FileProvider, transcription: FileProvider) {
  const storage = await createFileStorage({
    namespace: "hydra",
    providers: [llm, transcription]
  });
  return storage;
}
```

- Kies een vaste namespace met 1–64 kleine ASCII-letters, cijfers, underscores of koppeltekens. De standaard is `default`. Een andere namespace opent een andere lokale verzameling.
- Een beveiligde context, Web Locks, IndexedDB en OPFS zijn vereist. Bij openen controleert de library een echte OPFS-write. Bij een expliciete quotafout probeert ze bestaande bestanden toegankelijk te houden.
- `thresholdBytes` is standaard 262.144 en instelbaar van 0 tot en met 16 MiB. Een lege Blob mag ook bij 0 naar IndexedDB. De instelling verandert geen bestaande versies.
- Sleutels en ID's zijn exacte, geldige Unicode-strings van 1–1.024 UTF-16-eenheden zonder nultekens. De library gebruikt de sleutel nooit als pad. Alle aantallen zijn bytes.
- Geef bij langlopende acties een `AbortSignal` mee. Annulering werkt tijdens het wachten op een lock en tijdens een stream. Een lopende browser-write mag eerst aflopen. Vanaf de start van de publicatietransactie telt de commit. De library draait een voltooide publicatie niet terug.

## Lokale bestanden

```ts
const entry = await storage.save("notes", new Blob(["v1"], { type: "text/plain" }), {
  expectedVersion: null
});
const second = await storage.save("notes", new Blob(["v2"]), {
  expectedVersion: entry.version
});
const text = await storage.withFile(second, async file => file.text());
await storage.remove("notes", { expectedVersion: second.version });
```

**save(key, source, options)** accepteert Blob, File, Uint8Array met een gewone ArrayBuffer en een leesbare stream van zulke byteblokken. Gebruik objecten uit dezelfde JS-context. De invoer blijft van de aanroeper. Bij een byteweergave maakt de library direct een kopie. Gebruik voor grote invoer een Blob of een stream en geef de stream exclusief af. Verander of hergebruik aangeboden blokken niet terwijl de browser schrijft. Een stream die nog niet aan de beurt is kan bij conflict ongebruikt blijven.

Een kleine volledige waarde gaat naar IndexedDB. Een stream, een waarde boven de grens of een aanvraag met `requiresRandomAccess: true` gaat naar OPFS. Gebruik `size` voor lengtecontrole bij streams. De library leest telkens één blok en wacht op de schrijver. De producent bepaalt de grootte van de blokken en de eigen wachtrij. Bestanden zonder opgegeven MIME-type krijgen een leeg type.

Een bevestigde save levert `key`, `version`, `size`, `type` en `backend`. Bij expliciet vervangen kan de nieuwe versie op een andere backend terechtkomen. Zonder `expectedVersion` wint de laatste geslaagde schrijver. Geef `null` mee om alleen aan te maken of een versie om uitsluitend die versie te vervangen. Bij verloren bevestiging controleer je eerst de catalogus. Automatisch opnieuw schrijven zonder voorwaarde kan een nieuwe versie maken.

**get(key)** opent de lokale versie als Blob. **get(entry)** vereist de specifieke gevonden versie. Een disk-backed Blob kan na verwijderen of vervangen onleesbaar worden. Gebruik **withFile(entry, use, signal)** voor lang lezen, bijvoorbeeld tijdens verzending. Een lokale leeslock blijft behouden tot de callback klaar is. Wacht daarbinnen nooit op een wijziging van diezelfde sleutel of op close. Vermijd cyclische afhankelijkheden tussen callbacks. De provider bewaakt de levensduur van zijn eigen onderdelen.

**remove(key, options)** verwijdert de lokale verwijzing en retourneert false bij afwezigheid. Dezelfde versievoorwaarde geldt als bij save. Verwijderde fysieke versies worden opgeruimd zodra dit lukt. **close()** weigert nieuw werk en wacht op alle lopende acties. Annuleer eerst geblokkeerde bronnen. Providers blijven eigendom van de app.

## Bestanden vinden en delen

**list()** geeft lokale bestanden en de laatste geslaagde externe inventaris per provider. **find({ key, provider })** filtert exact op één of beide velden. Een lokale sleutel en model-ID mogen gelijk zijn. Geef het gevonden object aan get of withFile. Een kale string is altijd lokaal.

```ts
const candidates = await storage.find({ provider: "distributed-llm", key: modelId });
const parts = candidates.filter(part => part.version === selectedVersion);
for (const part of parts) {
  if (part.backend !== "provider") continue;
  await storage.withFile(part, async blob => {
    await room.sendFile({
      name: part.part,
      size: blob.size,
      async read(offset, length) {
        return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
      }
    }, { target });
  });
}
```

Dit fragment veronderstelt dat de app de ontvanger, de volledige versie, de volgorde, de licentie en de bestandsnamen heeft gecontroleerd. Filter bij meerdere versies eerst op één expliciet geselecteerde versie. De onderzochte Peer Network-versie accepteert maximaal 8 GiB per overdracht. Een los verzonden deel is nog geen geïnstalleerd model. De app moet het manifest en de autorisatie regelen.

**FileProvider** heeft een unieke id, `list(signal)` als async iterable van assets en `open(id, version, part, signal)` voor de exacte Blob. Een asset bevat id, version en geordende parts met key, bytes en optioneel digest. Providers garanderen volledigheid, versiecontrole en inhoudsintegriteit. De library controleert lengte. Een digest is alleen metadata. Providers moeten bij fouten afwijzen, signalen respecteren en hun werk begrenzen. Een hangende provider kan initialisatie of verversing ophouden.

**refresh(signal)** vernieuwt de index in het geheugen. Bij een fout blijft de laatst bekende inventaris van die bron behouden. Controleer `storage.unavailable` na openen en na wijzigingen. Na herstart bouwt de app de externe index opnieuw op. Lokaal blijven catalogus en versiegeschiedenis van lopende commits in IndexedDB. Er is geen duurzame duplicatie van de externe modelinhoud.

**importAsset(provider, asset, openPart, signal)** en **removeAsset(provider, id, version, signal)** delegeren aan optionele import- en remove-methoden van de bron en verversen de index. Wacht binnen een provider niet op een volgende inventarisatie van dezelfde instantie. De bron verzorgt verificatie en atomair publiceren van alle delen. Deze repository levert het contract en testproviders. Concrete runtime-integraties vereisen de betreffende repositories.

## Fouten en herstel

Vang `StorageError` op en controleer `code`. De oorspronkelijke fout is waar beschikbaar bereikbaar via `cause`.

| Code | Vervolg |
|---|---|
| INVALID | Controleer opties, sleutel, invoer en lengte |
| UNSUPPORTED | Controleer browser, beveiligde context en providerfunctie |
| NOT_FOUND, CONFLICT | Ververs de inventaris en kies een actuele versie |
| ABORTED, CLOSED | Gebruik een nieuw signaal of open de instantie opnieuw |
| QUOTA | Maak ruimte vrij. Vervangen kan tijdelijk beide versies vereisen |
| CORRUPT | Herstel uit een onafhankelijke bron. Een afwijkende lengte of ontbrekende inhoud is vastgesteld |
| PROVIDER, IO | Inspecteer de oorzaak en controleer de bevestigde versie voor een herhaling |

Elke OPFS-versie krijgt een eigen map. Een journal in IndexedDB markeert een nieuwe map vóór de eerste write. Een strikte transactie publiceert de nieuwe verwijzing, verwijdert de nieuwe journalregel en markeert de oude map voor opruiming. Alleen geregistreerde restanten komen in aanmerking voor verwijderen. Opnieuw openen probeert die opruiming opnieuw, slaat actieve schrijvers over en raakt onbekende mappen niet aan.

Dit protocol coördineert tabs van dezelfde origin met dezelfde versie van deze library. De browser biedt geen gezamenlijke transactie over OPFS en IndexedDB. Een processtop is getest. Stroomverlies, wissen door de gebruiker, verlies van de catalogus en inhoudsschade met dezelfde lengte vereisen aanvullende bescherming of een externe kopie.
