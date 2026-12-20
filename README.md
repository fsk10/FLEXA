# FLEXA

**Tidsregistrering och flexsaldo för Windows.** FLEXA håller koll på arbetstid,
flex, övertid, semester och frånvaro dag för dag, och räknar fram saldona åt dig.
Allt sparas lokalt på din dator. Inget konto, ingen server och inget internet
behövs.

![Kalendervyn](docs/screenshots/calendar.png)

## Vad den är till för

Du lägger in när du kom och gick, och FLEXA räknar ut:

- **Flex** per dag, vecka, månad och totalt, även över årsskiften
- **Övertid**, skild från flexen
- **Semesterdagar** kvar, där outnyttjade dagar följer med till nästa år
- **Frånvaro**: sjukdom, VAB, föräldraledighet och flexledighet, hel eller del av dag
- **Kontorsnärvaro**: andel dagar på kontoret mot ett valfritt mål

## Funktioner

| Funktion                | Beskrivning                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------- |
| **Kalender och tabell** | Hela månaden i en kalender eller som tabell, med veckosummor.                         |
| **Flera pass per dag**  | Arbete, lunch, övertid och frånvaro i samma dag. Pass över midnatt delas automatiskt. |
| **Arbetsplats**         | Kontor, distans eller delad dag, med statistik och mål för kontorsnärvaro.            |
| **Helgdagar**           | Svenska helgdagar och halvdagar genereras per år, och egna undantag kan läggas till.  |
| **Översikt**            | Grafer per månad och vecka för arbetad tid, flex, övertid och frånvaro.               |
| **Aktiviteter**         | Valfri fördelning av tiden på projekt, vecka för vecka.                               |
| **Import och export**   | All data som JSON, för säkerhetskopia eller flytt till en annan dator.                |
| **Säkerhetskopia**      | Databasen kopieras automatiskt innan en ny version ändrar den.                        |
| **Teman**               | Elva teman, ljusa och mörka.                                                          |

## Skärmbilder

<table>
  <tr>
    <td><img src="docs/screenshots/day.png" alt="Redigera dag"><br><b>Redigera dag</b> med flera pass</td>
    <td><img src="docs/screenshots/table.png" alt="Tabellvyn"><br><b>Tabellvyn</b> för hela månaden</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/overview.png" alt="Översikt"><br><b>Översikt</b> för hela året</td>
    <td><img src="docs/screenshots/activities.png" alt="Aktiviteter"><br><b>Aktiviteter</b> vecka för vecka</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/settings.png" alt="Inställningar"><br><b>Inställningar</b></td>
    <td><img src="docs/screenshots/calendar-dark.png" alt="Mörkt tema"><br><b>Mörkt tema</b> (Midnatt)</td>
  </tr>
</table>

Skärmbilderna visar påhittad demodata från `testdata/demo-2026.json`.

## Installation

1. Ladda ner `FLEXA-Setup-<version>.exe`.
2. Kör filen. Installationen sker för din egen användare och kräver inga
   administratörsrättigheter.
3. Starta FLEXA från Start-menyn eller skrivbordet.

