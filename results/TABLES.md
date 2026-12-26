# Vergelijkende meettabellen

Gegenereerd door `node scripts/analyse.mjs`. De JSONL-bestanden bevatten alle samples. Tijden in ms zijn medianen van een volledige proef na opwarming, met generatie en bytevergelijking afgetrokken tenzij anders vermeld. Doorvoer is in decimale MB/s. Bij gelijktijdige taken kunnen generatie en verificatie met opslag overlappen. Nul betekent soms dat de timer onvoldoende onderscheid maakt. Een streep betekent geen waarde.

## Dekking per meetreeks

Aantal meetrijen per status. Eén configuratie kan meerdere rijen per backend bevatten. Een geblokkeerde setup verhindert alle onderliggende metingen. Herhalingen staan per rij in samples.

| Bestand | Configuraties | PASS | FAIL | PARTIAL | BLOCKED | UNSUPPORTED | Losse fouten |
| --- | --- | --- | --- | --- | --- | --- | --- |
| basic | 57 | 869 | 0 | 0 | 6 | 6 | 0 |
| retest | 3 | 28 | 0 | 0 | 0 | 1 | 0 |
| chunk | 7 | 42 | 0 | 0 | 0 | 0 | 0 |
| large | 14 | 34 | 0 | 0 | 6 | 0 | 0 |
| calibration | 18 | 90 | 0 | 0 | 0 | 0 | 0 |
| counts | 4 | 108 | 0 | 0 | 0 | 0 | 0 |
| load | 9 | 36 | 0 | 0 | 0 | 0 | 0 |
| soak | 120 | 240 | 0 | 0 | 0 | 0 | 0 |

## Volledig schrijven

Vijf herhalingen, blokken van 262.144 bytes. Tijden gelden voor het aantal bestanden in de tweede kolom. Lezen omvat openen en sluiten. Schrijven omvat het afronden van de writer of transactie.

| Engine | Aantal | Bytes per bestand | opfs | sync | indexeddb | idb | cache | memory |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | 10 | 100 | 18,14 | 17,64 | 2,84 | 3,28 | 8,86 | 0,03 |
| chromium | 10 | 1.024 | 14,36 | 12,92 | 4,93 | 3,32 | 10,16 | 0,06 |
| chromium | 10 | 4.096 | 15,17 | 12,25 | 5,22 | 4,36 | 9,01 | 0,05 |
| chromium | 10 | 16.384 | 16,49 | 13,43 | 5,05 | 5,94 | 10,59 | 0,1 |
| chromium | 1 | 65.536 | 1,73 | 1,16 | 2,05 | 2,21 | 1,36 | 0,02 |
| chromium | 1 | 262.144 | 1,92 | 1,31 | 2,82 | 2,77 | 1,39 | 0,15 |
| chromium | 1 | 1.048.576 | 4,76 | 3,32 | 8,99 | 8,02 | 3,11 | 0,23 |
| chromium | 1 | 4.194.304 | 16,01 | 2,49 | 37,29 | 34,62 | 10,98 | 0,96 |
| chromium | 1 | 16.777.216 | 177,51 | 7,56 | 158,12 | 151,11 | 40,86 | 4,36 |
| firefox | 10 | 100 | 80,3 | 43,96 | 3,34 | 3,42 | 16,48 | 0,34 |
| firefox | 10 | 1.024 | 80,5 | 52,48 | 3,36 | 3,32 | 14,18 | 0,38 |
| firefox | 10 | 4.096 | 84,72 | 48,74 | 4,22 | 6,44 | 17,54 | 0,18 |
| firefox | 10 | 16.384 | 73,32 | 34,04 | 5,2 | 6,76 | 21,32 | 1,08 |
| firefox | 1 | 65.536 | 7,18 | 4,36 | 0,74 | 0,76 | 1,58 | 0,06 |
| firefox | 1 | 262.144 | 6,22 | 6,46 | 1,4 | 1,24 | 3,6 | 0,16 |
| firefox | 1 | 1.048.576 | 9,52 | 5,14 | 3,72 | 4,5 | 8,2 | 1,76 |
| firefox | 1 | 4.194.304 | 24,5 | 10,92 | 24,48 | 35,06 | 26,94 | 2,04 |
| firefox | 1 | 16.777.216 | 42,5 | 21,56 | 236,16 | 153,04 | 101,58 | 4,22 |
| webkit | 10 | 100 | 8,74 | 8,84 | 10,72 | 8,86 | 10,12 | 0,06 |
| webkit | 10 | 1.024 | 11,7 | 8,96 | 9,82 | 12,34 | 9,68 | 0,14 |
| webkit | 10 | 4.096 | 15,16 | 10,02 | 13,12 | 16,08 | 15,82 | 0,1 |
| webkit | 10 | 16.384 | 10,78 | 11 | 14,88 | 13,72 | 19,62 | 0,26 |
| webkit | 1 | 65.536 | 2,1 | 1,2 | 1,54 | 2,18 | 2,36 | 0,1 |
| webkit | 1 | 262.144 | 3,96 | 2,02 | 5,42 | 5,34 | 4,56 | 0,1 |
| webkit | 1 | 1.048.576 | 5,22 | 3,52 | 11,16 | 13,8 | 15,6 | 0,38 |
| webkit | 1 | 4.194.304 | 24,44 | 4,08 | 67,62 | 64,26 | 59,6 | 0,72 |
| webkit | 1 | 16.777.216 | 111,5 | 12,68 | 247,68 | 193,2 | 251,24 | 2,62 |

