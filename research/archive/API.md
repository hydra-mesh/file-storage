> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../README.md).

> Historisch ontwerp uit fase 1. Zie [het huidige contract](../../src/library/README.md) voor de geïmplementeerde API.

# Voorstel voor een klein publiek contract

**Beslispunt voor de eigenaar.** Dit bestand beschrijft een mogelijk productiecontract. Er bestaat nog geen productie-export of npm-pakket. De uitvoerbare [JS- en TS-voorbeelden](../../examples/) gebruiken de experimentele interface. De [adaptertypen](../../src/core/types.ts) en de [herstelproef](../../src/recovery/) zijn afzonderlijk getest.

## Doel

Een toepassing geeft stabiele logische sleutels en bewaarbeleid door. Een lezer krijgt een onveranderlijke versie. Een schrijver werkt op een nieuwe versie die pas na controle zichtbaar wordt. Gebruik een door de toepassing toegewezen namespace. Laat fysieke namen door de implementatie kiezen. Gebruik nooit een aangeleverde padnaam als OPFS-pad. Een namespace scheidt gegevens binnen één vertrouwde origin. Ieder script van die origin kan de onderliggende API's zelf aanspreken.

```ts
type Bytes = Uint8Array<ArrayBuffer>
type Source = File | Blob | ArrayBuffer | Bytes | ReadableStream<Bytes>
type Retention = {
  kind: "temporary" | "reproducible" | "user" | "protected"
  pinned?: boolean
}
type RequestOptions = { signal?: AbortSignal }
type WriteOptions = RequestOptions & {
  retention: Retention
  size?: number
  expectedVersion?: string | null
  expectedDigest?: string
}
type Entry = { key: string, version: string, size: number, retention: Retention }
type Budget = { memoryBytes: number, persistentBytes: number, cacheBytes?: number }
type Stats = {
  backend: "opfs" | "indexeddb"
  committedBytes: number
  stagingBytes: number
  cacheBytes: number
  estimatedFreeBytes?: number
  reclaimableBytes: number
  persistent?: boolean
}
interface Snapshot {
  entry: Entry
  read(offset: number, length: number, options?: RequestOptions): Promise<Bytes>
  readInto(offset: number, target: Bytes, options?: RequestOptions): Promise<number>
  stream(range?: RequestOptions & { start?: number, end?: number }): ReadableStream<Bytes>
  file?: () => Promise<File>
  close(): Promise<void>
}
interface StorageLabProposal {
  stat(key: string, options?: RequestOptions): Promise<Entry | undefined>
  list(options?: RequestOptions & { prefix?: string }): AsyncIterable<Entry>
  open(key: string, options?: RequestOptions): Promise<Snapshot>
  put(key: string, source: Source, options: WriteOptions): Promise<Entry>
  remove(key: string, options?: RequestOptions & { expectedVersion?: string }): Promise<void>
  retain(key: string, policy: Retention, options?: RequestOptions): Promise<Entry>
  stats(): Promise<Stats>
  evict(options: RequestOptions & { targetBytes: number, allow: string[] }): Promise<number>
  pressure(listener: (state: Stats) => void): () => void
  close(): Promise<void>
}
declare function connect(options: RequestOptions & Budget & {
  namespace: string
  backend?: "opfs" | "indexeddb" | "auto"
}): Promise<StorageLabProposal>
```

## Contract bij succes en uitval

