# Onderzoekslog

- Start 7d9c990. Alleen een titel, geen tests, builds, implementatie, bugfixhistorie of gemelde mislukte runs. Pages stond op workflow. Opdracht beperkt tot fase 1.
- Gescheiden werkstromen voor brononderzoek, adapters, herstel en benchmarksite. Risico's vóór implementatie geselecteerd uit library-review en Transformers.js #1544. Hoofdcriteria zijn exacte bytes na heropenen, geïsoleerde opruiming, begrensde buffers en zichtbaar falen bij onderbreking. Prestatieproeven serieel op één Linux-VM.
- Vite met projectsubpad en vastgezette Hydra-brandrevisie. Playwright voor engines, aparte foutinjectie en meetruns. Geen externe telemetrie of publiceerbaar npm-pakket.