## Volledig lezen

Vijf herhalingen, blokken van 262.144 bytes. Tijden gelden voor het aantal bestanden in de tweede kolom. Lezen omvat openen en sluiten. Schrijven omvat het afronden van de writer of transactie.

| Engine | Aantal | Bytes per bestand | opfs | sync | indexeddb | idb | cache | memory |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | 10 | 100 | 9,18 | 5,77 | 1,57 | 1,77 | 4,54 | 0,03 |
| chromium | 10 | 1.024 | 5,86 | 4,93 | 1,55 | 1,97 | 4,85 | 0,03 |
| chromium | 10 | 4.096 | 5,5 | 5,64 | 1,99 | 2,08 | 11,46 | 0,06 |
| chromium | 10 | 16.384 | 9,32 | 7,73 | 2,56 | 2,5 | 3,74 | 0,03 |
| chromium | 1 | 65.536 | 0,88 | 0,5 | 0,5 | 0,45 | 0,45 | 0 |
| chromium | 1 | 262.144 | 0,81 | 0,76 | 1,18 | 0,89 | 0,76 | 0,03 |
| chromium | 1 | 1.048.576 | 3,82 | 1,03 | 5,12 | 2,67 | 2,77 | 0,02 |
| chromium | 1 | 4.194.304 | 12,39 | 0,99 | 11,71 | 11,78 | 12,01 | 0,04 |
| chromium | 1 | 16.777.216 | 43,96 | 2,26 | 58,05 | 59,07 | 41,48 | 0,21 |
| firefox | 10 | 100 | 6,98 | 34,72 | 2,68 | 3,24 | 5,24 | 0,22 |
| firefox | 10 | 1.024 | 6,88 | 35,48 | 2,38 | 2,52 | 5,08 | 0,2 |
| firefox | 10 | 4.096 | 6,24 | 39,72 | 3,02 | 3,46 | 5,34 | 0,24 |
| firefox | 10 | 16.384 | 5,84 | 31,9 | 3,84 | 4,62 | 7,7 | 0,38 |
| firefox | 1 | 65.536 | 0,7 | 4,82 | 0,38 | 0,52 | 1,16 | 0,04 |
| firefox | 1 | 262.144 | 0,98 | 3,88 | 0,72 | 0,76 | 1,9 | 0,06 |
| firefox | 1 | 1.048.576 | 4,7 | 4,12 | 2,2 | 4,84 | 10,28 | 0,14 |
| firefox | 1 | 4.194.304 | 26,86 | 5,9 | 11,82 | 9,96 | 27,36 | 0,32 |
| firefox | 1 | 16.777.216 | 50,96 | 12,52 | 92,26 | 66,16 | 76,9 | 0,88 |
| webkit | 10 | 100 | 9,46 | 2,86 | 3,7 | 3,9 | 7,72 | 0,02 |
| webkit | 10 | 1.024 | 13,1 | 2,88 | 5,42 | 4,66 | 6,78 | 0,06 |
| webkit | 10 | 4.096 | 16,78 | 3,36 | 5,18 | 7,78 | 10,72 | 0,02 |
| webkit | 10 | 16.384 | 17,36 | 7,18 | 7,5 | 7,72 | 9,24 | 0,08 |
| webkit | 1 | 65.536 | 1,88 | 0,4 | 1,22 | 1,32 | 2,22 | 0,02 |
| webkit | 1 | 262.144 | 2,48 | 1,92 | 2,02 | 3,1 | 3,04 | 0,04 |
| webkit | 1 | 1.048.576 | 9,14 | 1,22 | 4,36 | 4,2 | 9,58 | 0,1 |
| webkit | 1 | 4.194.304 | 20,68 | 0,94 | 16,52 | 25,58 | 48,52 | 0,18 |
| webkit | 1 | 16.777.216 | 69,18 | 2,16 | 64,18 | 64,48 | 142,4 | 1,04 |

