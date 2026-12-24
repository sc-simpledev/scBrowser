import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Site } from './app'

export interface PdfSheet {
  text: string
  /** In points, before `rotate`. */
  size?: [width: number, height: number]
  rotate?: number
}

export const A4: [number, number] = [595, 842]
export const LETTER: [number, number] = [612, 792]

/** A small valid PDF with these pages, each with a frame just inside its edge and its words near the top. */
export function pdfPages(sheets: PdfSheet[]): Buffer {
  const kids = sheets.map((_, i) => `${4 + i * 2} 0 R`).join(' ')
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${sheets.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  sheets.forEach(({ text, size: [width, height] = A4, rotate = 0 }, i) => {
    const stream = `2 w 20 20 ${width - 40} ${height - 40} re S BT /F1 24 Tf 60 ${height - 90} Td (${text}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Rotate ${rotate} /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
    )
  })
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf)
}

/** A local site with nothing but these PDFs, by path. */
export async function servePdfs(files: Record<string, Buffer>): Promise<Site> {
  const server = createServer((req, res) => {
    const file = files[req.url ?? '']
    res.writeHead(file ? 200 : 404, { 'content-type': file ? 'application/pdf' : 'text/plain' })
    res.end(file)
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  const { port } = server.address() as AddressInfo
  return { url: (path) => `http://127.0.0.1:${port}${path}`, server }
}
