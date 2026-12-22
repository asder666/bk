"""Generate one self-contained, network-free HTML file from the app."""
import base64
import re
from pathlib import Path

root = Path(__file__).resolve().parent

def uri(name):
    content = (root / "assets" / name).read_bytes()
    return "data:image/svg+xml;base64," + base64.b64encode(content).decode("ascii")

html = (root / "index.html").read_text(encoding="utf-8")
css = (root / "assets/styles.css").read_text(encoding="utf-8")
js = (root / "assets/js/app.js").read_text(encoding="utf-8")

# A local file cannot register a service worker or authenticate with Google.
# Keep the offline copy isolated even if the file is opened under HTTP.
js = js.replace('import * as cloud from "./cloud.js";', '')
def remove_between(start, end):
    global js
    i = js.index(start)
    js = js[:i] + js[js.index(end, i):]

remove_between('  cloud.schedulePush(', '\n')
remove_between('  if (location.protocol !== "file:") cloud.init', '  if (data.timer) {')
remove_between('  if ("serviceWorker" in navigator', '\n}')
remove_between('/* ---------- cloud ----------', '/* ---------- adjustment')
remove_between('    case "cloud-sheet":', '    case "name-sheet":')
remove_between('        ${setting(ICON.cloud,', '\n      </section>')
js = js.split("\nexport {")[0]
js = js.replace('Данные в этом браузере','Автономная версия')
css = css.replace('url(valley.svg)', 'url(' + uri('valley.svg') + ')')
html = re.sub(r'<link rel="(?:manifest|apple-touch-icon)".*?\n','',html)
html = html.replace('<meta charset="UTF-8">','''<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">''')
html = html.replace('assets/icon.svg',uri('icon.svg'))
html = html.replace('<link rel="stylesheet" href="assets/styles.css">', '<style>\n' + css + '</style>')
html = html.replace('<script type="module" src="assets/js/app.js"></script>', '<script>\n(() => {\n"use strict";\n' + js + '\n})();\n</script>')
assert 'cloud.' not in js and 'old.html' not in js
(root / "BK-Shift.html").write_text(html, encoding="utf-8")
