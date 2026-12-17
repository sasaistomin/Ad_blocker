#!/usr/bin/env python3
"""
Ad Blocker promo — render.
  python3 src/render.py                 # 1080x1920, 120 fps, 60 s → build/video.mp4 (no audio), build/cues.json, subtitles.srt
Frames are drawn by src/index.html (window.render(t)) in headless Chrome, piped as JPEG to ffmpeg.
One encoded file per scene, joined with the concat demuxer (-c copy).
"""
import argparse, json, os, pathlib, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parent
ROOT = SRC.parent
CHROME = os.environ.get('CHROME_BIN', '/usr/bin/google-chrome')


def open_page(p):
    b = p.chromium.launch(executable_path=CHROME if os.path.exists(CHROME) else None,
                          args=['--allow-file-access-from-files', '--font-render-hinting=none', '--disable-gpu'])
    pg = b.new_page(viewport={'width': 1080, 'height': 1920})
    pg.goto((SRC / 'index.html').as_uri())
    pg.evaluate('window.ready')
    return b, pg


def encode_segment(job):
    i, f0, f1, fps, out, bitrate = job
    tmp = out.with_name(out.stem + '.part.mp4')
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', str(fps), '-c:v', 'mjpeg', '-i', '-',
           '-c:v', 'libx264', '-preset', 'fast', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
           '-b:v', f'{bitrate}M', '-maxrate', f'{bitrate + 2}M', '-bufsize', f'{bitrate * 2}M',
           '-g', str(fps), '-r', str(fps), '-video_track_timescale', str(fps * 100), str(tmp)]
    with sync_playwright() as p:
        b, pg = open_page(p)
        ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        t0 = time.time()
        for f in range(f0, f1):
            pg.evaluate(f'window.render({f / fps})')
            ff.stdin.write(pg.screenshot(type='jpeg', quality=92))
        ff.stdin.close()
        rc = ff.wait()
        b.close()
    if rc != 0:
        raise SystemExit(f'ffmpeg failed on segment {i}')
    tmp.rename(out)
    return i, f1 - f0, time.time() - t0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fps', type=int, default=120)
    ap.add_argument('--bitrate', type=int, default=10, help='Mbit/s')
    ap.add_argument('--workers', type=int, default=2)
    ap.add_argument('--out', default=str(ROOT / 'build'))
    ap.add_argument('--only', type=int, nargs='*', help='re-render only these scene indexes')
    a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)

    # данные для звука и субтитров
    with sync_playwright() as p:
        b, pg = open_page(p)
        data = pg.evaluate('({cues: window.CUES, subs: window.SUBS_OUT, dur: window.DUR, k: window.K, bounds: window.BOUNDS})')
        b.close()
    (out / 'cues.json').write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
    write_srt(data['subs'], ROOT / 'subtitles.srt')

    BOUNDS = data['bounds']
    jobs = []
    for i in range(len(BOUNDS) - 1):
        f0, f1 = round(BOUNDS[i] * a.fps), round(BOUNDS[i + 1] * a.fps)
        seg = out / f'seg{i}.mp4'
        if a.only is None or i in a.only:
            jobs.append((i, f0, f1, a.fps, seg, a.bitrate))
    jobs.sort(key=lambda j: -(j[2] - j[1]))
    with ProcessPoolExecutor(a.workers) as ex:
        for i, n, dt in ex.map(encode_segment, jobs):
            print(f'scene {i}: {n} frames in {dt:.0f}s', flush=True)
    lst = out / 'concat.txt'
    lst.write_text(''.join(f"file 'seg{i}.mp4'\n" for i in range(len(BOUNDS) - 1)))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', str(lst), '-c', 'copy', str(out / 'video.mp4')], check=True)
    print('video:', out / 'video.mp4')


def write_srt(subs, path):
    def ts(x):
        ms = round(x * 1000)
        return f'{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'
    lines = []
    for n, s in enumerate(subs, 1):
        lines += [str(n), f"{ts(s['a'])} --> {ts(s['b'])}", s['text'].replace('*', ''), '']
    path.write_text('\n'.join(lines), encoding='utf-8')


if __name__ == '__main__':
    main()
