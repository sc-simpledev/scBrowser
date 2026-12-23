/**
 * The film, 29 seconds at 60 frames a second and 120 beats a minute, so half a second is a beat and
 * every cut lands on one. `seek(t)` draws the frame at `t` seconds and nothing else moves it, so a
 * frame is the same whenever it's drawn. The pictures of scTerra come from e2e/promo-capture.spec.ts:
 * real windows, photographed at each letter typed and every few words of a reply.
 */
const LENGTH = 29
const $ = (html) => {
  const box = document.createElement('div')
  box.innerHTML = html.trim()
  return document.getElementById('stage').appendChild(box.firstChild)
}

// ---- Time

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = {
  line: (t) => t,
  out: (t) => 1 - (1 - t) ** 4,
  in: (t) => t ** 3,
  both: (t) => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2),
  soft: (t) => t * t * (3 - 2 * t)
}
/** From 0 to 1 between two times. */
const span = (t, from, to, how = 'both') => ease[how](clamp((t - from) / (to - from)))
const mix = (a, b, k) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k)
/** Moves through [time, value, how] stops. `how` is how it gets there, over `over` seconds before the time. */
function path(t, stops) {
  let value = stops[0][1]
  for (const [at, next, over = 0.7, how = 'both'] of stops.slice(1)) if (t > at - over) value = mix(value, next, span(t, at - over, at, how))
  return value
}

// ---- What plays when. The sound reads these too (cues.json, written by render.mjs).

/** Pictures from one part, `from` to `to`, played evenly between two times. */
const plays = [
  ['address', 1, 1, 0, 2.35], ['address', 2, 26, 2.35, 3.5], ['address', 27, 27, 3.62, 6],
  ['summary', 0, 0, 6, 6.45], ['summary', 1, 1, 6.45, 6.75], ['summary', 2, 20, 6.75, 7.6], 
  // The reply arriving, less the pictures where a citation is only half there.
  ['summary', 21, 21, 7.72, 7.77], ['summary', 23, 34, 7.77, 8.42], ['summary', 39, 42, 8.42, 8.64], ['summary', 45, 53, 8.64, 9.12], ['summary', 56, 62, 9.12, 9.50], ['summary', 63, 63, 9.5, 10],
  ['cited', 0, 0, 10, 10.1], ['cited', 0, 30, 10.1, 10.85], ['cited', 30, 30, 10.85, 12],
  ['report', 0, 0, 12, 12.4], ['report', 1, 22, 12.4, 13.15], ['report', 23, 26, 13.25, 13.45], ['report', 27, 49, 13.45, 15], ['report', 50, 50, 15, 16],
  ['code', 0, 0, 16, 16.35], ['code', 1, 25, 16.35, 17.1], ['code', 26, 43, 17.2, 18.3], ['code', 44, 44, 18.3, 18.85], ['code', 45, 45, 18.85, 20],
  ['focus', 1, 41, 20, 20.85], ['focus', 41, 41, 20.85, 21],
  ['vpn', 0, 0, 21, 21.28], ['vpn', 1, 1, 21.28, 21.5], ['vpn', 10, 10, 21.5, 22],
  ['passwords', 0, 0, 22, 23], ['briefs', 0, 0, 23, 24],
  ['themes', 0, 0, 24, 24.5], ['themes', 1, 1, 24.5, 25],
  // Ember, ocean, forest, iris, rose, and home to teal: light and dark in turn, twice a beat.
  ['themes', 2, 2, 25, 25.25], ['themes', 5, 5, 25.25, 25.5], ['themes', 6, 6, 25.5, 25.75], ['themes', 9, 9, 25.75, 26.4]
]
const clicks = [6.42, 10, 18.82, 21.25]
const sends = [3.55, 7.65, 13.2, 17.15]
const typing = [[2.35, 3.5, 25], [6.75, 7.6, 19], [12.4, 13.15, 22], [16.35, 17.1, 25]]
const wipes = [2, 6, 12, 16, 20, 21, 22, 23, 24, 26]
const cues = { length: LENGTH, clicks, sends, typing, wipes, ticks: [20, 20.85], flips: [24.5, 25, 25.25, 25.5, 25.75] }

function picture(t) {
  let name = null
  for (const [part, from, to, start, end] of plays) {
    if (t < start) break
    name = `${part}/${String(Math.min(to, from + Math.floor(clamp((t - start) / (end - start)) * (to - from + 1)))).padStart(3, '0')}`
  }
  return name
}

