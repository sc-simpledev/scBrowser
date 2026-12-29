/**
 * The film, 60 seconds at 60 frames a second and 120 beats a minute, so half a second is a beat and
 * every cut lands on one. `seek(t)` draws the frame at `t` seconds and nothing else moves it, so a
 * frame is the same whenever it's drawn. The pictures of scTerra come from e2e/promo-capture.spec.ts:
 * real windows, photographed at each letter typed and every few words of a reply.
 */
const LENGTH = 60
/** When the wall of looks starts, and the last scene. */
const WALL = 52
const END = 56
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
  ['search', 0, 0, 6, 7], ['search', 1, 1, 7, 7.75], ['search', 2, 2, 7.75, 8.1], ['search', 3, 3, 8.1, 8.45], ['search', 4, 4, 8.45, 9], ['search', 5, 5, 9, 9.5], ['search', 6, 35, 9.5, 10.75], ['search', 35, 35, 10.75, 12],
  ['summary', 0, 0, 12, 12.6], ['summary', 1, 1, 12.6, 12.95], ['summary', 2, 20, 12.95, 13.9],
  // The reply arriving, less the pictures where a citation is only half there.
  ['summary', 21, 21, 14.05, 14.15], ['summary', 23, 34, 14.15, 15.1], ['summary', 39, 42, 15.1, 15.4], ['summary', 45, 53, 15.4, 16.1], ['summary', 56, 62, 16.1, 16.6], ['summary', 63, 63, 16.6, 18],
  ['cited', 0, 0, 18, 18.15], ['cited', 0, 30, 18.15, 19.2], ['cited', 30, 30, 19.2, 22],
  ['report', 0, 0, 22, 22.5], ['report', 1, 22, 22.5, 23.5], ['report', 23, 26, 23.65, 23.95], ['report', 27, 49, 23.95, 26], ['report', 50, 50, 26, 28],
  ['code', 0, 0, 28, 28.4], ['code', 1, 25, 28.4, 29.5], ['code', 26, 43, 29.65, 31.4], ['code', 44, 44, 31.4, 32.1], ['code', 45, 45, 32.1, 34],
  ['focus', 1, 41, 34, 34.85], ['focus', 41, 41, 34.85, 35],
  ['vpn', 0, 0, 35, 35.28], ['vpn', 1, 1, 35.28, 35.5], ['vpn', 10, 10, 35.5, 36],
  ['passwords', 0, 0, 36, 37], ['briefs', 0, 0, 37, 38],
  ['palette', 0, 0, 38, 38.5], ['palette', 1, 1, 38.5, 39.2], ['palette', 2, 7, 39.2, 39.75], ['palette', 8, 8, 39.75, 40.5],
  // Each look as it's picked: Paper, Pebble, Console, Graphite, Clear, Aurora, Glass.
  ['design', 0, 0, 40.5, 42], ['design', 1, 1, 42, 43], ['design', 2, 2, 43, 44], ['design', 3, 3, 44, 45], ['design', 4, 4, 45, 45.5], ['design', 7, 7, 45.5, 46], ['design', 5, 5, 46, 47], ['design', 6, 6, 47, 48],
  ['colours', 0, 0, 48, 48.4], ['colours', 0, 47, 48.4, 51.6], ['colours', 47, 47, 51.6, 52.4]
]
const clicks = [7, 9, 12.57, 18, 32.07, 35.25, 41.97]
const sends = [3.55, 13.95, 23.55, 29.55, 38.5, 40.45]
const typing = [[2.35, 3.5, 25], [9.5, 10.75, 30], [12.95, 13.9, 19], [22.5, 23.5, 22], [28.4, 29.5, 25], [39.2, 39.75, 6]]
const wipes = [2, 6, 12, 22, 28, 34, 35, 36, 37, 38, 40.5, 42, 43, 44, 45, 45.5, 46, 47, 48, WALL, END]
const cues = { length: LENGTH, clicks, sends, typing, wipes, ticks: [34, 34.85] }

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
  [0, C.page], [2, C.accent], [6, C.tile], [12, C.soft], [22, C.deep], [28, C.ink], [34, C.tile], [35, C.accent], [36, C.soft], [37, C.deep], [38, C.soft], [40.5, C.accent],
  [42, '#8f4425'], [43, '#a2385a'], [44, '#2f6b3f'], [45, '#4a4e55'], [45.5, '#1f5c9c'], [46, '#4f3fa3'], [47, '#123a66'],
  [48, C.accent], [WALL, C.ink], [END, C.page]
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
  [6.3, RIGHT, 0.6], [12.3, LEFT, 0.6], [22.3, RIGHT, 0.6], [28.3, LEFT, 0.6], [34.15, RIGHT, 0.4], [38.25, LEFT, 0.5], [40.75, WHOLE, 0.5],
  [48.25, LOW, 0.5], [52.3, [241, 1130, 1437, 900], 0.4, 'in']
]
/** A look comes in a little close and settles, with its name. */
const settle = (at, takes) => [[at, [720, 450, 0.89], 0.001], [at + takes, [720, 450, 0.8335], takes - 0.02, 'out']]
const lookStops = [
  [2, [505, 250, 1.5]], [4.55, [720, 450, 0.8335], 0.95],
  [6.3, [835, 450, 1.0], 0.6], [7.2, [800, 560, 1.32], 0.8], [9.6, [840, 400, 1.6], 0.7], [12, [840, 400, 1.68], 2.3, 'soft'],
  [12.3, [880, 420, 1.0], 0.6], [13.2, [1125, 640, 1.72], 0.6], [14.5, [1125, 300, 1.72], 0.6], [19.1, [655, 400, 1.3], 0.95], [22, [657, 505, 1.5], 2.8, 'soft'],
  [22.3, [985, 400, 1.3], 0.5], [24.4, [960, 383, 1.16], 0.6], [25.9, [1121, 320, 1.6], 0.9], [28, [1121, 600, 1.6], 1.9, 'soft'],
  [28.3, [972, 558, 1.3], 0.5], [30.4, [972, 345, 1.3], 0.7], [31.8, [972, 558, 1.3], 0.6], [32.7, [969, 386, 1.15], 0.6],
  // The quick shots cut with their pictures rather than moving to them.
  [34, [727, 345, 1.92], 0.001], [34.99, [727, 345, 2.08], 0.9, 'soft'],
  [35, [943, 411, 1.08], 0.001], [35.99, [947, 404, 1.1], 0.9, 'soft'],
  [36, [943, 411, 1.08], 0.001], [36.99, [947, 404, 1.1], 0.9, 'soft'],
  [37, [660, 395, 1.33], 0.001], [38, [660, 410, 1.4], 0.9, 'soft'],
  [38.25, [720, 420, 1.1], 0.4], [39.3, [718, 300, 1.52], 0.8], [40.75, [720, 450, 0.8335], 0.4],
  ...[42, 43, 44, 46, 47].flatMap((at) => settle(at, 0.7)), ...[45, 45.5].flatMap((at) => settle(at, 0.45)),
  [48.25, [720, 450, 1.0], 0.5]
].sort((a, b) => a[0] - b[0])
/** The pointer, in the window's pixels: it comes and goes with what it presses. */
const pointerStops = [
  { from: 6.3, to: 9.5, stops: [[6.3, [700, 560]], [6.93, [543, 362], 0.5], [7.75, [600, 480], 0.5], [8.1, [606, 668], 0.35], [8.45, [608, 704], 0.3], [9.5, [700, 610], 0.45]] },
  { from: 12, to: 13.3, stops: [[12, [1080, 330]], [12.53, [1262, 25], 0.5], [13.3, [1290, 90], 0.5]] },
  { from: 17.2, to: 19, stops: [[17.2, [1330, 520]], [17.93, [1165, 358], 0.6], [19, [1120, 420], 0.7]] },
  { from: 31.4, to: 32.6, stops: [[31.4, [1050, 560]], [32.02, [1226, 748], 0.52], [32.6, [1250, 640], 0.5]] },
  { from: 35, to: 35.75, stops: [[35, [1180, 330]], [35.22, [1346, 209], 0.22], [35.75, [1330, 290], 0.4]] },
  { from: 41.1, to: 42.3, stops: [[41.1, [1180, 620]], [41.9, [955, 372], 0.65], [42.3, [990, 430], 0.35]] }
]

