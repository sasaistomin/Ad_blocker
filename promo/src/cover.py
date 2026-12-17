#!/usr/bin/env python3
"""Обложка 1080×1920: python3 src/cover.py → cover.png"""
import os, pathlib
from playwright.sync_api import sync_playwright
SRC = pathlib.Path(__file__).resolve().parent
with sync_playwright() as p:
    chrome = os.environ.get('CHROME_BIN', '/usr/bin/google-chrome')
    b = p.chromium.launch(executable_path=chrome if os.path.exists(chrome) else None, args=['--allow-file-access-from-files'])
    pg = b.new_page(viewport={'width': 1080, 'height': 1920})
    pg.goto((SRC / 'cover.html').as_uri())
    pg.wait_for_function('window.coverReady === true')
    pg.screenshot(path=str(SRC.parent / 'cover.png'))
    b.close()
print('cover.png')
