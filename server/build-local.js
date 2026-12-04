// Baut die Browser-Version (../index.html) aus engine.js + public/index.html
// Aufruf: node build-local.js
const fs = require('fs'), path = require('path');
const ui = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
const eng = fs.readFileSync(path.join(__dirname, 'engine.js'), 'utf8');
const adapter = `
window.MS_ENGINE = (() => {
  const KEY = 'ms3_state';
  const WS = function (url) {
    const w = new WebSocket(url);
    w.on = (ev, fn) => w.addEventListener(ev, ev === 'message' ? e => fn(e.data) : ev === 'error' ? () => fn({ message: 'Verbindungsfehler' }) : () => fn());
    w.terminate = () => w.close();
    return w;
  };
  return createEngine({
    load: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } },
    save: st => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} },
    WS, log: () => {},
  });
})();`;
const i = ui.indexOf('<script>');
const out = ui.slice(0, i).replace('<!DOCTYPE html>\n', '<!DOCTYPE html>\n<!-- AUTOMATISCH ERZEUGT aus server/ – nicht direkt bearbeiten, sondern: node server/build-local.js -->\n') + '<script>\n' + eng.replace(/<\/script/gi, '<\\/script') + adapter + '\n</script>\n' + ui.slice(i);
fs.writeFileSync(path.join(__dirname, '..', 'index.html'), out.replace('<title>MemeSniper Team</title>', '<title>MemeSniper Team · Browser</title>'));
console.log('index.html gebaut');
