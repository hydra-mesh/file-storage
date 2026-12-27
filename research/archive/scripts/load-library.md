> Historical record in Dutch. Paths in commands refer to the original checkout. See the [current guide](../../../README.md).

# Belasting van de gebouwde library

Voer dit uit op een verder rustige machine, vanuit de repository met Node 24. Voor de korte controle vervang je 300 door 6. Het tweede argument geeft het uitvoerbestand aan en wordt overschreven.

```sh
npm ci
npx playwright install --with-deps chromium
npm run build
node scripts/load-library.mjs 300 results/local-library-load.local
```

[De proef](../../../scripts/load-library.mjs) opent een leeg persistent Chromium-profiel. Playwright levert de gebouwde ESM-bundel op localhost. Alle bestanden zijn synthetisch. Elke cyclus schrijft een unieke sleutel, opent de Blob, controleert alle bytes en verwijdert de sleutel. De invoer wisselt tussen 32 KiB en 256 KiB plus één byte. Bij de standaardinstelling raakt iedere golf beide opslagroutes.

## Vooraf gekozen belasting en criteria

| Fase | Aanbod | Controle |
| --- | --- | --- |
| Opwarmen en basis | 2 tegelijk, 1 s en 3 s | Meet de referentie na opwarming |
| Piek | Eén golf van 20 | Alle 20 moeten correct voltooien |
| Herstel | 2 tegelijk, maximaal vijf vensters van 1 s | Eerste venster met p95 hoogstens tweemaal de basis en minstens de helft van de basisdoorvoer |
| Stress | 4, 8, 16, 32, 64 tegelijk, minstens 1 s per stap | Stop ophogen bij p95 vanaf 1 s of na 64. Dit is een testgrens, geen bewezen capaciteit |
| Duur | 2 tegelijk, zes vensters van elk een zesde van de ingestelde 6–3600 s | Vergelijk tijd, doorvoer en resources aan begin, midden en einde |
| Herstart | Annuleren, nieuwe cyclus, sluiten, opnieuw laden, 1 s met 2 tegelijk, opnieuw annuleren en sluiten | Lege catalogus, geen OPFS-bestanden, workers of Web Locks na sluiten |

Een volgende golf start pas als de hele vorige klaar is. `width` is de maximale gelijktijdige vraag bij de aanroeper. Er is geen meting van de interne browserwachtrij. `pending` en `held` tellen wachtende en bezette Web Locks tussen vensters. Beide moeten nul zijn. Het script stopt bij de eerste fout, een onjuiste byte, achtergebleven registratie of een venster dat meer dan 30 s uitloopt. De fout en voltooide vensters komen in het JSON-rapport. Annulering gebruikt een al afgebroken signaal. De herstart herlaadt de pagina in hetzelfde profiel.

De doorvoer telt volledige cycli per seconde inclusief invoergeneratie. De tijden per cyclus in ms beginnen bij opslaan en omvatten ook het vergelijken. p50 en p95 gebruiken de dichtstbijzijnde hogere rang. De laatste golf wordt afgemaakt. `recoveryMs` is de som van voltooide herstelvensters tot en met het eerste goede venster. Een geslaagde proef zegt alleen dat de harde controles slaagden. Beoordeel trends apart.

Buiten elk meetvenster vraagt de proef V8 om garbage collection en meet daarna de gebruikte JS-heap en externe opslag voor buffers in bytes, de listeners en het aantal workers van de pagina. Dit meet geen proces-RSS, piekgeheugen of autonome opruiming zonder geforceerde collectie. Vergelijk metingen tussen vensters van dezelfde proef.
