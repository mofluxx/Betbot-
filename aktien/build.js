// Baut aktien/index.html aus aktien/src/engine.js + aktien/src/ui.html + ../src/bots.json
// Aufruf: node build.js
const fs = require('fs'), path = require('path');
const ui = fs.readFileSync(path.join(__dirname, 'src/ui.html'), 'utf8');
const imgs = fs.readFileSync(path.join(__dirname, '..', 'src/bots.json'), 'utf8');
const eng = fs.readFileSync(path.join(__dirname, 'src/engine.js'), 'utf8');
const adapter = `
window.MS_ENGINE = (() => {
  const KEY = 'ak_state';
  const WS = function (url) {
    const w = new WebSocket(url);
    w.on = (ev, fn) => w.addEventListener(ev, ev === 'message' ? e => fn(e.data) : ev === 'error' ? () => fn({ message: 'Verbindungsfehler' }) : () => fn());
    w.terminate = () => w.close();
    return w;
  };
  return createEngine({
    load: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } },
    save: st => localStorage.setItem(KEY, JSON.stringify(st)), // Fehler (Speicher voll) gehen an die Engine, die kürzt dann
    WS, log: () => {},
  });
})();`;
const i = ui.indexOf('<script>');
const out = ui.slice(0, i).replace('<!DOCTYPE html>\n', '<!DOCTYPE html>\n<!-- AUTOMATISCH ERZEUGT – nicht direkt bearbeiten. Quellen: aktien/src/engine.js + aktien/src/ui.html, dann: node aktien/build.js -->\n')
  + '<script>\n' + eng.replace(/<\/script/gi, '<\\/script') + adapter + '\n</script>\n' + ui.slice(i);
fs.writeFileSync(path.join(__dirname, 'index.html'), out.replace('/*BOTIMG*/{}', imgs));
console.log('index.html gebaut');