// ---- Words. Each line rises into place behind a mask, as the website's reel does.

const at = { right: 96, left: 1262 }
const words = [
  { from: 0.12, to: 1.72, x: 96, y: 372, size: 158, lines: ['Browse the', 'World'] },
  { from: 2.35, to: 5.72, x: at.right, y: 372, size: 96, lines: ['Browsing', 'without the', 'clutter.'] },
  { from: 6.25, to: 11.72, x: at.right, y: 372, size: 96, lines: ['Search', 'anywhere,', 'in one box.'] },
  { from: 12.25, to: 17.72, x: at.left, y: 372, size: 96, lines: ['Ask about', 'the page', 'you’re on.'] },
  { from: 18.05, to: 21.72, x: at.left, y: 372, size: 96, lines: ['Then see', 'where it', 'says so.'] },
  { from: 22.25, to: 27.72, x: at.right, y: 372, size: 96, lines: ['Turn it', 'into a', 'report.'] },
  { from: 28.25, to: 31.9, x: at.left, y: 372, size: 96, lines: ['Fix the code', 'in your own', 'folder.'] },
  { from: 32.15, to: 33.75, x: at.left, y: 372, size: 96, lines: ['Keep only', 'what you', 'like.'] },
  { from: 34.02, to: 34.98, x: at.right, y: 452, size: 150, lines: ['Focus.'], quick: true },
  { from: 35.02, to: 35.98, x: at.right, y: 452, size: 150, lines: ['VPN.'], quick: true },
  { from: 36.02, to: 36.98, x: at.right, y: 452, size: 108, lines: ['Passwords.'], quick: true },
  { from: 37.02, to: 37.98, x: at.right, y: 452, size: 150, lines: ['Briefs.'], quick: true },
  { from: 38.2, to: 40.4, x: at.left, y: 372, size: 96, lines: ['Everything', 'is a Ctrl K', 'away.'] },
  { from: 40.65, to: 41.98, x: at.right, y: 372, size: 96, lines: ['Now', 'make it', 'yours.'] },
  ...[[42, 'Paper.', 0.98], [43, 'Pebble.', 0.98], [44, 'Console.', 0.98], [45, 'Graphite.', 0.48], [45.5, 'Clear.', 0.48], [46, 'Aurora.', 0.98], [47, 'Glass.', 0.98]].map(([from, name, takes]) => ({ from: from + 0.02, to: from + takes, x: at.right, y: 466, size: 118, lines: [name], quick: true })),
  { from: 48.15, to: 51.85, x: 240, y: 104, size: 132, lines: ['Any colour you like.'] },
  { from: 53.6, to: 55.85, x: 560, y: 410, size: 118, lines: ['One browser.', 'All your own.'], on: C.accent },
  { from: END + 0.28, to: 99, x: 90, y: 262, size: 232, lines: ['scTerra'] },
  { from: END + 0.5, to: 99, x: 96, y: 528, size: 76, lines: ['Browse the World.'] }
]

