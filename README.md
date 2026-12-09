# WettBot – Value Bets mit Spielgeld

Web-App (PWA): 6 Bots suchen **Value Bets** in Fußball, NBA, NFL, NHL und Tennis und wetten mit **Spielgeld**.
Es werden **keine echten Wetten** platziert und es fließt **kein echtes Geld**.

**App:** https://mofluxx.github.io/Betbot-/

## So funktioniert's
- **Faire Quote:** Pinnacle-Quote ohne Buchmacher-Marge (oder Durchschnitt aller Buchmacher)
- **Vorteil:** Wahrscheinlichkeit × beste Quote − 1 → gewettet wird ab Mindest-Vorteil
- **Einsatz:** Bruchteil-Kelly, gedeckelt in % der Bankroll
- **Erfolgsmessung:** ROI und Closing Line Value (CLV)
- Profile: Vorsichtig · Profi · Aggressiv (die anderen laufen im Schatten-Test mit)

## Modi
- **Demo:** simulierte Spiele und Quoten, einstellbares Tempo (bis 1 Tag pro Sekunde)
- **Live:** echte Quoten von [the-odds-api.com](https://the-odds-api.com) (kostenloser Key, 500 Credits/Monat), Ergebnisse automatisch

## Entwicklung
Quellen in `src/` (`engine.js` = Logik, `ui.html` = Oberfläche, `bots.json` = Bot-Bilder), dann `node build.js` → `index.html`.
Alle Daten bleiben im Browser (localStorage).

Keine Wettempfehlung. Glücksspiel kann süchtig machen – Hilfe: check-dein-spiel.de · BZgA 0800 1 37 27 00.