// ---- Colours: the stage takes a new one from its square corner, on the beat.

const C = { page: '#ffffff', accent: '#1b7479', deep: '#0d4548', soft: '#d3e8e8', tile: '#6cc5c8', ink: '#14201f' }
const floors = [
  [0, C.page], [2, C.accent], [6, C.soft], [12, C.deep], [16, C.ink], [20, C.tile], [21, C.accent], [22, C.soft], [23, C.deep], [24, C.soft],
  [24.5, '#0b1211'], [25, '#8f4425'], [25.25, '#102a4a'], [25.5, '#2f6b3f'], [25.75, '#2c2358'], [26, C.page]
]
const dark = (colour) => ![C.page, C.soft, C.tile].includes(colour)

// ---- The window on the stage: where it sits [x, y, width, height], and what it looks at [x, y, zoom],
// ---- the last in the window's own pixels (1440 by 900).

const WHOLE = [624, 165, 1200, 750]
const RIGHT = [742, 96, 1082, 888]
const LEFT = [96, 96, 1082, 888]
const LOW = [241, 318, 1437, 900]
const tileStops = [
  [2, [624, 1130, 1200, 750]], [2.75, WHOLE, 0.75, 'out'],
  [6.3, LEFT, 0.6], [12.3, RIGHT, 0.6], [16.3, LEFT, 0.6], [20.15, RIGHT, 0.4],
  [24.25, LOW, 0.5], [26.3, [241, 1130, 1437, 900], 0.4, 'in']
]
const lookStops = [
  [2, [505, 250, 1.5]], [4.55, [720, 450, 0.8335], 0.95],
  [6.3, [880, 420, 1.0], 0.6], [7, [1125, 640, 1.72], 0.6], [8.0, [1125, 300, 1.72], 0.45], [10.75, [655, 400, 1.3], 0.8], [12, [657, 505, 1.5], 1.35, 'soft'],
  [12.3, [985, 400, 1.3], 0.5], [13.65, [960, 383, 1.16], 0.5], [14.65, [1121, 320, 1.6], 0.8], [16, [1121, 600, 1.6], 1.35, 'soft'],
  [16.3, [972, 558, 1.3], 0.5], [17.75, [972, 345, 1.3], 0.6], [18.6, [972, 558, 1.3], 0.6], [19.3, [969, 386, 1.15], 0.55],
  // The quick shots cut with their pictures rather than moving to them.
  [20, [727, 345, 1.92], 0.001], [20.99, [727, 345, 2.08], 0.9, 'soft'],
  [21, [943, 411, 1.08], 0.001], [21.99, [947, 404, 1.1], 0.9, 'soft'],
  [22, [943, 411, 1.08], 0.001], [22.99, [947, 404, 1.1], 0.9, 'soft'],
  [23, [660, 395, 1.33], 0.001], [24, [660, 410, 1.4], 0.9, 'soft'],
  [24.25, [720, 450, 1.0], 0.5]
]
/** The pointer, in the window's pixels: it comes and goes with what it presses. */
const pointerStops = [
  { from: 6, to: 7.1, stops: [[6, [1080, 330]], [6.38, [1262, 25], 0.38], [7.1, [1290, 90], 0.5]] },
  { from: 9.35, to: 10.9, stops: [[9.35, [1330, 520]], [9.92, [1165, 358], 0.5], [10.9, [1120, 420], 0.7]] },
  { from: 18.25, to: 19.3, stops: [[18.25, [1050, 560]], [18.76, [1226, 748], 0.48], [19.3, [1250, 640], 0.5]] },
  { from: 21, to: 21.75, stops: [[21, [1180, 330]], [21.22, [1346, 209], 0.22], [21.75, [1330, 290], 0.4]] }
]

// ---- Words. Each line rises into place behind a mask, as the website's reel does.