## Spreiding en tijd tot eerste blok

Eén bestand van 16 MiB, vijf metingen per engine en methode. P95 en p99 zijn hier beide het maximum. Wandtijd bevat verificatie. Eerste blok loopt vanaf de start van de proef tot de eerste te controleren bytes.

| Engine | Methode | p50 | p95 | p99 | Eerste blok | Wandtijd |
| --- | --- | --- | --- | --- | --- | --- |
| chromium | opfs | 43,96 | 125,01 | 125,01 | 1,27 | 64,41 |
| chromium | sync | 2,26 | 3,64 | 3,64 | 0,9 | 20,11 |
| chromium | indexeddb | 58,05 | 195,58 | 195,58 | 1,64 | 87,03 |
| chromium | idb | 59,07 | 134,47 | 134,47 | 1,09 | 89,93 |
| chromium | cache | 41,48 | 50,04 | 50,04 | 1,4 | 71,07 |
| chromium | memory | 0,21 | 3,93 | 3,93 | 0,05 | 28,65 |
| firefox | opfs | 50,96 | 79,02 | 79,02 | 1,36 | 68,06 |
| firefox | sync | 12,52 | 18,22 | 18,22 | 3,22 | 28,94 |
| firefox | indexeddb | 92,26 | 148,24 | 148,24 | 2,08 | 112,38 |
| firefox | idb | 66,16 | 89,16 | 89,16 | 1,18 | 83,2 |
| firefox | cache | 76,9 | 85,06 | 85,06 | 41,88 | 92,64 |
| firefox | memory | 0,88 | 10,22 | 10,22 | 0,12 | 17,34 |
| webkit | opfs | 69,18 | 95,04 | 95,04 | 1,82 | 90,62 |
| webkit | sync | 2,16 | 4,72 | 4,72 | 0,82 | 19,54 |
| webkit | indexeddb | 64,18 | 89 | 89 | 1,14 | 81,66 |
| webkit | idb | 64,48 | 96,16 | 96,16 | 1,54 | 82,96 |
| webkit | cache | 142,4 | 159,94 | 159,94 | 88,3 | 163,04 |
| webkit | memory | 1,04 | 1,74 | 1,74 | 0,86 | 17,4 |

## Willekeurige toegang

35 bereikaanvragen inclusief kop en staart van één bestand van 16 MiB, maximaal 4.096 bytes per aanvraag, zeven herhalingen. Eén open per reeks. Elke nieuwe rij met het label hertest komt uit een apart profiel.

| Engine | opfs | sync | indexeddb | idb | cache | memory |
| --- | --- | --- | --- | --- | --- | --- |
| chromium | 13,38 | 0,65 | 22,92 | 24,2 | 9,19 | 0,07 |
| firefox | 5,18 | 4,78 | 37,16 | 58,04 | 48,02 | 0,42 |
| webkit | BLOCKED | 0,5 | BLOCKED | 33,12 | 104,66 | 0,08 |
| Hertest webkit | 22,54 | 0,5 | 32,08 | 28,58 | 169,78 | 0,12 |

## Blokgrootte en doorvoer

Chromium, 16 MiB, drie herhalingen. De waarden zijn warme API-doorvoer. Ze omvatten ook het effect van het aantal transacties en browseroproepen.

| Blok in bytes | Operatie | opfs | sync | indexeddb |
| --- | --- | --- | --- | --- |
| 4.096 | write | 10,75 | 399,46 | 15,27 |
| 4.096 | read | 13,75 | 1.997,29 | 43,7 |
| 16.384 | write | 39,29 | 906,88 | 51,29 |
| 16.384 | read | 53,64 | 4.301,85 | 132,84 |
| 65.536 | write | 167,6 | 2.097,15 | 52,92 |
| 65.536 | read | 185,79 | 8.830,11 | 196,68 |
| 262.144 | write | 315,36 | 1.310,72 | 153,78 |
| 262.144 | read | 371,18 | 7.294,44 | 425,82 |
| 1.048.576 | write | 513,06 | 1.804 | 303,39 |
| 1.048.576 | read | 555,54 | 5.991,86 | 555,54 |
| 4.194.304 | write | 592,83 | 2.467,24 | 277,77 |
| 4.194.304 | read | 436,91 | 4.660,34 | 597,05 |
| 16.777.216 | write | 529,25 | 2.362,99 | 431,29 |
| 16.777.216 | read | 1.261,44 | 1.784,81 | 1.133,6 |

