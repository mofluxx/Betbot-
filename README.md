# MemeSniper Pro · Paper

Paper-Trading-Bot für neue Pump.fun-Launches auf Solana. **Nur simulierte Trades – kein echtes Geld.**

Zwei Versionen:

| Version | Ordner | Läuft wenn App zu ist? |
|---|---|---|
| Browser-Version | `index.html` (GitHub Pages) | ❌ nur solange der Tab offen ist |
| **Server-Version** | `server/` | ✅ 24/7 |

Beide nutzen dieselbe Engine (`server/engine.js`) und dieselbe Team-Oberfläche (`server/public/index.html`).
Nach Änderungen die Browser-Version neu bauen: `node server/build-local.js`

## Server-Version starten

Voraussetzung: Node.js 18 oder neuer.

```bash
git clone https://github.com/mofluxx/Betbot-.git
cd Betbot-/server
npm install
PASSWORD=deinPasswort npm start
```

Dann am Handy öffnen: `http://<IP-des-Servers>:3000` → Passwort eingeben.

Umgebungsvariablen:

| Variable | Standard | Bedeutung |
|---|---|---|
| `PASSWORD` | leer | Passwort für die App (**unbedingt setzen**) |
| `PORT` | 3000 | Port der Web-App |
| `MODE` | live | `demo` = Zufallsdaten zum Testen |
| `DATA_DIR` | `server/data` | Hier wird der Stand gespeichert (`state.json`) |

### Dauerhaft laufen lassen (auch nach Neustart)

```bash
sudo npm install -g pm2
PASSWORD=deinPasswort pm2 start bot.js --name memesniper
pm2 save
pm2 startup        # angezeigten Befehl einmal ausführen
pm2 logs memesniper  # Logs ansehen
```

### Wo hosten?

- **Oracle Cloud „Always Free“** – kostenlose VM (Ubuntu). Kreditkarte nur zur Verifizierung.
  Port 3000 freigeben: in der *Security List* (Ingress, TCP 3000) **und** auf der VM:
  `sudo iptables -I INPUT -p tcp --dport 3000 -j ACCEPT && sudo netfilter-persistent save`
- **Raspberry Pi / alter PC zu Hause** – kostenlos, nur im WLAN erreichbar (von unterwegs z. B. per Tailscale).
- **Railway / Render (bezahlt, ca. 5 $/Monat)** – Root-Verzeichnis `server`, Start `npm start`, `PASSWORD` als Variable,
  Volume auf `/app/server/data` damit der Stand Neustarts überlebt.

## Strategie

- 4 Strategien laufen parallel mit eigenem Spielgeld-Konto: Momentum, Früh-Sniper, Spät-Momentum, Konservativ
- Einstieg nur bei: passendem Alter + Market Cap, genug Käufern, Käufe > Verkäufe, Netto-Zufluss, kein Holder zu groß, Dev hat nicht verkauft
- Ausstieg: Start-Stop-Loss → Trailing Stop → Teilverkauf (+100 %) → Break-even + weiter Trailing; sofort raus bei Dev-Verkauf oder fehlendem Momentum
- Realistisch: Ausführungsverzögerung, Slippage, Pump-Gebühr, Priority Fee, Tagesverlust-Limit
