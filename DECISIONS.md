# Opslagbesluit 001 · eenvoud als criterium

De meeste opslagruimte gaat naar modellen. De app moet ze kunnen vinden en delen zonder ze eerst opnieuw op te slaan. De runtime kent zijn modellen. File Storage kent alleen het contract waarmee een bron ze aanbiedt. De app registreert de bronnen expliciet. Zonder OPFS is deze versie niet ondersteund.

## Regel voor nieuwe versies

1. Een model en zijn onderdelen blijven eigendom van de aangemelde module. Installeren en verwijderen gebeuren expliciet via die bron.
2. Een losse stream of een bestand met veel willekeurige deelreads gaat naar OPFS. Een opgegeven streamlengte dient als controle.
3. Een ander los bestand tot en met **262.144 bytes** gaat als één waarde naar IndexedDB. Grotere bestanden gaan naar OPFS.
4. De catalogus bewaart de uitkomst. Lezen, herstarten en wijzigen van de configuratie verplaatsen niets. Expliciet vervangen maakt een nieuwe versie en past de regel toe op de nieuwe inhoud. De oude versie blijft zichtbaar tot de commit.

De grens is een **gewogen keuze**. In [2.016 cycli](results/THRESHOLD.md) telde iedere combinatie van grootte, inhoud en engine even zwaar. Het voordeel kwam vooral van Firefox. WebKit verloor in de toetsreeks 9,5 ms op 21 bestanden tegenover alleen OPFS. Er is geen belofte van een optimale grens op ieder apparaat. De proef gebruikte synchrone OPFS in een worker. De huidige library gebruikt asynchrone OPFS voor directe Blob- en streamtoegang en een extra publicatiestap. De historische winst mag je dus niet als snelheidswinst van het pakket publiceren.

## Richtlijn voor toekomstige stresstests en optimalisatie

- Meet eerst dezelfde gebruikerstaak met de gepubliceerde interface. Vergelijk met de huidige versie op dezelfde machine, met dezelfde invoer en apart per browser. Neem ook p95, geheugen, fouten en hersteltijd mee.
- Geef de voorkeur aan het schrappen van werk, kopieën, afhankelijkheden en uitzonderingspaden. Een kleinere implementatie met gelijkwaardige prestaties en garanties is een verbetering.
- Voeg alleen een extra regel toe bij aantoonbaar voordeel voor een representatieve taak. Noteer welke andere taken erop achteruitgaan en wat beheer en herstel kosten. Bewaar ook negatieve uitkomsten.
- Geen automatische migratie, apparaattraining, extra RAM-cache of aparte regels per extensie zonder nieuw besluit. Verzwak de controle op volledigheid, versieconflicten of opruiming nooit voor een hogere score.
