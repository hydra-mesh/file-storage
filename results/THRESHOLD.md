# Schrijven en direct heropenen in een worker

Medianen in ms over alle 16 meetrondes. Per cel eerst IndexedDB en dan synchrone OPFS. De laatste drie kolommen geven de hele cyclus per type. Totaal is de mediaan van gepaarde tijden.

| Engine | KiB | Schrijven | Lezen | Totaal | JSON | Markdown | Binair |
|---|---:|---:|---:|---:|---:|---:|---:|
| chromium | 1 | 0,65 / 1,50 | 0,20 / 0,55 | 0,80 / 2,10 | 0,75 / 2,10 | 0,80 / 2,00 | 0,80 / 2,05 |
| chromium | 4 | 0,80 / 1,60 | 0,15 / 0,60 | 1,00 / 2,20 | 1,00 / 2,15 | 1,00 / 2,25 | 1,00 / 2,25 |
| chromium | 16 | 0,90 / 1,70 | 0,20 / 0,60 | 1,10 / 2,25 | 1,20 / 2,45 | 1,10 / 2,15 | 1,05 / 2,30 |
| chromium | 64 | 1,30 / 1,60 | 0,30 / 0,60 | 1,60 / 2,25 | 1,20 / 2,20 | 1,25 / 2,30 | 3,20 / 2,30 |
| chromium | 256 | 3,10 / 1,85 | 0,80 / 0,70 | 3,90 / 2,70 | 4,45 / 2,70 | 4,00 / 2,55 | 3,65 / 2,70 |
| chromium | 1024 | 5,30 / 2,70 | 1,70 / 1,00 | 6,90 / 3,80 | 7,70 / 3,85 | 6,60 / 4,05 | 6,85 / 3,10 |
| chromium | 4096 | 12,65 / 11,00 | 5,55 / 2,10 | 18,45 / 12,85 | 17,60 / 16,40 | 18,65 / 12,85 | 18,70 / 8,50 |
| firefox | 1 | 1,00 / 7,50 | 0,00 / 4,00 | 1,50 / 11,00 | 2,00 / 10,50 | 2,00 / 11,50 | 1,00 / 11,50 |
| firefox | 4 | 1,00 / 9,00 | 0,00 / 4,00 | 1,00 / 13,00 | 1,50 / 12,50 | 1,50 / 15,00 | 1,00 / 12,50 |
| firefox | 16 | 1,00 / 8,50 | 0,00 / 3,00 | 1,00 / 12,00 | 2,00 / 11,00 | 1,50 / 12,00 | 1,00 / 12,50 |
| firefox | 64 | 1,00 / 8,00 | 0,00 / 4,00 | 2,00 / 11,00 | 2,00 / 12,00 | 1,50 / 11,00 | 2,00 / 11,00 |
| firefox | 256 | 2,00 / 9,50 | 1,00 / 4,00 | 3,00 / 13,00 | 3,00 / 14,00 | 3,00 / 13,50 | 2,00 / 12,00 |
| firefox | 1024 | 7,00 / 9,00 | 4,00 / 5,00 | 11,50 / 14,00 | 12,50 / 13,00 | 11,00 / 15,00 | 11,50 / 14,00 |
| firefox | 4096 | 22,00 / 13,00 | 16,00 / 7,50 | 40,00 / 22,50 | 43,50 / 23,50 | 39,50 / 22,50 | 39,00 / 20,50 |
| webkit | 1 | 2,00 / 1,00 | 0,00 / 0,00 | 2,00 / 2,00 | 2,00 / 2,00 | 2,00 / 2,00 | 2,00 / 2,00 |
| webkit | 4 | 2,00 / 1,00 | 0,00 / 0,00 | 2,00 / 2,00 | 2,00 / 2,00 | 2,00 / 2,00 | 2,00 / 2,00 |
| webkit | 16 | 2,00 / 2,00 | 0,50 / 0,50 | 2,00 / 2,00 | 2,00 / 2,00 | 2,00 / 2,00 | 2,50 / 2,00 |
| webkit | 64 | 2,00 / 1,00 | 1,00 / 0,00 | 3,00 / 2,00 | 3,00 / 2,00 | 3,00 / 2,00 | 3,00 / 2,00 |
| webkit | 256 | 3,00 / 2,00 | 1,00 / 1,00 | 4,00 / 3,00 | 4,00 / 3,00 | 4,50 / 3,00 | 4,50 / 3,00 |
| webkit | 1024 | 6,50 / 2,00 | 2,00 / 1,00 | 8,00 / 3,00 | 8,50 / 3,50 | 9,00 / 3,50 | 8,00 / 3,00 |
| webkit | 4096 | 18,00 / 9,50 | 6,00 / 2,00 | 25,00 / 12,50 | 23,50 / 16,50 | 26,00 / 10,50 | 24,00 / 14,50 |

## Keuze op de eerste acht rondes en toets op de laatste acht

Elke reeks bevat één bestand per type en grootte. Som van 21 celmedianen per engine in ms. Een grens omvat de aangegeven grootte. Bij een gelijke score wint de lagere grens. De gezamenlijke regel minimaliseert de som over de drie engines.

| Doel | Engine | Gekozen grens in KiB | Toets gekozen | Alleen OPFS | Alleen IDB |
|---|---|---:|---:|---:|---:|
| write | chromium | 256 | 57,20 | 61,80 | 72,55 |
| write | firefox | 256 | 93,00 | 211,00 | 118,00 |
| write | webkit | 256 | 55,50 | 46,00 | 105,00 |
| total | chromium | 256 | 71,85 | 81,45 | 102,10 |
| total | firefox | 256 | 132,00 | 301,50 | 197,00 |
| total | webkit | 256 | 77,00 | 67,50 | 139,00 |
