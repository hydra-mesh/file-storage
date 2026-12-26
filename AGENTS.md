# Werken aan File Storage

Lees [het opslagbesluit](DECISIONS.md) en [de kwalificatieproeven](tests/library.md) vóór optimalisatie. Behoud de inclusieve grens en de scheiding tussen runtimeproviders en lokale opslag. Eenvoud en verwijderde complexiteit tellen mee. Onderbouw een beleidswijziging met herhaalbare vergelijkingen via het pakket.

De publieke implementatie staat in `src/library`. De benchmark en herstelprototypes zijn aparte consumenten van de onderzoeksadapters. Gebruik alleen synthetische testgegevens en geïsoleerde browserprofielen. Voer de kernproeven uit de testmatrix uit. Meet zware workloads na elkaar en vermeld openstaande dekking.