const at = { right: 96, left: 1262 }
const words = [
  { from: 0.12, to: 1.72, x: 96, y: 372, size: 158, lines: ['Browse the', 'World'] },
  { from: 2.35, to: 5.72, x: at.right, y: 372, size: 96, lines: ['Browsing', 'without the', 'clutter.'] },
  { from: 6.25, to: 9.75, x: at.left, y: 372, size: 96, lines: ['Ask about', 'the page', 'you’re on.'] },
  { from: 10.05, to: 11.72, x: at.left, y: 372, size: 96, lines: ['Then see', 'where it', 'says so.'] },
  { from: 12.25, to: 15.72, x: at.right, y: 372, size: 96, lines: ['Turn it', 'into a', 'report.'] },
  { from: 16.25, to: 18.75, x: at.left, y: 372, size: 96, lines: ['Fix the code', 'in your own', 'folder.'] },
  { from: 18.9, to: 19.75, x: at.left, y: 372, size: 96, lines: ['Keep only', 'what you', 'like.'] },
  { from: 20.02, to: 20.98, x: at.right, y: 452, size: 150, lines: ['Focus.'], quick: true },
  { from: 21.02, to: 21.98, x: at.right, y: 452, size: 150, lines: ['VPN.'], quick: true },
  { from: 22.02, to: 22.98, x: at.right, y: 452, size: 108, lines: ['Passwords.'], quick: true },
  { from: 23.02, to: 23.98, x: at.right, y: 452, size: 150, lines: ['Briefs.'], quick: true },
  { from: 24.12, to: 25.98, x: 240, y: 104, size: 132, lines: ['Light, dark, yours.'] },
  { from: 26.28, to: 40, x: 90, y: 262, size: 232, lines: ['scTerra'] },
  { from: 26.5, to: 40, x: 96, y: 528, size: 76, lines: ['Browse the World.'] }
]

// ---- The stage

const floorA = $('<div class="floor"></div>')
const planetCanvas = $('<canvas id="planet"></canvas>')
const floorB = $('<div class="floor"></div>')
const tile = $('<div id="tile"><img id="shot"><div id="ring"></div><svg id="pointer" viewBox="0 0 24 24"><path fill="#14201f" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" d="M5 3l14 9-6 1.5L10 20z"/></svg></div>')
const [shot, ring, pointer] = tile.children
const dot = $('<div id="dot"></div>')
const texts = words.map((word) => {
  const el = $(`<div class="words">${word.lines.map((line) => `<span><span>${line}</span></span>`).join('')}</div>`)
  Object.assign(el.style, { left: `${word.x}px`, top: `${word.y}px`, fontSize: `${word.size}px` })
  return el
})
const close = $('<div id="close"><div class="sc-btn sc-btn--primary">terra.scspace.app</div><span>For Linux, Windows and macOS</span></div>')
close.style.top = '682px'
const planet = window.scPlanet(planetCanvas)

const DOT = 30
let dotHome = null
let shown = ''