- **Initialisatie.** Test bij een nieuwe namespace zowel de index als een kleine proefschrijf- en leesactie. Bewaar de gekozen opslagmethode in de catalogus. Heropen dezelfde methode. Geef bij tijdelijke uitval een fout met hersteladvies. Stil omschakelen zou een lege verzameling kunnen tonen. Laat de toepassing bewust een vluchtige sessie kiezen als geen persistente opslag werkt.
- **Beschikbaarheid.** Een ontbrekend resultaat van `stat` betekent geen gepubliceerde versie. Een fout tijdens openen is een andere toestand. Maak grote lijsten gepagineerd en documenteer dat opeenvolgende pagina’s verschillende momenten kunnen weerspiegelen. Voeg alleen op aanvraag een controle van lengte of inhoud toe.
- **Lezen.** Gebruik gehele, veilige, niet-negatieve aantallen bytes. Het einde is exclusief. Laat `read` exact de gevraagde lengte teruggeven of falen, inclusief budgetcontrole vóór allocatie. Geef een eigen buffer terug. Laat `readInto` ten hoogste de capaciteit van de bestemming leveren en nul bij EOF. Direct vullen kan intern een extra kopie vergen, bijvoorbeeld bij een workergrens. Gebruik 64-bits waarden bij het parsen van GGUF en controleer vóór conversie naar Number. Beperk streams tot één of twee blokken in vlucht.
- **Levensduur.** De aanroeper sluit een snapshot in `finally`. Houd een leesrecht vast zolang een stream actief is. Annulering geeft dat recht vrij. Een uitgereikte File kan na vrijgave onleesbaar worden. Bied `file()` uitsluitend aan bij een echte snapshot zonder vereiste materiaalvorming van de hele inhoud. Sluiten is idempotent. Nieuwe opdrachten op gesloten objecten falen voorspelbaar.
- **Schrijven.** `put` consumeert een stream met tegendruk. Voor een pushbron volstaan een `TransformStream` en een gelijktijdige `put(readable)`. Wacht op iedere `writer.write`, daarna op `close` en de belofte van `put`. Breek bij falen beide uiteinden af. `expectedVersion: null` betekent alleen aanmaken. Controleer bij publicatie opnieuw de versieverwachting in dezelfde transactie. Bevestig pas na inhoudscontrole en voltooiing van de pointertransactie. Na verlies van het antwoord moet de toepassing de gepubliceerde versie opvragen.
- **Wijzigingen.** Onderzoek `patch(key, offset, source, expectedVersion)` en append als aparte uitbreiding. Het prototype heeft beide in verschillende vormen getest. Gebruik voor de eerste veilige versie een nieuwe generatie en kopieer ongewijzigde delen begrensd. Schrijf nooit zonder herstelpad in de gepubliceerde versie. In-place wijzigingen, een publiek resumable-writerprotocol en deduplicatie zijn afzonderlijke kostenbeslissingen.
- **Fouten.** Voorstel voor stabiele codes met de oorspronkelijke DOMException als oorzaak: `invalid`, `missing`, `conflict`, `unavailable`, `permission`, `quota`, `budget`, `integrity`, `closed`, `cancelled` en `outcome-unknown`. Meld bij quota de benodigde ruimte voor staging en de actuele schatting. Sta bij annulering na de commit geen belofte toe dat de vorige versie actief bleef.
- **Bewaren.** Lege RAM-cache mag zelfstandig worden aangevuld of gewist. Voor persistente inhoud wijst de toepassing kandidaten aan. Controleer direct voor vrijgave alle verwijzingen, pinstatus, lezers en beschermde eigendom opnieuw. Rapporteer werkelijk vrijgekomen bytes. Meld druk na een gewijzigde schatting, dreigende budgetoverschrijding of een opslagfout. Lever een afmeldfunctie. De browser kan een hele origin verwijderen. Ook persistentie vervangt geen back-up.
- **Kosten en planning.** Geef in een optionele adapter versie, aanwezigheid, bytes, reeds aanwezige blokken en gedateerde metingen terug. Laat de scheduler zelf de laadtijd schatten als openkosten plus verwachte bytes gedeeld door recente doorvoer, met onzekerheidsmarge. Vermeld apart eventuele decodering of initialisatietijd. Houd netwerk, AI, sessies en applicatiedata buiten het contract.

## Afhankelijkheden

Gebruik native APIs voor bytes en Web Locks. Injecteer optioneel een capabilityprovider en een klok voor tests. Alleen de kleine indexlaag heeft mogelijk `idb` nodig. Bied geen harde import van Hydra-componenten aan. De [integratienotities](../integration.md) koppelen dit voorstel aan de bestaande consumers.
