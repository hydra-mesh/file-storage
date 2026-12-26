# Onderzoek naar lokale bestandsopslag

**Eerste selectie.** Gebruik voor de proef twee rechtstreekse OPFS-paden, een blokindeling in IndexedDB met en zonder `idb`, de Cache API voor complete responses en RAM als bovengrens voor dezelfde blokindeling. Toets afzonderlijk of een generatiewijzer in IndexedDB een onderbroken OPFS-vervanging kan opvangen. De kosten van een transactie per blok horen bij de gekozen proefopzet. Ze zijn geen ondergrens voor IndexedDB.

| Vraag | Onderbouwing |
| --- | --- |
| Waarop kunnen we per browser rekenen? | [API’s, compatibiliteitsgegevens en quota](browser.md) |
| Wat levert een bestaande library op? | [Broninspectie, bundelgroottes, rechten en onderhoud](libraries.md) |
| Welke consumer heeft welk toegangspad nodig? | [Hydra-revisies, externe projecten en integratievoorstel](integration.md) |
| Hoe kiezen we tussen cachen en verplaatsen? | [Werkset, algoritmen en beslisproef](cache.md) |
| Wat kan er misgaan? | [Eerdere fouten en afgeleide proeven](risks.md) |

Dit zijn **brongegevens en hypothesen**. Versienummers van browsers komen uit compatibiliteitsdocumentatie. Cijfers uit andere projecten blijven bij hun oorspronkelijke opstelling. Gebruik de [eigen resultaten](../results/) voor uitspraken over de gemeten machine. `PASS` vereist dat de concrete proef is uitgevoerd en het vooraf gekozen criterium haalt. Een werkende API of een gesloten melding volstaat daarvoor niet.

De [opdracht voor library-review](https://github.com/hydra-mesh/prompts/blob/d5e3438c6100887470a2d4c51dbc92859900eade/library-review/README.md) stuurt de keuze van risico’s. Voor fase 1 zijn de gebouwde benchmark en zijn worker de consumer. De productiebibliotheek en haar npm-contract wachten op het architectuurbesluit.