## Grote bestanden

Chromium, blokken van 4 MiB. Bij schrijven komt de nacontrole boven op de wandtijd. De aparte grensproef met een enkele versie staat in boundary.jsonl.

| Bytes | Methode | Operatie | n | Mediaan | MB/s | Wand + nacontrole | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 67.108.864 | opfs | write | 3 | 142,5 | 470,94 | 311,1 | PASS |
| 67.108.864 | opfs | read | 3 | 57,8 | 1.161,05 | 120,4 | PASS |
| 67.108.864 | sync | write | 3 | 27,5 | 2.440,32 | 129,6 | PASS |
| 67.108.864 | sync | read | 3 | 4,9 | 13.695,69 | 75,3 | PASS |
| 67.108.864 | indexeddb | write | 3 | 157,5 | 426,09 | 340,4 | PASS |
| 67.108.864 | indexeddb | read | 3 | 73 | 919,3 | 140,5 | PASS |
| 134.217.728 | indexeddb | write | 3 | 379,1 | 354,04 | 790,9 | PASS |
| 134.217.728 | indexeddb | read | 3 | 157,1 | 854,35 | 288,9 | PASS |
| 134.217.728 | sync | write | 3 | 54,6 | 2.458,2 | 246,8 | PASS |
| 134.217.728 | sync | read | 3 | 9,1 | 14.749,2 | 132,9 | PASS |
| 134.217.728 | opfs | write | 3 | 261,5 | 513,26 | 572,7 | PASS |
| 134.217.728 | opfs | read | 3 | 174,6 | 768,72 | 304,6 | PASS |
| 268.435.456 | opfs | write | 3 | 550 | 488,06 | 1.156,7 | PASS |
| 268.435.456 | opfs | read | 3 | 236,1 | 1.136,96 | 480 | PASS |
| 268.435.456 | sync | write | 3 | 107,8 | 2.490,12 | 511,7 | PASS |
| 268.435.456 | sync | read | 3 | 12,5 | 21.474,84 | 266,8 | PASS |
| 268.435.456 | indexeddb | write | 3 | 917,6 | 292,54 | 1.709,1 | PASS |
| 268.435.456 | indexeddb | read | 3 | 350,8 | 765,21 | 604,4 | PASS |
| 536.870.912 | indexeddb | write | 3 | 1.615,3 | 332,37 | 2.975,5 | PASS |
| 536.870.912 | indexeddb | read | 3 | 1.085,4 | 494,63 | 1.926,3 | PASS |
| 536.870.912 | sync | write | 3 | 222 | 2.418,34 | 1.215,9 | PASS |
| 536.870.912 | sync | read | 3 | 40,6 | 13.223,42 | 606,1 | PASS |
| 536.870.912 | opfs | write | 3 | 1.205,8 | 445,24 | 2.760,7 | PASS |
| 536.870.912 | opfs | read | 3 | 1.141,4 | 470,36 | 2.217,3 | PASS |
| 1.073.741.824 | opfs | write | 2 | 2.920,6 | 367,77 | 5.858,4 | PASS |
| 1.073.741.824 | opfs | read | 2 | 1.576,25 | 688,88 | 3.319,8 | PASS |
| 1.073.741.824 | sync | write | 2 | 493,6 | 2.178,26 | 2.889,3 | PASS |
| 1.073.741.824 | sync | read | 2 | 172,25 | 6.277,19 | 1.983,3 | PASS |
| 1.073.741.824 | indexeddb | write | 2 | 4.377,75 | 246,63 | 8.250,5 | PASS |
| 1.073.741.824 | indexeddb | read | 2 | 1.728,05 | 644,68 | 3.573,65 | PASS |
| 1.073.745.921 | sync | random ranges | 3 | 1,4 | 99,47 | 1,9 | PASS |
| 2.147.483.648 | sync | write | 2 | 1.021,8 | 2.113,83 | 5.006,55 | PASS |
| 2.147.483.648 | sync | read | 2 | 435,2 | 4.942,65 | 4.516,1 | PASS |
| 2.147.487.745 | sync | random ranges | 3 | 1,6 | 102,4 | 3,3 | PASS |
| 4.294.967.296 | sync | setup | 0 | – | – | – | BLOCKED |
| 4.294.971.393 | sync | setup | 0 | – | – | – | BLOCKED |
| 8.589.934.592 | sync | setup | 0 | – | – | – | BLOCKED |
| 8.589.938.689 | sync | setup | 0 | – | – | – | BLOCKED |
| 17.179.869.184 | sync | setup | 0 | – | – | – | BLOCKED |
| 17.179.873.281 | sync | setup | 0 | – | – | – | BLOCKED |

