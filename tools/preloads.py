#!/usr/bin/env python3
"""Keeps the list of files in index.html right: every module the app starts with, asked for at once.

Without the list the browser finds them one layer after the other (main.js, what that needs, what those need, …), and on a
phone each layer costs a round trip. Run it after adding, removing or renaming an import:

    python3 tools/preloads.py          writes the list
    python3 tools/preloads.py --check  only says whether it is right (exit code 1 when it is not)
"""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
START, END = '  <!-- the modules, all at once: tools/preloads.py -->\n', '  <!-- /modules -->\n'


def modules():
    found = ['main.js']
    for name in found:
        code = (ROOT / 'js' / name).read_text()
        for dep in re.findall(r"^\s*(?:import|export)\b[^'\"`;]*?\bfrom\s*'\./([\w./-]+\.js)'|^\s*import\s*'\./([\w./-]+\.js)'", code, re.M):
            dep = dep[0] or dep[1]
            if dep not in found:
                found.append(dep)
    return found


page = ROOT / 'index.html'
html = page.read_text()
a, z = html.index(START) + len(START), html.index(END)
right = ''.join(f'  <link rel="modulepreload" href="js/{m}" />\n' for m in modules())
if html[a:z] == right:
    print(f'index.html is right: {len(modules())} modules')
elif '--check' in sys.argv:
    sys.exit('index.html does not list the modules the app starts with: run python3 tools/preloads.py')
else:
    page.write_text(html[:a] + right + html[z:])
    print(f'index.html now lists {len(modules())} modules')
