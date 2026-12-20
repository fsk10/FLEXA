// News dialog shown at startup after a release with larger changes.
//
// To show it: set `enabled` to true, give `id` a new value (usually the
// version) and fill in `items`. A new id shows the dialog again to everyone,
// also to those who ticked "Visa inte igen" for an earlier one.
window.FLEXA_NEWS = {
  enabled: true,
  id: "1.1.0",
  title: "Nytt i FLEXA 1.1.0",
  intro: "",
  items: [
    "Databasen kan läggas i en egen mapp, till exempel hemkatalogen eller OneDrive, så att du kan använda FLEXA från flera datorer. Du hittar det under Inställningar, Om appen.",
    "Rättat fel i semestern: 1.0.0 räknade med 25 dagar per år för nästa år, oavsett vad du hade angett. Du anger nu hur många dagar du har kvar att ta ut i år, så räknar FLEXA ut vad du har med dig till nästa år. Sparade dagar som du angav i 1.0.0 räknas som dagar kvar i år. Kontrollera dina tal under Inställningar, Allmänt.",
    "Semester och flexledighet kan inte längre läggas på en helg eller helgdag. Ligger sådana dagar redan inne räknas de inte, och FLEXA säger till vilka de är.",
    "Fönstrets storlek, plats och zoom sparas per dator.",
    "Versionshistoriken finns under Inställningar, Om appen.",
  ],
};