## Bestandsbeheer

Chromium, 100 bytes per bestand. Eén meetronde bij 1.000 en 10.000 bestanden. Verplaatsen gebeurt via kopiëren en verwijderen. Individuele deletes zijn geen gezamenlijke transactie.

| Aantal | n | Methode | Maken | Lijst | Metadata | Kopie van één | Verplaats één | Alles verwijderen |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 3 | opfs | 18 | 0,4 | 2,2 | 2,3 | 2,2 | 2,6 |
| 10 | 3 | sync | 20,5 | 0,5 | 5,7 | 4,1 | 2,6 | 4,5 |
| 10 | 3 | indexeddb | 2,4 | 0,1 | 0,7 | 0,4 | 0,6 | 2,5 |
| 10 | 3 | idb | 5,7 | 0,1 | 0,6 | 0,5 | 0,8 | 3,8 |
| 10 | 3 | cache | 7,5 | 0,2 | 1,1 | 1,1 | 1,4 | 1,6 |
| 10 | 3 | memory | 0 | 0 | 0 | 0 | 0 | 0 |
| 100 | 3 | memory | 0,5 | 0 | 0,1 | 0 | 0 | 0 |
| 100 | 3 | cache | 85,3 | 0,8 | 14,5 | 1,8 | 2,1 | 19,6 |
| 100 | 3 | idb | 27,7 | 0,3 | 7,6 | 1,5 | 0,6 | 57,9 |
| 100 | 3 | indexeddb | 31,9 | 0,2 | 13,3 | 0,3 | 1,4 | 55,1 |
| 100 | 3 | sync | 275,7 | 3,2 | 139,7 | 2,9 | 3,5 | 35,2 |
| 100 | 3 | opfs | 211,2 | 1,9 | 33,9 | 2,1 | 2,4 | 19,2 |
| 1.000 | 1 | opfs | 1.810,3 | 12,7 | 239,9 | 1,9 | 1,9 | 138,2 |
| 1.000 | 1 | sync | 1.723,2 | 25,4 | 495,3 | 2,2 | 2,4 | 201,7 |
| 1.000 | 1 | indexeddb | 221,9 | 1,7 | 89,4 | 0,5 | 0,8 | 899,6 |
| 10.000 | 1 | indexeddb | 3.208,6 | 8,3 | 963,1 | 0,9 | 1,1 | 8.966,1 |
| 10.000 | 1 | sync | 19.728,2 | 224,4 | 5.769,4 | 3,7 | 3 | 1.775,5 |
| 10.000 | 1 | opfs | 29.834 | 281,8 | 2.927,6 | 3,1 | 2 | 2.757,5 |

## Gegevensverplaatsing

4 MiB, drie herhalingen. De echo via de hoofddraad omvat eerst een expliciete stagingkopie per blok. De drie geïsoleerde omgevingen konden gedeelde buffers gebruiken.