// ---- The wall: every look on a different screen, light and dark, in columns that slide past each other.

const LOOKS = ['scspace', 'paper', 'pebble', 'console', 'graphite', 'aurora', 'glass', 'clear']
const SCREENS = ['tab', 'chat', 'brief', 'focus']
const COLUMNS = 5
const ROWS = 6
const BRICK = [470, 294, 22]
/** Never the same picture twice, nor a look or a screen beside itself, with light and dark in turn. */
const bricks = []
for (let row = 0; row < ROWS; row++)
  for (let column = 0; column < COLUMNS; column++) {
    const near = bricks.filter((one) => Math.abs(one.row - row) < 2 && Math.abs(one.column - column) < 2)
    const theme = (column + row) % 2 ? 'dark' : 'light'
    const choices = Array.from({ length: 32 }, (_, n) => (n * 13 + column * 5 + row * 3) % 32).map((n) => ({ look: LOOKS[n % 8], screen: SCREENS[n >> 3] }))
    const used = (look) => bricks.filter((one) => one.look === look).length
    const { look, screen } = choices
      .filter((one) => !bricks.some((other) => other.name === `${one.look}-${theme}-${one.screen}`) && !near.some((other) => other.look === one.look))
      .sort((one, other) => used(one.look) - used(other.look) || near.filter(({ screen }) => screen === one.screen).length - near.filter(({ screen }) => screen === other.screen).length)[0]
    bricks.push({ column, row, look, screen, name: `${look}-${theme}-${screen}` })
  }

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
const wall = $('<div id="wall"></div>')
const plate = $('<div id="plate"></div>')
const close = $('<div id="close"><div class="sc-btn sc-btn--primary">terra.scspace.app</div><span>For Linux, Windows and macOS</span></div>')
close.style.top = '682px'
const planet = window.scPlanet(planetCanvas)

const DOT = 30
let dotHome = null
let shown = ''

/** The wall's pictures at the size they're seen, as thirty at full size are too much to hold. */
let built = null
const buildWall = () =>
  (built ??= Promise.all(
    bricks.map(async (brick) => {
      const image = new Image()
      image.src = `/pictures/looks/${brick.name}.png`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 1200
      canvas.height = 750
      const paint = canvas.getContext('2d')
      paint.imageSmoothingQuality = 'high'
      paint.drawImage(image, 0, 0, 1200, 750)
      brick.el = wall.appendChild(canvas)
    })
  ))

