#!/bin/sh
# Сводит видео со звуком в ad-blocker-promo-1080x1920.mp4.
# Видео берётся из build/video.mp4 (после render.py), а если его нет — из уже готового ролика.
# Если рядом лежит voice.wav — добавляет озвучку и приглушает под ней музыку. Кадры не перерисовываются.
set -eu
cd "$(dirname "$0")"
OUT=ad-blocker-promo-1080x1920.mp4
SRCV=build/video.mp4
[ -f "$SRCV" ] || SRCV="$OUT"
TMP=build/.mux.part.mp4
if [ -f voice.wav ]; then
  ffmpeg -y -loglevel error -i "$SRCV" -i build/music.wav -i build/sfx.wav -i voice.wav -filter_complex \
    "[3:a]aresample=48000,pan=stereo|c0=c0|c1=c0,asplit=2[v1][v2];[1:a]volume=0.7[m];[m][v1]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=350[md];[md][2:a][v2]amix=inputs=3:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]" \
    -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -movflags +faststart -t 60 "$TMP"
else
  ffmpeg -y -loglevel error -i "$SRCV" -i build/mix.wav -map 0:v -map 1:a \
    -af "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000" -c:v copy -c:a aac -b:a 192k -movflags +faststart -shortest "$TMP"
fi
mv "$TMP" "$OUT"
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,bit_rate:format=duration,bit_rate -of default=nw=1 "$OUT"