| Engine | Pad | opfs | sync | indexeddb | idb | cache | memory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | whole buffer | 3,72 | 2,92 | 12,32 | 12,76 | 4,25 | 1,22 |
| chromium | chunked | 10,87 | 2,19 | 14,25 | 13,75 | 8,19 | 0,05 |
| chromium | destination supplied | 10,39 | 1,11 | 11,03 | 9,73 | 8,66 | 0,18 |
| chromium | prefetch one | 5,56 | 3,01 | 21,67 | 8,88 | 3,85 | 0,03 |
| chromium | worker clone | 18,17 | 7,64 | 20,68 | 43,14 | 14,04 | 8,02 |
| chromium | worker transfer | 13,63 | 5,35 | 13,23 | 14,04 | 11,36 | 1,93 |
| chromium | worker shared | 11,52 | 3,09 | 11,94 | 12,62 | 12,53 | 1,27 |
| chromium | Blob stream | 2,65 | – | – | – | 2,64 | – |
| chromium | Blob BYOB | 1,51 | – | – | – | 1,25 | – |
| chromium | WASM destination | – | 1,53 | – | – | – | – |
| firefox | whole buffer | 22,46 | 5,98 | 9,24 | 12,48 | 17,6 | 1,2 |
| firefox | chunked | 21,82 | 5,32 | 15,56 | 12,88 | 29,18 | 0,24 |
| firefox | destination supplied | 22,4 | 7,52 | 9,44 | 9,06 | 22,46 | 0,16 |
| firefox | prefetch one | 2,12 | 6,66 | 3,82 | 4,5 | 17,86 | 0,2 |
| firefox | worker clone | 13,2 | 24,28 | 18,36 | 19,12 | 52,46 | 4,32 |
| firefox | worker transfer | 9,9 | 21,7 | 21,32 | 13,68 | 37,22 | 2,14 |
| firefox | worker shared | 15,32 | 12,38 | 20,52 | 12,92 | 20,14 | 1,82 |
| firefox | Blob stream | 5,14 | – | – | – | 21,48 | – |
| firefox | Blob BYOB | 3,34 | – | – | – | 20,3 | – |
| firefox | WASM destination | – | 4,82 | – | – | – | – |
| webkit | whole buffer | 16,6 | 2,06 | 15,32 | 14,1 | 25,26 | 1,42 |
| webkit | chunked | 14,78 | 3 | 12,6 | 15,18 | 33,54 | 0,14 |
| webkit | destination supplied | 19,76 | 0,92 | 17,12 | 10,32 | 31,54 | 0,12 |
| webkit | prefetch one | 16,18 | 1,64 | 11,76 | 12,42 | 27,74 | 0,06 |
| webkit | worker clone | 16,86 | 9,24 | 26,98 | 16,22 | 45,68 | 5,22 |
| webkit | worker transfer | 15,78 | 3 | 19,12 | 13,62 | 52,6 | 3,26 |
| webkit | worker shared | 17,24 | 1,86 | 14,6 | 18,62 | 41,84 | 1,28 |
| webkit | Blob stream | 5,2 | – | – | – | 22,38 | – |
| webkit | Blob BYOB | 12,42 | – | – | – | 23,24 | – |
| webkit | WASM destination | – | 1,24 | – | – | – | – |

## Cachevervuiling en veranderende werkset

192 aanvragen van 64 KiB op 8 MiB, cache van 512 KiB. Treffers per aanvraag en per byte zijn gelijk door de vaste blokgrootte. Ongebruikt telt verdrongen blokken die na opname niet meer zijn gelezen.

| Engine | Methode | Beleid | Tijd | Treffers | % | Kopie KiB | Piek KiB | Verdreven | Ongebruikt | Zoeken | Opnemen |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | opfs | cache second-touch | 53,87 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,06 | 0,51 |
| chromium | opfs | cache lru | 56,92 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,09 | 1,64 |
| chromium | opfs | cache off | 99,63 | 0 | 0 | 0 | 0 | 0 | 0 | 0,03 | 0,08 |
| chromium | sync | cache second-touch | 3,52 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,05 | 0,39 |
| chromium | sync | cache lru | 6,15 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,05 | 1,74 |
| chromium | sync | cache off | 5,05 | 0 | 0 | 0 | 0 | 0 | 0 | 0,18 | 0,04 |
| chromium | indexeddb | cache second-touch | 46,83 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,08 | 0,57 |
| chromium | indexeddb | cache lru | 50,77 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,06 | 2,02 |
| chromium | indexeddb | cache off | 94,08 | 0 | 0 | 0 | 0 | 0 | 0 | 0,05 | 0,07 |
| firefox | opfs | cache second-touch | 33,58 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,06 | 0,34 |
| firefox | opfs | cache lru | 31,3 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,1 | 1,08 |
| firefox | opfs | cache off | 46,52 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0,22 |
| firefox | sync | cache second-touch | 11,86 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,08 | 1,18 |
| firefox | sync | cache lru | 11,88 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,08 | 1,88 |
| firefox | sync | cache off | 13,14 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0,04 |
| firefox | indexeddb | cache second-touch | 41,26 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,02 | 0,36 |
| firefox | indexeddb | cache lru | 34,2 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,04 | 0,98 |
| firefox | indexeddb | cache off | 70,46 | 0 | 0 | 0 | 0 | 0 | 0 | 0,02 | 0,4 |
| webkit | opfs | cache second-touch | 349,26 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,3 | 3,32 |
| webkit | opfs | cache lru | 104,22 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,06 | 4,64 |
| webkit | opfs | cache off | 362,46 | 0 | 0 | 0 | 0 | 0 | 0 | 0,06 | 0,14 |
| webkit | sync | cache second-touch | 7,54 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,06 | 2,22 |
| webkit | sync | cache lru | 5,02 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,02 | 2,24 |
| webkit | sync | cache off | 7,14 | 0 | 0 | 0 | 0 | 0 | 0 | 0,04 | 0,04 |
| webkit | indexeddb | cache second-touch | 94,82 | 83 | 43,23 | 1.344 | 512 | 13 | 8 | 0,02 | 0,9 |
| webkit | indexeddb | cache lru | 79,58 | 83 | 43,23 | 6.976 | 512 | 101 | 89 | 0,06 | 0,64 |
| webkit | indexeddb | cache off | 117,84 | 0 | 0 | 0 | 0 | 0 | 0 | 0,04 | 0,12 |