Det finns också en portabel zip-version som körs utan installation, se
[Portabel version](#portabel-version).

En ny version installeras på samma sätt, ovanpå den gamla. Installationsprogrammet
visar om det är en ny installation, en uppdatering eller en nedgradering. Dina
data ligger kvar.

### Systemkrav

- Windows 10 eller 11, 64-bitars
- Cirka 350 MB ledigt diskutrymme

Inget annat behöver vara installerat. Allt FLEXA behöver följer med i
installationen, så det krävs ingen .NET, ingen Visual C++ Redistributable, ingen
Node.js och inga administratörsrättigheter. Ingen nätverksanslutning behövs.

### Kontrollera nedladdningen

Varje release har en fil `SHA256SUMS.txt` med en kontrollsumma för
installationsprogrammet och zip-filen. Kör i PowerShell, i mappen där filen ligger:

```powershell
Get-FileHash .\FLEXA-Setup-<version>.exe -Algorithm SHA256
```

Värdet under _Hash_ ska vara exakt samma som raden för filen i `SHA256SUMS.txt`
(versaler och gemener spelar ingen roll). Skiljer det sig är filen inte den som
publicerades, och då ska den inte köras.

## Kom igång

Första gången FLEXA startar visas en guide där du anger:

- **Ingående flexsaldo**, det saldo du har med dig in. Det går inte att ändra
  senare, så ta med det från ditt tidigare system.
- **Arbetstider** för heldag och halvdag, och lunchens längd.
- **Semesterdagar**: hur många du får per år och hur många du har kvar att ta ut
  i år, sparade dagar inräknade. FLEXA visar direkt vad det ger nästa år. Talen
  kan ändras senare under _Inställningar_.

Har du en säkerhetskopia från FLEXA kan du i stället importera den direkt i guiden.

## Så används den

**Registrera en dag.** Klicka på dagen i kalendern. Välj arbetsplats, lägg in
tid in och tid ut och spara. Fler pass läggs till med _Lägg till pass_, till
exempel lunch eller kvällsövertid.

**Lunch.** På vanliga arbetsdagar dras lunchen av automatiskt. Lägg in ett eget
lunchpass om lunchen var längre eller kortare.

**Övertid.** Välj typen _Övertid_ för passet. Tid utanför ordinarie arbetstid
räknas som övertid, tid inom den som vanlig arbetstid.

**Frånvaro.** Semester och flexledighet gäller hela dagen och kan bara läggas på
arbetsdagar och halvdagar, inte på helger och helgdagar. En halvdag räknas som
en hel semesterdag. Sjukdom, VAB och föräldraledighet anges med tider och kan
gälla hela eller del av dagen.

**Pass över midnatt.** Skriv till exempel 22:00 till 02:00. Passet delas vid
midnatt och resten läggs på nästa dag. Sluttiden 00:00 betyder dygnets slut.

**Översikt.** Hela året i siffror och grafer. Klicka på typerna ovanför
diagrammet för att visa eller dölja dem.

**Aktiviteter.** Fördela den arbetade tiden på projekt, en vecka i taget.
Veckorna delas vid månadsskiften på samma sätt som i många tidrapporter, och
hur det görs går att ställa in. Månadsvyn visar hela månaden vecka för vecka.

**Kompakt tabell.** Under _Inställningar_ kan tabellvyn göras tätare, så att
hela månaden får plats på skärmen utan att skrolla.

**Tangentbord.** `Ctrl+,` öppnar inställningarna och `Esc` stänger dialoger.

## Dina data

All data sparas i en SQLite-databas på din dator:

```
%APPDATA%\FLEXA\flexa.sqlite
```

Sökvägen visas också under _Inställningar, Om appen_. Före en uppgradering som
ändrar databasen sparas en kopia i `%APPDATA%\FLEXA\backups`, där de fem senaste
behålls. Exportera gärna en egen säkerhetskopia under _Inställningar,
Import/Export_ då och då.

Avinstalleras FLEXA ligger datan kvar, så att allt finns kvar om du
installerar igen. Vill du ta bort allt kryssar du i det under avinstallationen.

### Flytta databasen och använda flera datorer

Under _Inställningar, Om appen_ kan du med **Byt plats** lägga databasen i en
egen mapp, till exempel i din hemkatalog, i en synkad mapp som OneDrive eller på
en annan disk. Säkerhetskopiorna följer med till samma mapp. Fönstrets storlek,
plats och zoom sparas alltid per dator, liksom loggen.

Så delar du registreringarna mellan två datorer:

1. På den första datorn: välj **Byt plats** och peka ut en mapp som båda
   datorerna når.
2. På den andra datorn: välj **Byt plats**, peka ut samma mapp och svara
   **Använd den befintliga**. Det som fanns på den datorn sparas undan i
   `%APPDATA%\FLEXA\backups`.

Att tänka på:

- Ha bara FLEXA igång på en dator i taget. FLEXA lägger filen `flexa.lock`
  bredvid databasen och varnar om den redan är öppen på en annan dator.
- I en synkad mapp: vänta tills synkningen är klar innan du startar FLEXA på
  nästa dator, annars kan synktjänsten skapa en konfliktkopia.
- Kan mappen inte nås när FLEXA startar (nätverket nere, synkningen inte igång)
  får du välja att försöka igen, peka ut mappen på nytt eller använda en lokal
  databas. FLEXA skapar aldrig en ny tom databas av sig själv.
- Ha samma version av FLEXA på datorerna. Har databasen använts med en nyare
  version på en annan dator visar den äldre en notis vid start, och uppgiften
  står under _Inställningar, Om appen_. Har den nyare versionen byggt om
  databasen öppnas den inte av den äldre förrän FLEXA är uppdaterat där.
- **Flytta tillbaka till standardplatsen** lägger databasen i `%APPDATA%\FLEXA`
  igen. Filen i den delade mappen ligger kvar, eftersom andra datorer kan
  använda den.

FLEXA gör fortfarande inga egna nätverksanslutningar. Ligger databasen på en
nätverksenhet eller i en synkad mapp är det Windows respektive synktjänsten som
sköter överföringen.

### Portabel version

Zip-filen `FLEXA-<version>-portable.zip` är portabel. Packa upp den där du får
spara filer, till exempel i Dokument eller på ett USB-minne, och starta
`FLEXA.exe`. Allt sparas i mappen `data` bredvid programmet: databasen,
säkerhetskopior, loggen och inställningar. Ingenting sparas på datorn i övrigt,
så hela mappen kan flyttas till en annan dator.

Det är filen `FLEXA-portable.txt` bredvid programmet som slår på det portabla
läget. Vid en ny version: packa upp den nya zip-filen och kopiera över mappen
`data` från den gamla.

Finns det redan registreringar från en installerad FLEXA på datorn frågar den
portabla versionen vid första start om de ska kopieras in.

Den portabla mappen kan ligga på en nätverksenhet, till exempel i hemkatalogen.
Chromiums sandlåda kan inte starta sina hjälpprocesser från en nätverksplats, så
därifrån kör FLEXA utan den (version 1.0.0 avslutades direkt vid start). Övriga
skydd gäller som vanligt, se [Säkerhet och integritet](#säkerhet-och-integritet).
Ha inte samma portabla mapp igång på två datorer samtidigt.

### Felsökningslogg

Fel och varningar sparas i `%APPDATA%\FLEXA\logs\flexa.log`. Under
_Inställningar, Om appen_ kan du slå på detaljerad loggning, öppna loggmappen
och kopiera loggen för att skicka den till utvecklaren. Loggen innehåller inga
registrerade tider, datum, anteckningar eller namn, och din användarmapp,
ditt användarnamn och datornamnet byts ut innan något skrivs. Filen blir högst
1 MB och skickas aldrig någonstans av appen.

## Säkerhet och integritet

FLEXA är byggd för att fungera helt utan internet, och det är ett medvetet val.
Arbetstider, frånvaro och sjukdom är personliga uppgifter, och de ska inte lämna
din dator. Appen ska också gå att använda på en arbetsdator med strikta
IT-regler, utan att något dataflöde utåt behöver granskas eller godkännas. Den
fungerar likadant med eller utan nätverk och är inte beroende av någon tjänst
som kan försvinna.

- **Inget nätverk.** FLEXA skickar och hämtar ingenting. Det finns ingen
  telemetri, ingen kraschrapportering och ingen automatisk uppdatering. En
  Content-Security-Policy i appen blockerar dessutom alla anslutningar utåt.
- **Bara lokala filer.** Fönstret visar bara appens egna filer. Navigering till
  webbsidor och nya fönster är spärrade.
- **Isolerat gränssnitt.** Gränssnittet körs i Chromiums sandlåda utan åtkomst
  till Node.js och når databasen bara via ett begränsat IPC-gränssnitt. Enda
  undantaget är den portabla versionen när den ligger på en nätverksenhet:
  sandlådan kan inte starta därifrån och är då avstängd, medan spärren mot
  Node.js och IPC-gränssnittet gäller som vanligt.
- **Kontrollerad indata.** Huvudprocessen kontrollerar allt som kommer från
  gränssnittet och från importfiler innan det når databasen, och läser eller
  skriver bara filer som användaren själv har valt i en fildialog. Databasen
  nås bara med parametriserade frågor.
- **Härdat program.** Programfilen kan inte startas som en fristående
  Node.js-tolk, och appens kod kontrolleras mot en kontrollsumma när den
  laddas. Behörigheter som kamera, mikrofon och plats nekas alltid.
- **Dina data stannar hos dig.** Registreringarna ligger i din egen
  användarprofil och delas inte med någon. Export sker bara när du själv väljer
  det.

### Så säkerställs att appen inte går mot internet

Spärren mot nätverket ligger i flera lager, så att ett misstag i ett av dem inte
räcker för att något ska komma ut:

1. **Allt följer med i installationen.** Typsnitt, skript, grafer och ikoner
   ligger i appens egna filer. Inget hämtas från webben vid start eller
   användning, och därför fungerar appen likadant på en dator utan nätverk.
2. **Ingen nätverkskod.** Appen innehåller inga anrop som skickar eller hämtar
   data över nätet, och ingen funktion för automatisk uppdatering.
3. **Gränssnittet får inte ansluta.** Appens Content-Security-Policy förbjuder
   alla anslutningar utåt och tillåter bara appens egna filer. Även om ett anrop
   skulle hamna i koden stoppas det.
4. **Fönstret kan inte lämna appen.** Huvudprocessen stoppar länkar,
   omdirigeringar, inbäddade webbsidor och nya fönster.

Det går att kontrollera själv. Starta FLEXA och titta i Windows Resursövervakaren
under _Nätverk_, eller kör i PowerShell:

```powershell
Get-NetTCPConnection -OwningProcess (Get-Process FLEXA).Id -ErrorAction SilentlyContinue
```

Kommandot ger inget resultat, eftersom FLEXA inte har några anslutningar öppna.

## Byggd med

| Komponent                                                    | Version                        | Används till             |
| ------------------------------------------------------------ | ------------------------------ | ------------------------ |
| [Electron](https://www.electronjs.org/)                      | 45.5.0 (Chromium 156, Node 24) | Appens motor och fönster |
| [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | 13.2.0 (SQLite 3.54.1)         | Databasen                |
| [Chart.js](https://www.chartjs.org/)                         | 4.6.2                          | Graferna i översikten    |
| [timepicker-ui](https://github.com/pglejzer/timepicker-ui)   | 4.7.0                          | Den analoga tidväljaren  |

Alla komponenter följer med i installationen. Electron innehåller webbmotorn
Chromium och är den del som oftast får säkerhetsuppdateringar.

## Bygga från källkod

Kräver [Node.js](https://nodejs.org/) 22 eller senare.

```bash
npm install
npm start          # startar appen
npm test           # enhetstester
npm run lint       # ESLint
npm run dist       # bygger installationsprogram, zip och SHA256SUMS.txt i dist/
```

```
main.js            Electron-huvudprocess, fönster
main/              databas, migreringar, beräkningar och IPC
preload/           brygga mellan huvudprocess och gränssnitt
renderer/          gränssnittet (HTML, CSS, JavaScript)
installer/         anpassningar av installationsprogrammet
scripts/           kontrollsummor för releasefilerna
test/              enhetstester (npm test)
testdata/          påhittad demodata att importera
```

## Licens

FLEXA är fri programvara under [MIT-licensen](LICENSE). Du får använda, ändra och
sprida den, privat eller i en organisation, så länge licenstexten följer med.

Typsnitten Inter, JetBrains Mono och Carlito används under SIL Open Font License
1.1. Licenstexterna finns i [`renderer/assets/fonts`](renderer/assets/fonts).

## Stöd utvecklingen

FLEXA är gratis. Vill du stödja utvecklingen kan du bjuda på en kaffe, helt
frivilligt:

[![Bjud på en kaffe](https://img.shields.io/badge/Bjud%20p%C3%A5%20en%20kaffe-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/peterhedman)

---

Utvecklad av Peter Hedman.
