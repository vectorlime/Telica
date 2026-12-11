#!/usr/bin/env bash
# `npm run demo` (or `bun run demo`): records a demo video of Telica.
# Starts the app in demo mode (VITE_DEMO=1: src/demo.ts plays a scripted tour and closes the window;
# TELICA_DEMO=1: the app runs on sample maps in a base held in memory, ~/.telica/world.db is not opened),
# records the window with screencapture, then lays the "ambient twist" track over it (no microphone,
# no system sound) and compresses the result for messengers.
#   output: $1 or ~/Desktop/telica-demo.mp4
# Needs: ffmpeg, openmpt123 (brew install ffmpeg libopenmpt), Screen Recording permission for the terminal.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="${1:-$HOME/Desktop/telica-demo.mp4}"
MODULE="$HOME/.telica/music/32376.mod" # "ambient twist" on The Mod Archive, fetched by the app's player
WORK="$(mktemp -d -t telica-demo)"
RAW="$WORK/raw.mov"

for tool in ffmpeg ffprobe openmpt123; do
  command -v "$tool" >/dev/null || { echo "Нужен $tool: brew install ffmpeg libopenmpt"; exit 1; }
done
# the demo starts its own dev server on port 1420 and its own window: only one copy at a time
BUSY="$(pgrep -fl "target/debug/telica( |$)" || true)$(lsof -nP -iTCP:1420 -sTCP:LISTEN 2>/dev/null | tail -n +2 || true)"
if [ -n "$BUSY" ]; then
  echo "Закройте Telica (npm run tauri dev) и повторите: демо запускает своё окно."
  echo "$BUSY"
  exit 1
fi

# window of a process: "x,y,w,h" (points) of its largest on-screen window
window_of() {
  osascript -l JavaScript -e "
    ObjC.import('CoreGraphics');
    const list = ObjC.castRefToObject(\$.CGWindowListCopyWindowInfo(\$.kCGWindowListOptionOnScreenOnly, 0));
    const mine = [];
    for (let i = 0; i < list.count; i++) {
      const w = ObjC.deepUnwrap(list.objectAtIndex(i));
      if (w.kCGWindowOwnerPID === $1 && w.kCGWindowLayer === 0) mine.push(w.kCGWindowBounds);
    }
    mine.sort((a, b) => b.Width * b.Height - a.Width * a.Height);
    mine.length ? [mine[0].X, mine[0].Y, mine[0].Width, mine[0].Height].join(',') : '';
  " 2>/dev/null
}

# the system pointer (CoreGraphics; needs no permission): where it is ("x y"), and moving it
pointer_at() {
  osascript -l JavaScript -e "ObjC.import('CoreGraphics'); const p = \$.CGEventGetLocation(\$.CGEventCreate(null)); Math.round(p.x) + ' ' + Math.round(p.y)" 2>/dev/null || true
}
pointer_to() {
  osascript -l JavaScript -e "ObjC.import('CoreGraphics'); \$.CGWarpMouseCursorPosition(\$.CGPointMake($1, $2)); ''" >/dev/null 2>&1 || true
}

echo "▶ Запуск Telica в режиме демо…"
TELICA_DEMO=1 VITE_DEMO=1 npx tauri dev >"$WORK/app.log" 2>&1 &
DEV=$!
APP=""
# on failure stop what this script started: the app, its dev server (port 1420 was free before) and tauri
cleanup() {
  [ -z "$APP" ] || kill "$APP" 2>/dev/null || true
  for pid in $(lsof -t -nP -iTCP:1420 -sTCP:LISTEN 2>/dev/null); do kill "$pid" 2>/dev/null || true; done
  kill "$DEV" 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 1 600); do
  APP="$(pgrep -f "target/debug/telica" | head -1 || true)"
  [ -n "$APP" ] && break
  kill -0 "$DEV" 2>/dev/null || { echo "Приложение не запустилось, журнал: $WORK/app.log"; exit 1; }
  sleep 0.5
done
[ -n "$APP" ] || { echo "Приложение не запустилось за 5 минут, журнал: $WORK/app.log"; exit 1; }

RECT=""
# the first start after a build can take a while: the dev server prepares the page
for _ in $(seq 1 600); do
  RECT="$(window_of "$APP")"
  [ -n "$RECT" ] && break
  sleep 0.2
done
[ -n "$RECT" ] || { echo "Окно Telica не появилось на экране за 2 минуты, журнал: $WORK/app.log"; exit 1; }
IFS=, read -r WX WY WW WH <<<"$RECT"
# the system pointer goes out of the window (the demo draws its own) and comes back at the end
HOME_PTR="$(pointer_at)"
pointer_to $((WX + WW + 6)) $((WY + WH / 2))

echo "▶ Запись окна ($RECT)…"
screencapture -v -x -R "$RECT" "$RAW" &
REC=$!

# the tour ends when the demo closes the window
while kill -0 "$APP" 2>/dev/null; do sleep 0.3; done
kill -INT "$REC" 2>/dev/null || true
[ -z "$HOME_PTR" ] || pointer_to ${HOME_PTR% *} ${HOME_PTR#* }
wait "$REC" 2>/dev/null || true
wait "$DEV" 2>/dev/null || true
trap - EXIT

[ -s "$RAW" ] || { echo "Запись пуста: дайте терминалу разрешение «Запись экрана»"; exit 1; }
[ -s "$MODULE" ] || { echo "Нет трека $MODULE: плеер приложения не смог его скачать"; exit 1; }

echo "▶ Музыка и сжатие…"
DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$RAW")"
openmpt123 --batch --force --output "$WORK/music.wav" "$MODULE" >/dev/null 2>&1
FADE_OUT="$(awk -v d="$DUR" 'BEGIN { print (d > 4 ? d - 3 : 0) }')"
ffmpeg -y -hide_banner -loglevel error \
  -i "$RAW" -i "$WORK/music.wav" \
  -map 0:v:0 -map 1:a:0 \
  -vf "scale='min(1920,iw)':-2:flags=lanczos,fps=30,format=yuv420p" \
  -c:v libx264 -preset slow -crf 24 -profile:v high \
  -af "afade=t=in:d=2,afade=t=out:st=$FADE_OUT:d=3" \
  -c:a aac -b:a 128k \
  -t "$DUR" -movflags +faststart "$OUT"
rm -rf "$WORK"
echo "✔ Готово: $OUT ($(du -h "$OUT" | cut -f1), $(printf '%.0f' "$DUR") с)"
