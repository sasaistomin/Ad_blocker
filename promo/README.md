# Ad Blocker: промо-ролик (Reels / TikTok)

В кадре продукт называется «Ad Blocker» (`window.BRAND` в `src/data.js`), ссылка — `github.com/sasaistomin/Ad_blocker`.

| Файл | Что это |
|---|---|
| `ad-blocker-promo-1080x1920.mp4` | Готовый ролик: 1080×1920, 120 fps, H.264 + AAC, 60 с |
| `cover.png` | Обложка 1080×1920 |
| `subtitles.srt` | Субтитры (в ролик они вшиты, этот файл отдельно) |
| `script.md` | Раскадровка по секундам |
| `voiceover.txt` | Текст озвучки с таймкодами |
| `caption.txt` | Подпись к посту и хештеги |
| `src/` | Исходники анимации (HTML/CSS/JS) и скрипты сборки |

## Как собрано
- `src/index.html` + `src/app.js` — все сцены на одной детерминированной временной шкале: `window.render(t)` рисует кадр для момента `t`. Тексты, тайминги и субтитры лежат в `src/data.js`.
- Интерфейс расширения в кадре **настоящий**. `src/build_vendor.py` берёт `popup/popup.html`, `popup/popup.css`, `pages/blocked.*` и `icons/icon.svg` из проекта, изолирует CSS (`.pp`, `.bp`) и кладёт копии в `src/vendor/`. Исходники расширения не меняются.
- Шрифты: Roboto Condensed (входит в цепочку `--display` из popup.css), Inter, JetBrains Mono (OFL, `src/fonts/`).
- Звук синтезирован с нуля в `src/audio.py`: бит 88 BPM и щелчки по таймкодам сцен. Чужих семплов нет.
- Темп: сцены описаны на 44-секундной шкале, а `window.K` в `src/data.js` растягивает всё время (кадр, субтитры, звук). Сейчас `K = 60/44`, то есть ролик длится 60 с. Чтобы сделать его быстрее или медленнее, поменяйте `K` и пересоберите.

## Пересобрать
Нужны Python 3 с `playwright`, `numpy`, `scipy`, а также Chrome или Chromium и ffmpeg.

```sh
cd promo
python3 src/build_vendor.py ..          # 1. подтянуть актуальный UI расширения
python3 src/render.py --fps 120         # 2. кадры → build/video.mp4, subtitles.srt, build/cues.json
python3 src/audio.py                    # 3. музыка и эффекты → build/mix.wav
sh mux.sh                               # 4. сведение → ad-blocker-promo-1080x1920.mp4
python3 src/cover.py                    # обложка → cover.png
```
Посмотреть кадр в браузере: `src/index.html?t=12.5`, проиграть: `src/index.html?play`. Путь к Chrome задаётся переменной `CHROME_BIN`.

## Озвучка
- `voice_clean_full.wav` — исходная запись после очистки: вступление в начале обрезано, фоновый гул и шум убраны (≈ −23 дБ), голос выровнен по громкости.
- `voice.wav` — та же запись, нарезанная на 22 фразы и разложенная по таймкодам субтитров (длина 60 с). Именно её использует `mux.sh`: голос вмонтирован в ролик, а музыка под ним приглушается.
- В `src/data.js` у каждого субтитра есть поле `v` — длительность фразы в записи. По нему подсветка слов идёт в темпе речи.

Новая запись: положите её как `voice.wav` (уже нарезанную под таймкоды из `voiceover.txt`) и запустите `sh mux.sh`. Свою музыку можно подставить так же: замените `build/music.wav` и запустите `sh mux.sh`.