async function seek(t) {
  // The floor, and the new one growing out of the top left corner.
  let i = floors.length - 1
  while (floors[i][0] > t) i--
  const [since, colour] = floors[i]
  const takes = since >= 34 && since < 48 ? 0.22 : 0.5
  const grown = i < 2 ? 1 : span(t, since, since + takes, 'out')
  floorA.style.background = i ? floors[i - 1][1] : colour
  floorB.style.background = colour
  // The colours go round, and the stage with them.
  if (since === 48) floorB.style.background = `hsl(${185 + 360 * clamp((t - 48.4) / 3.2)} 52% 29%)`
  floorB.style.display = i === 0 ? 'none' : 'block'
  floorB.style.clipPath = grown >= 1 ? 'none' : `inset(0 ${(1 - grown) * 100}% ${(1 - grown) * 100}% 0 round 0 90px 90px 90px)`

  // The planet: beside the first words and the last.
  const ends = t >= END
  planetCanvas.style.display = t < 2 || ends ? 'block' : 'none'
  // Over the wall, which the last floor opens on top of.
  planetCanvas.style.zIndex = ends ? 3 : 0
  floorB.style.zIndex = ends ? 2 : 0
  if (t < 2) {
    const rise = span(t, 0, 0.9, 'out')
    planet([mix(3.5, 3.05, span(t, 0, 2, 'soft')), 0.5, -0.05 - 0.1 * (1 - rise), -0.35, 0.55, 0.8, mix(0.6, 1, rise)], 6.35 + t * 0.16)
  } else if (ends) {
    const rise = span(t, END + 0.1, END + 1.3, 'out')
    planet([3.05, 0.56, -0.05 - 0.55 * (1 - rise), -0.35, 0.55, 0.8, 1], 7.0 + (t - END) * 0.12)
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
  const visible = t >= 2 && t < 52.35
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

  // The wall, from close up on one look to all of them.
  const walled = t >= WALL && t < END + 0.5
  wall.style.display = walled ? 'block' : 'none'
  wall.style.zIndex = 1
  if (walled) {
    await buildWall()
    const near = mix(2.5, 1, span(t, WALL, 53.7, 'both'))
    wall.style.transform = `scale(${near}) rotate(${mix(0, -4, span(t, WALL, 53.7))}deg)`
    // The last scene opens over it from its corner.
    const over = span(t, END, END + 0.5, 'out')
    wall.style.opacity = over >= 1 ? 0 : span(t, WALL, WALL + 0.2, 'line')
    for (const { el, column, row } of bricks) {
      const [w, h, gap] = BRICK
      const slide = (column % 2 ? -1 : 1) * (t - WALL - 2) * 34
      Object.assign(el.style, { width: `${w}px`, height: `${h}px`, left: `${960 + (column - (COLUMNS - 1) / 2) * (w + gap) - w / 2}px`, top: `${540 + (row - (ROWS - 1) / 2) * (h + gap) - h / 2 + slide}px` })
    }
  }
  const [plateIn, plateOut] = [span(t, 53.5, 53.95, 'out'), span(t, 55.75, 56.05, 'in')]
  plate.style.display = t >= 53.5 && t < 56.05 ? 'block' : 'none'
  Object.assign(plate.style, { zIndex: 4, left: '470px', top: '340px', width: '980px', height: '400px', background: C.accent, borderRadius: '0 64px 64px 64px', clipPath: `inset(0 ${(1 - plateIn + plateOut) * 100}% ${(1 - plateIn + plateOut) * 100}% 0 round 0 64px 64px 64px)` })

  // The words.
  words.forEach((word, n) => {
    const el = texts[n]
    const on = t >= word.from && t < word.to + 0.35
    el.style.display = on ? 'block' : 'none'
    if (!on) return
    el.style.zIndex = 5
    // Readable on whatever floor they stand on.
    el.style.color = word.on || dark(floors.findLast(([at]) => at <= word.from + 0.01)[1]) ? '#ffffff' : C.ink
    ;[...el.children].forEach((line, k) => {
      const each = word.quick ? 0 : 0.07
      const rise = span(t, word.from + k * each, word.from + k * each + (word.quick ? 0.32 : 0.55), 'out')
      const leave = word.quick ? 0 : span(t, word.to - 0.3 + k * 0.04, word.to + 0.02 + k * 0.04, 'in')
      line.firstChild.style.transform = `translateY(${(1 - rise) * 118 - leave * 118}%)`
    })
    if (word.quick && t >= word.to) el.style.display = 'none'
  })

  // The end card.
  const up = span(t, END + 0.75, END + 1.3, 'out')
  close.style.display = t >= END + 0.2 ? 'flex' : 'none'
  close.style.zIndex = 4
  close.style.opacity = up
  close.style.transform = `translateY(${(1 - up) * 40}px)`
}

window.film = { seek, cues, LENGTH }