## Gemengde toepassing

32 kleine open- en leesopdrachten per herhaling. Mediaan van de p95 per herhaling, eerst afzonderlijk en dan tegelijk met een inkomend bestand en modelscan.

| Engine | Situatie | opfs | sync | indexeddb | idb | cache | memory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | assets isolated | 1,09 | 0,45 | 0,72 | 0,72 | 0,66 | 0,01 |
| chromium | assets + model + incoming | 1,49 | 4,23 | 7,02 | 6,92 | 2,5 | 0,44 |
| firefox | assets isolated | 0,84 | 5,6 | 1,52 | 1,06 | 2 | 0,04 |
| firefox | assets + model + incoming | 4,6 | 4,52 | 3,44 | 3,3 | 3,48 | 0,46 |
| webkit | assets isolated | 1,18 | 0,32 | 1,06 | 1,66 | 2,28 | 0,02 |
| webkit | assets + model + incoming | 2,8 | 1,3 | 4,06 | 10,22 | 6,5 | 0,32 |

## Modelshards en sessieassets

Vier herhalingen per combinatie. Wandtijd inclusief controle. Volledig leest twee shards van ieder 8 MiB plus 640 bytes. Selectief leest twee tensoren van 1 MiB na de index. Verhuizen omvat de controle van één shard.

| Engine | Methode | Headers | Beide shards | Selectief | Assets | Onder druk | Kopiëren | Verhuizen |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | opfs | 2,95 | 75,95 | 7,2 | 15 | 46,15 | 118,5 | 162,25 |
| chromium | sync | 2,8 | 26,9 | 4,65 | 12,9 | 38,85 | 125,45 | 180,25 |
| chromium | indexeddb | 3,1 | 98,85 | 14,4 | 7,05 | 50,05 | 55,15 | 72,85 |
| firefox | opfs | 2,5 | 61,5 | 9 | 13 | 32 | 66 | 97 |
| firefox | sync | 7,5 | 36 | 11 | 69,5 | 99,5 | 64,5 | 95 |
| firefox | indexeddb | 3,5 | 70 | 9,5 | 10,5 | 71 | 42 | 68 |
| webkit | opfs | 5 | 120,5 | 10 | 20,5 | 51 | 122,5 | 170,5 |
| webkit | sync | 2,5 | 21 | 5,5 | 6 | 25 | 69,5 | 100,5 |
| webkit | indexeddb | 4 | 64 | 10,5 | 12 | 47 | 48,5 | 58,5 |

## Plaatsing buiten de kalibratieset

Tijd voor 24 bestanden per proef, exclusief kalibratie en extra controle van de niet-opgevraagde bytes. Vijf geroteerde meetronden. Bij gelijke feitelijke keuzes geven afwijkende tijden een indicatie van ruis.

| Engine | Werkset | sync | indexeddb | static | hint | calibrated | Kalibratie eenmalig | Keuze in µs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | documents | 75,1 | 230,7 | 80,8 | 79,6 | 98,7 | 481,6 | 0,27 |
| chromium | ranges | 116,8 | 734,2 | 377,2 | 97,2 | 100,6 | 481,6 | 0,08 |
| chromium | change | 75,6 | 404,1 | 211,7 | 92,8 | 96,4 | 481,6 | 0,1 |
| firefox | documents | 316 | 183 | 196 | 177 | 118 | 800 | 0,21 |
| firefox | ranges | 277 | 502 | 415 | 292 | 304 | 800 | 0,42 |
| firefox | change | 417 | 418 | 381 | 301 | 275 | 800 | 0,42 |
| webkit | documents | 63 | 308 | 90 | 99 | 60 | 507 | 0,21 |
| webkit | ranges | 54 | 768 | 401 | 57 | 55 | 507 | 0,21 |
| webkit | change | 62 | 497 | 235 | 96 | 72 | 507 | 0,42 |

## Geverifieerde publicatie

Tien vervangingen per combinatie met een afzonderlijke strikte IDB-transactie. Het totaal is de mediaan van de sommen inclusief genereren, publiceren en verwijderen. De controle na publicatie valt er buiten.

