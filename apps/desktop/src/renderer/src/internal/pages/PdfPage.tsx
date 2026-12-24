import { ChevronLeft, ChevronRight, Download, Maximize2, Minus, PanelLeft, Plus, Printer, RotateCw } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import 'pdfjs-dist/web/pdf_viewer.css'
import { Button, cx, IconButton, Input, TooltipProvider } from '@scbrowser/ui'
import { effectiveUrl } from '@scbrowser/shared'
import { api } from '../api'
import { MAX_SCAN_PAGES, readScan, type ScanWord } from '../scan'
import { PrintDialog } from './PrintDialog'
import type { PrintChoice } from '@scbrowser/shared'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const ZOOM_STEP = 1.2
const MIN_SCALE = 0.25
const MAX_SCALE = 5
const PAGE_GAP = 12
/** Space kept around the page when fitting it to the window. */
const FIT_MARGIN = 48
const THUMB_WIDTH = 120
/** A drawing bigger than this takes hundreds of megabytes, or isn't drawn at all: past it, it's drawn smaller and stretched. */
const MAX_PIXELS = 2 ** 25
/** Each run of words put in its place over a page takes a few kilobytes, so a book's are only all there as plain text. */
const MAX_PLACED_WORDS = 40_000
const NO_WORDS: ScanWord[] = []

/** What pdf.js needs beside its code: letters for documents that don't carry their own, and JPEG 2000 and JBIG2, which scans use. */
const FILES = `${location.origin}/pdfjs/`
const PARTS = { cMapUrl: `${FILES}cmaps/`, standardFontDataUrl: `${FILES}standard_fonts/`, wasmUrl: `${FILES}wasm/`, iccUrl: `${FILES}iccs/`, useWorkerFetch: true }

interface Size {
  width: number
  height: number
  /** The page's own turn, in degrees, which the width and height already take in. */
  rotate: number
  /** How many points one of its units is: large plans use more than one. */
  unit: number
}

const sizeOf = (page: PDFPageProxy): Size => {
  const { width, height } = page.getViewport({ scale: 1 })
  return { width, height, rotate: page.rotate, unit: page.userUnit }
}

const fileName = (url: string) => {
  const name = (URL.canParse(url) && new URL(url).pathname.split('/').pop()) || 'Document.pdf'
  try {
    return decodeURIComponent(name)
  } catch {
    // A plain % in the name, which isn't an escape.
    return name
  }
}

/** The page a link asked for: report.pdf#page=12. */
const linkedPage = (url: string) => Number(/#(?:.*&)?page=(\d+)/i.exec(url)?.[1] ?? 1)

/** Where a link in the document leads: a web address, or a place in the document itself. */
interface PageLink {
  url: string | null
  dest: unknown
  /** On the page before any turn, in hundredths of it. */
  style: CSSProperties
}

async function linksOn(page: PDFPageProxy): Promise<PageLink[]> {
  const view = page.getViewport({ scale: 1, rotation: 0 })
  const found = (await page.getAnnotations()) as { subtype: string; rect: number[]; url?: string; dest?: unknown }[]
  return found.flatMap(({ subtype, rect, url, dest }) => {
    // The address is one pdf.js has checked: web, mail or phone, never a script.
    if (subtype !== 'Link' || (!url && !dest)) return []
    const [x1, y1] = view.convertToViewportPoint(rect[0]!, rect[1]!) as [number, number]
    const [x2, y2] = view.convertToViewportPoint(rect[2]!, rect[3]!) as [number, number]
    const part = (value: number, whole: number) => `${(value / whole) * 100}%`
    return [{ url: url ?? null, dest, style: { left: part(Math.min(x1, x2), view.width), top: part(Math.min(y1, y2), view.height), width: part(Math.abs(x2 - x1), view.width), height: part(Math.abs(y2 - y1), view.height) } }]
  })
}

/** The page a place in the document is on, counted from 1, and how far down it, turned as it's shown. */
async function placeOf(doc: PDFDocumentProxy, dest: unknown, rotation: number): Promise<{ number: number; within: number } | null> {
  const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest
  if (!Array.isArray(target)) return null
  const [ref, kind, ...at] = target as [Parameters<PDFDocumentProxy['getPageIndex']>[0] | number, { name?: string } | undefined, ...(number | null)[]]
  const number = (typeof ref === 'number' ? ref : await doc.getPageIndex(ref)) + 1
  const page = await doc.getPage(number)
  const view = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 })
  const [left, top] = kind?.name === 'XYZ' ? at : [0, kind?.name === 'FitH' || kind?.name === 'FitBH' ? at[0] : null]
  const within = typeof top === 'number' ? view.convertToViewportPoint(left ?? 0, top)[1]! / view.height : 0
  return { number, within: Math.min(1, Math.max(0, within)) }
}

