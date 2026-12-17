#!/usr/bin/env python3
"""Snapshots of chosen moments for review: python3 frames.py OUTDIR t1 t2 ..."""
import sys, pathlib
from playwright.sync_api import sync_playwright
src = pathlib.Path(__file__).resolve().parent / 'index.html'
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--allow-file-access-from-files', '--font-render-hinting=none'])
    pg = b.new_page(viewport={'width': 1080, 'height': 1920})
    errs = []
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(src.as_uri()); pg.evaluate('window.ready')
    for a in sys.argv[2:]:
        t = float(a)
        pg.evaluate(f'window.render({t})')
        pg.screenshot(path=str(out / f'f_{t:05.2f}.jpg'), type='jpeg', quality=85)
    print('\n'.join(errs[:20]) or 'no errors')
    b.close()
