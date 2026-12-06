# MemeSniper Team · Paper

Paper-Trading-Bot für neue Pump.fun-Launches auf Solana – läuft lokal im Browser (Handy oder PC).
**Nur simulierte Trades – kein echtes Geld.**

App: https://mofluxx.github.io/Betbot-/

Installierbar als App (PWA): Home-Bildschirm-Icon, Vollbild, Startbildschirm, offline nutzbar (Demo),
Update-Hinweis, Benachrichtigungen bei Trades, Shortcuts (Dashboard, Trades, Team-Chat, Analytics).

## Das Team

6 Bots arbeiten zusammen und schreiben im Team-Chat:

- **Scout** – meldet neue Launches und heiße Coins
- **Analyst** – prüft Alter, Market Cap, Käufer, Käufe÷Verkäufe, Netto-Zufluss, Holder, Dev
- **Risiko-Manager** – gibt Einsätze frei (Plätze, Guthaben, Tageslimit)
- **Händler** – Ausführung mit Verzögerung, Slippage, Gebühren
- **Wächter** – Trailing Stop, Teilverkauf, Break-even, Notausstieg bei Dev-Verkauf
- **Coach** – Auswertung alle 5 Min. mit Tipps

4 Strategien laufen parallel:

- **Momentum Pro** – kauft nur bei echtem Geldzufluss, sauberer Holder-Verteilung, ohne Bundle/Bots
- **Graduation-Play** – kauft Coins kurz vor der Graduierung (~230–340 ◎ MC) und verkauft vor der Migration
- **Smart Money** – kauft, wenn Wallets einsteigen, die schon mehrfach früh in Gewinnern waren (lernt selbst)
- **Früh-Sniper (Vergleich)** – die alte Methode ohne Profi-Filter, als Messlatte

Kosten realistisch: 1,25 % Pump.fun-Gebühr je Seite, Preiswirkung auf der Bonding Curve, Slippage, Priority Fee.

## Konten

- **Demo-Konto** – Zufallsdaten, nur zum Testen der App
- **Live-Konto** – echte Pump.fun-Daten (PumpPortal), simulierte Trades

Beide Konten sind komplett getrennt. Der Stand wird im Browser gespeichert.
Wichtig: Der Bot läuft nur, solange die Seite offen ist.

## Kennzahlen

- **PF** (Profit-Faktor) – Gewinne ÷ Verluste, über 1 = profitabel
- **Ohne Top-3-Trades** – PnL ohne die 3 besten Trades; negativ = Gewinn hängt an Glückstreffern
- **Median je Trade** – typischer Trade
- **DD** – größter Rückgang vom Höchststand

## Entwicklung

- `src/engine.js` – Bot-Logik
- `src/ui.html` – Oberfläche
- `node build.js` – baut daraus `index.html` (nicht direkt bearbeiten)
- `sw.js` – Service Worker (bei Änderungen an Icons/Dateien `VERSION` erhöhen)
- `manifest.webmanifest` – App-Name, Icons, Shortcuts, Screenshots