/** A page's words in one piece, for Ctrl F to find it by, until it comes near and has them in their places. */
async function addPlainWords(doc: PDFDocumentProxy, number: number, layer: HTMLElement) {
  const { items } = await (await doc.getPage(number)).getTextContent()
  if (layer.childElementCount > 0) return
  const words = document.createElement('span')
  words.style.setProperty('--font-height', '8px')
  words.textContent = items.map((item) => ('str' in item ? `${item.str}${item.hasEOL ? '\n' : ''}` : '')).join('')
  layer.replaceChildren(words)
}

interface PageProps {
  doc: PDFDocumentProxy
  number: number
  scale: number
  rotation: number
  size: Size
  renderAll: boolean
  observer: IntersectionObserver | null
  /** Words recognised in a scan, which make it searchable and selectable. */
  words: ScanWord[]
  /** A link to somewhere in the document was pressed. */
  onFollow: (dest: unknown) => void
}

/** Draws only when near the screen, so long documents stay quick. */
function Page({ doc, number, scale, rotation, size, renderAll, observer, words, onFollow }: PageProps) {
  const holder = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const textLayer = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(number === 1)
  const [readable, setReadable] = useState(false)
  const [links, setLinks] = useState<PageLink[]>([])

  useEffect(() => {
    const element = holder.current
    if (!element || !observer) return
    const onNear = () => setNear(true)
    const onFar = () => setNear(false)
    const onText = () => setReadable(true)
    element.addEventListener('sc-near', onNear)
    element.addEventListener('sc-far', onFar)
    element.addEventListener('sc-text', onText)
    observer.observe(element)
    return () => {
      element.removeEventListener('sc-near', onNear)
      element.removeEventListener('sc-far', onFar)
      element.removeEventListener('sc-text', onText)
      observer.unobserve(element)
    }
  }, [observer])

  // Selectable text, which also lets Ctrl F find words in the page. Made once: its style scales and turns it.
  const wantsText = near || renderAll || readable
  useEffect(() => {
    const layer = textLayer.current
    if (!wantsText || !layer) return
    let text: pdfjs.TextLayer | null = null
    let cancelled = false
    void doc
      .getPage(number)
      .then((page) => {
        if (cancelled) return
        layer.replaceChildren()
        text = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: page.getViewport({ scale: 1, rotation: 0 }) })
        return text.render()
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      text?.cancel()
    }
  }, [doc, number, wantsText])

  useEffect(() => {
    if (!near && !renderAll) {
      // A page's drawing and pictures take megabytes, so those left far behind are let go.
      if (!canvas.current?.dataset.drawn) return
      canvas.current.width = canvas.current.height = 0
      delete canvas.current.dataset.drawn
      return void doc.getPage(number).then((page) => page.cleanup(), () => undefined)
    }
    let cancelled = false
    let task: ReturnType<PDFPageProxy['render']> | null = null
    void doc.getPage(number).then(async (page) => {
      if (cancelled || !canvas.current) return
      const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 })
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)))
      const target = canvas.current
      target.dataset.drawn = 'true'
      target.width = Math.floor(viewport.width * ratio)
      target.height = Math.floor(viewport.height * ratio)
      task = page.render({ canvas: target, canvasContext: target.getContext('2d')!, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] })
      await task.promise
    }).catch(() => undefined)
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [doc, number, scale, rotation, near, renderAll])

  useEffect(() => {
    if (!near) return
    let left = false
    void doc.getPage(number).then(linksOn).then((found) => !left && setLinks(found), () => undefined)
    return () => {
      left = true
    }
  }, [doc, number, near])

  const turned = rotation % 180 !== 0
  const width = (turned ? size.height : size.width) * scale
  const height = (turned ? size.width : size.height) * scale
  /** Lies over the page as it was before this turn, and turns with it (pdf_viewer.css). */
  const over = (turn: number) => ({
    'data-main-rotation': turn % 360,
    className: 'absolute top-0 left-0 origin-top-left',
    style: { width: turn % 180 === 0 ? width : height, height: turn % 180 === 0 ? height : width, '--total-scale-factor': scale * size.unit } as CSSProperties
  })
  return (
    <div ref={holder} data-page={number} className="sc-pdf-page relative mx-auto bg-[white]" style={{ width, height, marginBottom: PAGE_GAP }}>
      <canvas ref={canvas} aria-label={`Page ${number}`} className="block size-full" />
      <div {...over(size.rotate + rotation)}>
        {/* Out of sight it costs nothing to lay out, and Ctrl F still finds it. */}
        <div ref={textLayer} className="textLayer [content-visibility:auto]" />
      </div>
      {words.length > 0 && (
        <div {...over(rotation)}>
          {words.map((word, index) => (
            <span
              key={index}
              className="absolute leading-none whitespace-pre text-transparent"
              style={{ left: `${word.x * 100}%`, top: `${word.y * 100}%`, fontSize: word.height * size.height * scale * 0.9 }}
            >
              {word.text}{' '}
            </span>
          ))}
        </div>
      )}
      {links.length > 0 && (
        // Over the words, which can still be selected between them.
        <div {...over(size.rotate + rotation)} className="pointer-events-none absolute top-0 left-0 origin-top-left">
          {links.map(({ url, dest, style }, index) => (
            <a
              key={index}
              href={url ?? '#'}
              title={url ?? undefined}
              aria-label={url ?? 'Go to another part of this document'}
              className="pointer-events-auto absolute rounded-xs hover:outline-2 hover:outline-accent"
              style={style}
              onClick={(event) => {
                if (url) return
                event.preventDefault()
                onFollow(dest)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function Thumbnail({ doc, number, size, active, onPick }: { doc: PDFDocumentProxy; number: number; size: Size; active: boolean; onPick: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // Drawn once it's in sight: a book's hundreds of them at once would hold everything else up.
  useEffect(() => {
    const target = canvas.current
    if (!target) return
    let cancelled = false
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      seen.disconnect()
      void doc
        .getPage(number)
        .then((page) => {
          if (cancelled) return
          const viewport = page.getViewport({ scale: THUMB_WIDTH / size.width })
          target.width = viewport.width
          target.height = viewport.height
          return page.render({ canvas: target, canvasContext: target.getContext('2d')!, viewport }).promise
        })
        .catch(() => undefined)
    })
    seen.observe(target)
    return () => {
      cancelled = true
      seen.disconnect()
    }
  }, [doc, number, size.width])
  return (
    <button type="button" aria-label={`Go to page ${number}`} aria-current={active ? 'page' : undefined} onClick={onPick} className="flex flex-col items-center gap-1 text-sm text-ink-2">
      <canvas ref={canvas} className={cx('rounded-sm bg-[white]', active && 'outline-2 outline-accent')} style={{ width: THUMB_WIDTH, height: (THUMB_WIDTH * size.height) / size.width }} />
      {number}
    </button>
  )
}

export function PdfPage() {
  const url = effectiveUrl(location.href)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [failed, setFailed] = useState<'unreadable' | 'locked' | null>(null)
  /** The first page's, which stands in for the others until theirs are known. */
  const [size, setSize] = useState<Size>({ width: 612, height: 792, rotate: 0, unit: 1 })
  const [sizes, setSizes] = useState<Size[]>([])
  const [scale, setScale] = useState(1)
  const [fit, setFit] = useState(true)
  const [rotation, setRotation] = useState(0)
  const [page, setPage] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const [thumbnails, setThumbnails] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [printBox, setPrintBox] = useState(false)
  const [observer, setObserver] = useState<IntersectionObserver | null>(null)
  const [isScan, setIsScan] = useState(false)
  const [scanProgress, setScanProgress] = useState<string | null>(null)
  const [scanFailed, setScanFailed] = useState(false)
  const [scanWords, setScanWords] = useState<Record<number, ScanWord[]> | null>(null)
  const scanRun = useRef<Promise<string> | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  /** What's at the top of the view: a page, how far down it, and how far across it the middle of the view is. */
  const place = useRef({ number: 1, within: 0, across: 0.5 })

  useEffect(() => {
    document.title = fileName(url)
    void api()
      .invoke('settings:get')
      .then(({ accent }) => {
        document.documentElement.dataset.accent = accent
      })
    let task: ReturnType<typeof pdfjs.getDocument> | null = null
    void api()
      .invoke('pdf:load')
      .then(async (bytes) => {
        if (!bytes) return setFailed('unreadable')
        task = pdfjs.getDocument({ data: bytes, docBaseUrl: url, ...PARTS })
        const loaded = await task.promise
        const first = await loaded.getPage(1)
        const title = (await loaded.getMetadata().catch(() => null))?.info as { Title?: string } | undefined
        if (title?.Title?.trim()) document.title = title.Title.trim()
        setSize(sizeOf(first))
        setDoc(loaded)
      })
      .catch((error: Error) => setFailed(error.name === 'PasswordException' ? 'locked' : 'unreadable'))
    return () => void task?.destroy()
  }, [url])

  const pageElement = (number: number) => scroller.current?.querySelector<HTMLElement>(`[data-page="${number}"]`)

  const notePlace = useCallback(() => {
    const root = scroller.current
    const pages = root?.querySelectorAll<HTMLElement>('[data-page]')
    if (!root || !pages?.length) return
    const { top, left } = root.getBoundingClientRect()
    // The first page that reaches past the top, found by halves: some documents have thousands.
    let first = 0
    for (let last = pages.length - 1; first < last; ) {
      const middle = Math.floor((first + last) / 2)
      if (pages[middle]!.getBoundingClientRect().bottom > top) last = middle
      else first = middle + 1
    }
    const box = pages[first]!.getBoundingClientRect()
    place.current = { number: first + 1, within: (top - box.top) / box.height, across: (left + root.clientWidth / 2 - box.left) / box.width }
  }, [])

  // It stays there when the pages change size: zooming in on page 50 would otherwise show page 41.
  useLayoutEffect(() => {
    const root = scroller.current
    const { number, within, across } = place.current
    const box = pageElement(number)?.getBoundingClientRect()
    if (!root || !box) return
    const { top, left } = root.getBoundingClientRect()
    root.scrollTop += box.top + within * box.height - top
    root.scrollLeft += box.left + across * box.width - left - root.clientWidth / 2
  }, [scale, rotation, sizes])

  const goTo = useCallback((number: number, within = 0) => {
    const element = pageElement(number)
    element?.scrollIntoView()
    if (element && within > 0) scroller.current!.scrollTop += within * element.clientHeight
    notePlace()
  }, [notePlace])

  const follow = useCallback(
    (dest: unknown) => {
      if (doc) void placeOf(doc, dest, rotation).then((found) => found && goTo(found.number, found.within), () => undefined)
    },
    [doc, rotation, goTo]
  )

  // The keys that scroll go to the document from the start, and a link can ask for one of its pages.
  useEffect(() => {
    if (!doc) return
    if (document.activeElement === document.body) scroller.current?.focus({ preventScroll: true })
    notePlace()
    if (linkedPage(url) > 1) goTo(linkedPage(url))
  }, [doc, url, goTo, notePlace])

  // Every page's own size, then its words a page at a time: Ctrl F only finds what's there to find.
  useEffect(() => {
    if (!doc) return
    let left = false
    void (async () => {
      const found: Size[] = []
      for (let number = 1; number <= doc.numPages && !left; number++) {
        found.push(await doc.getPage(number).then(sizeOf, () => found[0]!))
        if (number === 20 || number === doc.numPages) setSizes([...found])
      }
      const placed = scroller.current?.getElementsByTagName('span')
      for (let number = 1; number <= doc.numPages && !left; number++) {
        const element = pageElement(number)
        if (placed && placed.length < MAX_PLACED_WORDS) element?.dispatchEvent(new Event('sc-text'))
        else if (element) await addPlainWords(doc, number, element.querySelector('.textLayer')!).catch(() => undefined)
        await new Promise((resolve) => requestIdleCallback(resolve, { timeout: 200 }))
      }
    })()
    return () => {
      left = true
    }
  }, [doc])

  // Pages say when they near the screen, and whichever crosses the middle is the current one.
  useEffect(() => {
    const root = scroller.current
    if (!doc || !root) return
    const near = new IntersectionObserver(
      (entries) => entries.forEach((entry) => entry.isIntersecting && entry.target.dispatchEvent(new Event('sc-near'))),
      { root, rootMargin: '100% 0px' }
    )
    // Further than it takes to come near, so a page isn't drawn again at every turn back.
    const far = new IntersectionObserver(
      (entries) => entries.forEach((entry) => !entry.isIntersecting && entry.target.dispatchEvent(new Event('sc-far'))),
      { root, rootMargin: '300% 0px' }
    )
    const middle = new IntersectionObserver(
      (entries) => {
        const seen = entries.find((entry) => entry.isIntersecting)
        if (!seen) return
        const number = Number((seen.target as HTMLElement).dataset.page)
        setPage(number)
        setPageInput(String(number))
      },
      { root, rootMargin: '-50% 0px -50% 0px' }
    )
    const combined = {
      observe: (element: Element) => {
        near.observe(element)
        far.observe(element)
        middle.observe(element)
      },
      unobserve: (element: Element) => {
        near.unobserve(element)
        far.unobserve(element)
        middle.unobserve(element)
      }
    } as IntersectionObserver
    setObserver(combined)
    return () => {
      near.disconnect()
      far.disconnect()
      middle.disconnect()
    }
  }, [doc])

  const startScan = useCallback(() => {
    if (!doc) return Promise.resolve('')
    setScanFailed(false)
    scanRun.current ??= readScan(doc, (page, total) => setScanProgress(`Reading page ${page} of ${total}…`))
      .then(({ text, words }) => {
        setScanWords(words)
        return text
      })
      .catch(() => {
        scanRun.current = null
        setScanFailed(true)
        return ''
      })
      .finally(() => setScanProgress(null))
    return scanRun.current
  }, [doc])

  // A document with no text in its first pages is a scan. The assistant calls this too.
  useEffect(() => {
    if (!doc) return
    const scanner = window as unknown as { scbReadScan?: () => Promise<string> }
    scanner.scbReadScan = startScan
    void (async () => {
      for (let number = 1; number <= Math.min(doc.numPages, 3); number++) {
        const { items } = await (await doc.getPage(number)).getTextContent()
        if (items.length > 0) return
      }
      setIsScan(true)
    })()
    return () => {
      delete scanner.scbReadScan
    }
  }, [doc, startScan])

  // Let go of as the page is drawn, not after: zooming in brings a scrollbar, and hearing of that would undo it.
  useLayoutEffect(() => {
    const root = scroller.current
    if (!fit || !root) return
    const apply = () => {
      const width = rotation % 180 === 0 ? size.width : size.height
      setScale(Math.min(MAX_SCALE, (root.clientWidth - FIT_MARGIN) / width))
    }
    const resize = new ResizeObserver(apply)
    resize.observe(root)
    apply()
    return () => resize.disconnect()
  }, [fit, size, rotation, thumbnails])

  const zoom = useCallback((factor: number) => {
    setFit(false)
    setScale((current) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, current * factor)))
  }, [])

  // Ctrl + and the like, which the browser passes on: 1 is closer, -1 further away and 0 back to the window's width.
  useEffect(() => {
    const onZoom = (e: Event) => {
      const { detail } = e as CustomEvent<1 | -1 | 0>
      if (detail === 0) setFit(true)
      else zoom(ZOOM_STEP ** detail)
    }
    window.addEventListener('scb-zoom', onZoom)
    return () => window.removeEventListener('scb-zoom', onZoom)
  }, [zoom])

  /** With no choice, it's the system's own print box. Ours stays until it's done, to say if it couldn't. */
  const print = async (choice?: PrintChoice): Promise<string | null> => {
    if (!choice) setPrintBox(false)
    setPrinting(true)
    try {
      // Long enough for every page to finish drawing.
      await new Promise((resolve) => setTimeout(resolve, 300 + (doc?.numPages ?? 0) * 60))
      return await api().invoke('pdf:print', choice, doc?.numPages ?? 1)
    } finally {
      setPrinting(false)
    }
  }

  // Ctrl P opens this box rather than the system's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'p' && doc) {
        e.preventDefault()
        setPrintBox(true)
      }
    }
    const fromBrowser = () => doc && setPrintBox(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scb-print', fromBrowser)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scb-print', fromBrowser)
    }
  }, [doc])

  if (failed) {
    return (
      <main className="grid h-full place-items-center p-8 pb-[16vh]">
        <div className="flex w-full max-w-130 flex-col items-start gap-4">
          <h1>{failed === 'locked' ? 'This PDF is password protected' : "This PDF couldn't be opened"}</h1>
          <p className="pb-2">The basic viewer may still be able to show it.</p>
          <Button variant="primary" onClick={() => void api().invoke('pdf:basic')}>Open in basic viewer</Button>
        </div>
      </main>
    )
  }

  return (
    <TooltipProvider>
      <div inert={printBox} className="flex h-full flex-col">
        <header role="toolbar" aria-label="PDF" className="sc-pdf-chrome flex h-13 shrink-0 items-center gap-1 bg-page px-3">
          <IconButton label="Pages" aria-pressed={thumbnails} onClick={() => setThumbnails(!thumbnails)}>
            <PanelLeft size={18} />
          </IconButton>
          <span className="min-w-0 flex-1 truncate px-2 font-semibold">{document.title}</span>
          <IconButton label="Previous page" disabled={page <= 1} onClick={() => goTo(page - 1)}>
            <ChevronLeft size={18} />
          </IconButton>
          <form
            className="flex items-center gap-2 text-ink-2 tabular-nums"
            onSubmit={(e) => {
              e.preventDefault()
              const number = Number(pageInput)
              if (doc && Number.isInteger(number) && number >= 1 && number <= doc.numPages) goTo(number)
              else setPageInput(String(page))
            }}
          >
            <Input aria-label="Page number" className="h-9! w-13! rounded-sm! px-1! text-center" value={pageInput} onChange={(e) => setPageInput(e.target.value)} />
            of {doc?.numPages ?? '…'}
          </form>
          <IconButton label="Next page" disabled={!doc || page >= doc.numPages} onClick={() => goTo(page + 1)}>
            <ChevronRight size={18} />
          </IconButton>
          <span aria-hidden className="w-3" />
          <IconButton label="Zoom out" onClick={() => zoom(1 / ZOOM_STEP)}>
            <Minus size={18} />
          </IconButton>
          <span aria-label="Zoom" className="w-12 text-center text-sm text-ink-2 tabular-nums">
            {Math.round(scale * 100)}%
          </span>
          <IconButton label="Zoom in" onClick={() => zoom(ZOOM_STEP)}>
            <Plus size={18} />
          </IconButton>
          <IconButton label="Fit to width" aria-pressed={fit} onClick={() => setFit(true)}>
            <Maximize2 size={16} />
          </IconButton>
          <IconButton label="Rotate" onClick={() => setRotation((rotation + 90) % 360)}>
            <RotateCw size={16} />
          </IconButton>
          <span aria-hidden className="w-3" />
          <IconButton label="Download" onClick={() => void api().invoke('pdf:save')}>
            <Download size={18} />
          </IconButton>
          <IconButton label="Print" disabled={!doc} onClick={() => setPrintBox(true)}>
            <Printer size={18} />
          </IconButton>
        </header>
        {isScan && !scanWords && (
          <div role="status" className="sc-pdf-chrome mx-3 mb-3 flex min-h-13 shrink-0 items-center gap-3 rounded-md bg-panel px-4 py-1.5">
            <span className="min-w-0 flex-1">
              {scanProgress ??
                (scanFailed
                  ? 'The text couldn’t be read. You can try again.'
                  : `This is a scan. Read ${doc && doc.numPages > MAX_SCAN_PAGES ? `the text of its first ${MAX_SCAN_PAGES} pages` : 'its text'} to search and select it. It stays on this computer.`)}
            </span>
            {!scanProgress && <Button size="sm" className="bg-raised" onClick={() => void startScan()}>Read text</Button>}
          </div>
        )}
        <div className="flex min-h-0 flex-1 bg-soft">
          {thumbnails && doc && (
            <nav aria-label="Pages" className="sc-pdf-chrome flex w-44 shrink-0 flex-col items-center gap-3 overflow-y-auto bg-sidebar p-3">
              {Array.from({ length: doc.numPages }, (_, index) => (
                <Thumbnail key={index} doc={doc} number={index + 1} size={sizes[index] ?? size} active={page === index + 1} onPick={() => goTo(index + 1)} />
              ))}
            </nav>
          )}
          <div ref={scroller} tabIndex={0} onScroll={notePlace} className="sc-pdf-scroll min-w-0 flex-1 overflow-auto p-6 outline-none">
            {!doc && <p className="text-center text-ink-2">Opening…</p>}
            {doc && Array.from({ length: doc.numPages }, (_, index) => (
              <Page key={index} doc={doc} number={index + 1} scale={scale} rotation={rotation} size={sizes[index] ?? size} renderAll={printing} observer={observer} words={scanWords?.[index + 1] ?? NO_WORDS} onFollow={follow} />
            ))}
          </div>
        </div>
      </div>
      {printBox && doc && <PrintDialog doc={doc} onClose={() => setPrintBox(false)} onPrint={(choice) => print(choice)} onSystem={() => void print()} />}
    </TooltipProvider>
  )
}