async function seek(t) {
  // The floor, and the new one growing out of the top left corner.
  let i = floors.length - 1
  while (floors[i][0] > t) i--
  const [since, colour] = floors[i]
  const takes = since === 24.5 ? 0.12 : since >= 20 && since < 26 ? 0.22 : 0.5
  const grown = i < 2 ? 1 : span(t, since, since + takes, 'out')
  floorA.style.background = i ? floors[i - 1][1] : colour
  floorB.style.background = colour
  floorB.style.display = i === 0 ? 'none' : 'block'
  floorB.style.clipPath = grown >= 1 ? 'none' : `inset(0 ${(1 - grown) * 100}% ${(1 - grown) * 100}% 0 round 0 90px 90px 90px)`

  // The planet: beside the first words and the last.
  const ends = t >= 26
  planetCanvas.style.display = t < 2 || ends ? 'block' : 'none'
  planetCanvas.style.zIndex = ends ? 1 : 0
  if (t < 2) {
    const rise = span(t, 0, 0.9, 'out')
    planet([mix(3.5, 3.05, span(t, 0, 2, 'soft')), 0.5, -0.05 - 0.1 * (1 - rise), -0.35, 0.55, 0.8, mix(0.6, 1, rise)], 6.35 + t * 0.16)
  } else if (ends) {
    const rise = span(t, 26.1, 27.3, 'out')
    planet([3.05, 0.56, -0.05 - 0.55 * (1 - rise), -0.35, 0.55, 0.8, 1], 7.0 + (t - 26) * 0.12)
    planetCanvas.style.clipPath = floorB.style.clipPath
  }

  // The full stop after "World", which is scStudios' own shape, opens up into the first scene.
  if (!dotHome) {
    const line = texts[0].children[1].firstChild
    const range = document.createRange()
    range.selectNodeContents(line)
    const box = range.getBoundingClientRect()
    dotHome = { x: box.right + 10, y: texts[0].getBoundingClientRect().top + 2 * 158 * 1.04 - DOT - 34 }
  }
  const pop = span(t, 0.75, 1.1, 'out')
  const open = span(t, 1.5, 2.02, 'in')
  dot.style.display = t < 2.02 ? 'block' : 'none'
  const full = 2600
  const size = mix(DOT * pop, full, open)
  Object.assign(dot.style, {
    left: `${mix(dotHome.x, -300, open)}px`,
    top: `${mix(dotHome.y + DOT * (1 - pop), -700, open)}px`,
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: `0 ${size * 0.34}px ${size * 0.34}px ${size * 0.34}px`,
    zIndex: 5
  })

  // The window.
  const name = picture(t)
  const box = path(t, tileStops)
  const visible = t >= 2 && t < 26.5
  tile.style.display = visible ? 'block' : 'none'
  tile.style.zIndex = 3
  if (visible) {
    const [x, y, w, h] = box
    const [cx, cy, zoom] = path(t, lookStops)
    Object.assign(tile.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, borderRadius: '0 40px 40px 40px' })
    // Never past the window's own edges.
    const px = clamp(cx, w / 2 / zoom, Math.max(w / 2 / zoom, 1439 - w / 2 / zoom))
    const py = clamp(cy, h / 2 / zoom, Math.max(h / 2 / zoom, 899 - h / 2 / zoom))
    const left = w / 2 - px * zoom
    const top = h / 2 - py * zoom
    shot.style.transform = `translate(${left}px, ${top}px) scale(${zoom})`
    if (name !== shown) {
      shot.src = `/pictures/${name}.png`
      await shot.decode()
      shown = name
    }
    const move = pointerStops.find((one) => t >= one.from && t < one.to)
    pointer.style.display = move ? 'block' : 'none'
    ring.style.display = 'none'
    if (move) {
      const [mx, my] = path(t, move.stops)
      const pressed = clicks.find((at) => t >= at - 0.07 && t < at + 0.09)
      const fade = Math.min(span(t, move.from, move.from + 0.12, 'line'), 1 - span(t, move.to - 0.15, move.to, 'line'))
      pointer.style.opacity = fade
      pointer.style.transform = `translate(${left + mx * zoom - 11}px, ${top + my * zoom - 7}px) scale(${pressed ? 0.84 : 1})`
      const click = clicks.find((at) => t >= at && t < at + 0.4)
      if (click) {
        const [rx, ry] = path(click, move.stops)
        const k = span(t, click, click + 0.4, 'out')
        Object.assign(ring.style, { display: 'block', opacity: 0.35 * (1 - k), transform: `translate(${left + rx * zoom - 45}px, ${top + ry * zoom - 45}px) scale(${mix(0.3, 1.15, k)})` })
      }
    }
  }

  // The words.
  words.forEach((word, n) => {
    const el = texts[n]
    const on = t >= word.from && t < word.to + 0.35
    el.style.display = on ? 'block' : 'none'
    if (!on) return
    el.style.zIndex = 4
    // Readable on whatever floor they stand on.
    el.style.color = word.from >= 24 && word.from < 26 ? (dark(colour) ? '#ffffff' : C.ink) : dark(floors.findLast(([at]) => at <= word.from + 0.01)[1]) ? '#ffffff' : C.ink
    ;[...el.children].forEach((line, k) => {
      const each = word.quick ? 0 : 0.07
      const rise = span(t, word.from + k * each, word.from + k * each + (word.quick ? 0.32 : 0.55), 'out')
      const leave = word.quick ? 0 : span(t, word.to - 0.3 + k * 0.04, word.to + 0.02 + k * 0.04, 'in')
      line.firstChild.style.transform = `translateY(${(1 - rise) * 118 - leave * 118}%)`
    })
    if (word.quick && t >= word.to) el.style.display = 'none'
  })

  // The end card.
  const up = span(t, 26.75, 27.3, 'out')
  close.style.display = t >= 26.2 ? 'flex' : 'none'
  close.style.zIndex = 4
  close.style.opacity = up
  close.style.transform = `translateY(${(1 - up) * 40}px)`
}

window.film = { seek, cues, LENGTH }
