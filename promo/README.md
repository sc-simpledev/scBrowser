# The film

[scTerra-1.3.0.mp4](scTerra-1.3.0.mp4): 60 seconds, 1920 by 1080 at 60 frames a second, cut to 1.3.0 and made here from start to finish by these files. Every new version of it stays in the repository's history for good, so replace it only for a film worth keeping.

| File | What it does |
|---|---|
| `../e2e/promo-capture.spec.ts` | Photographs the real scTerra at twice its size: a picture for every letter typed and every few words of a reply, and four screens in every look, light and dark |
| `film.html`, `film.js` | The film as a page. `seek(t)` draws the frame at `t` seconds, and the timings, words, camera and colours are lists at the top |
| `render.mjs` | Draws the frames, or a few moments to look at |
| `music.py` | The soundtrack, worked out from nothing, so it has no licence. It reads the clicks and cuts from `cues.json`, which `render.mjs` writes |

The replies come from the tests' stand-in AI server, and the articles, logins and VPN places are made up.

## Making it

Needs Linux with Xvfb, ffmpeg, and Python with NumPy. Build first (`pnpm build`), then, with `OUT` a folder outside the repository:

```bash
Xvfb :97 -screen 0 2880x1800x24 &
DISPLAY=:97 TZ=Australia/Sydney SCB_PROMO_OUT=$OUT/pictures npx playwright test e2e/promo-capture.spec.ts --workers 1
```

Pick a `TZ` where it's mid-morning, as the pictures show the time. `SCB_SERIF` can name a woff2 for the articles (they used `node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2`); without it they're in Georgia. Its tests can run at the same time on displays of their own (`-g` picks one), but only one may use the VPN's. Then:

```bash
for i in 0 1 2 3; do node promo/render.mjs $OUT/pictures $OUT/frames all $i 4 & done; wait
python3 promo/music.py $OUT/frames/cues.json $OUT/music.wav
ffmpeg -framerate 60 -i $OUT/frames/%05d.png -i $OUT/music.wav -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset slow -crf 21 -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 192k -movflags +faststart promo/scTerra-1.3.0.mp4
```

`CHROMIUM` names a browser for `render.mjs` where Playwright's own isn't installed. To look at a few moments first: `node promo/render.mjs $OUT/pictures $OUT/look 1.2,6.5,14`.