| Engine | Bytes | Methode | Opzoeken | Schrijven | Controleren | Publiceren | Verwijderen | Totaal |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chromium | 4.096 | opfs | 0,2 | 2,35 | 0,8 | 1 | 0,3 | 4,55 |
| chromium | 4.096 | sync | 0,2 | 2,1 | 0,8 | 0,85 | 0,35 | 4,35 |
| chromium | 4.096 | indexeddb | 0,15 | 0,4 | 0,3 | 0,7 | 0,25 | 1,75 |
| chromium | 4.194.304 | opfs | 0,5 | 30,1 | 22,35 | 1,2 | 0,75 | 55,55 |
| chromium | 4.194.304 | sync | 0,4 | 16,35 | 11,35 | 2,3 | 1,25 | 32,45 |
| chromium | 4.194.304 | indexeddb | 0,25 | 35,55 | 28,8 | 1,2 | 2,1 | 70,8 |
| firefox | 4.096 | opfs | 0 | 9,5 | 1 | 1 | 3 | 15,5 |
| firefox | 4.096 | sync | 0 | 9 | 5 | 1 | 3 | 19 |
| firefox | 4.096 | indexeddb | 0 | 1 | 0,5 | 1,5 | 1 | 5 |
| firefox | 4.194.304 | opfs | 1 | 19 | 29 | 2 | 4 | 53 |
| firefox | 4.194.304 | sync | 0 | 17,5 | 11 | 1 | 4 | 34,5 |
| firefox | 4.194.304 | indexeddb | 0 | 35 | 21,5 | 2 | 3,5 | 67 |
| webkit | 4.096 | opfs | 0 | 1 | 1,5 | 2 | 0 | 4 |
| webkit | 4.096 | sync | 0,5 | 4 | 1,5 | 2,5 | 0 | 10 |
| webkit | 4.096 | indexeddb | 0 | 1 | 1 | 1,5 | 1 | 5,5 |
| webkit | 4.194.304 | opfs | 1 | 28 | 29 | 5 | 0 | 61 |
| webkit | 4.194.304 | sync | 0,5 | 8 | 5,5 | 3 | 0,5 | 20,5 |
| webkit | 4.194.304 | indexeddb | 0 | 35,5 | 15,5 | 2 | 9 | 61,5 |

## Piek en herstellast

32 bestanden van 256 KiB. P95 van drie rondes per trap. Lag is de grootste vertraging boven het timerinterval van 20 ms tijdens beide adapters. De taaklimiet begrenst de actieve aanvragen.

| Taken | Sync schrijven MB/s | IDB schrijven MB/s | Sync lezen MB/s | IDB lezen MB/s | Sync p95 lezen ms | IDB p95 lezen ms | Lag ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 124,46 | 76,05 | 187,66 | 94,57 | 59,1 | 108,8 | 5,1 |
| 10 | 156,21 | 54,37 | 574,56 | 521,03 | 17,7 | 19,5 | 2,1 |
| 1 | 159,78 | 68,31 | 218,45 | 272,36 | 48,4 | 43,1 | 1,3 |
| 2 | 251,16 | 87,38 | 502,31 | 448,59 | 18,3 | 28,8 | 2,7 |
| 4 | 198,78 | 150,6 | 466,03 | 534,31 | 24,7 | 17,8 | 0,2 |
| 8 | 236,97 | 138,2 | 517,82 | 791,38 | 22,3 | 14,1 | 0,9 |
| 16 | 283,4 | 133,79 | 704,93 | 710,9 | 21 | 13 | 0,2 |
| 32 | 302,84 | 123 | 798,92 | 776,72 | 10,8 | 20 | 0,2 |
| 1 | 214 | 118,15 | 372,83 | 296,42 | 31,3 | 43,5 | 3,2 |

## Duurproef

Per ronde een nieuwe worker en tijdelijke namespace. Vergelijk de eerste, middelste en laatste twintig rondes. Vier herhalingen per ronde. Bandbreedte betreft logische bytes, inclusief gemengde aanvragen.

| Rondes | Wand in s | Mediaan MB/s | p95 ms per proef (mediaan) | Mediaan p95 assets | Maximale lag |
| --- | --- | --- | --- | --- | --- |
| 1–20 | 7,36 | 401,96 | 27,9 | 4,95 | 8 |
| 51–70 | 8,33 | 342,21 | 32,3 | 5,45 | 6,5 |
| 101–120 | 8,18 | 328,44 | 31,4 | 5,6 | 31,4 |
