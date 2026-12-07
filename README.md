# MemeSniper Team · Paper

Paper-Trading-Bot für neue Pump.fun-Launches auf Solana – läuft lokal im Browser (Handy oder PC).
**Nur simulierte Trades – kein echtes Geld.**

App: https://mofluxx.github.io/Betbot-/

**Neu: AktienBot** (US-Aktien & ETFs, Paper-Trading): https://mofluxx.github.io/Betbot-/aktien/
Strategien: Opening-Range-Breakout, Trendfolge (EMA), VWAP-Reversion, RSI-Pullback · Positionsgröße nach Risiko ·
alles verkauft vor Börsenschluss · Live-Kurse über kostenlose Alpaca-API-Keys (IEX), Demo-Börse ohne Keys.
Quellen: `aktien/src/`, bauen mit `node aktien/build.js`.

Installierbar als App (PWA): Home-Bildschirm-Icon, Vollbild, Startbildschirm, offline nutzbar (Demo),
Update-Hinweis, Benachrichtigungen bei Trades, Shortcuts (Dashboard, Trades, Team-Chat, Analytics).

## So funktioniert's

Wie ein echter Trading-Bot (Trojan, BonkBot …), nur mit Spielgeld:

1. **Konto wählen** – Demo (Zufallsdaten) oder Live (echte Pump.fun-Daten)
2. **Strategie wählen** – genau eine ist aktiv (Tab „Strategie“), Einstellungen nach Kauf, Zeitfenster, Momentum, Sicherheit, Verkauf
3. **Bot starten** – eine Wallet (Standard 5 ◎), alle Trades laufen über sie

**Schatten-Test:** Die anderen Strategien laufen unsichtbar mit Standard-Einstellungen und eigenem Spielgeld mit.
Der Coach meldet, wenn ein Wechsel sich lohnen würde. Kein Einfluss auf deine Wallet.

### Profi-Werkzeuge

- **Filter-Statistik** – was wurde aus abgelehnten Coins (×2/×5 danach)? Zeigt zu strenge Filter
- **Feintuning-Labor** – deine Strategie läuft mit leicht veränderten Werten (Stop Loss, Trailing) mit, Übernehmen per Klick
- **Dev-Blacklist** – Devs, die gerugt haben, und Serien-Launcher werden gesperrt
- **Einstieg:** Dip-Kauf, Beschleunigung, Holder-Wachstum, Socials-Check, Markt-Filter, Einsatz nach Qualität
- **Ausstieg:** Gewinnleiter (2 Stufen), Verkaufsdruck-Ausstieg, Zeit-Trailing
- **Risiko:** Tageslimit, Verlustserien-Bremse
- **Kostenzähler** für PumpPortal-Trade-Daten im Live-Modus

### Strategien

- **Momentum Pro** (Risiko mittel) – kauft bei echtem Geldzufluss, sauberer Holder-Verteilung, ohne Bundle/Bots
- **Graduation-Play** (Risiko niedrig) – kauft kurz vor der Graduierung (~230–340 ◎ MC), verkauft vor der Migration
- **Smart Money** (Risiko mittel) – kauft, wenn bewährte Wallets einsteigen (lernt selbst)
- **Früh-Sniper** (Risiko sehr hoch) – kauft in den ersten Sekunden ohne Profi-Filter

## Das Bot-Team

6 Bots arbeiten für deine Strategie und schreiben im Team-Chat:

- **Scout** – meldet neue Launches, lernt Smart-Money-Wallets
- **Analyst** – prüft Momentum, Holder, Dev, Bundle, Bots
- **Risiko-Manager** – gibt Einsätze frei (Plätze, Guthaben, Tageslimit)
- **Händler** – Ausführung mit Verzögerung, Gebühr, Preiswirkung
- **Wächter** – Trailing Stop, Teilverkauf, Break-even, Notausstieg bei Dev-Verkauf
- **Coach** – Auswertung + Schatten-Test alle 5 Min.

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
