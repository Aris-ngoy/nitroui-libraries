// Local HTTP endpoint for the background-downloader harness tests (started via `harness.servers`
// in app.json; Android reaches it through `adb reverse`).
//
//   GET  /fixture?bytes=N          N deterministic bytes (byte i = i % 251)
//   POST|PUT|PATCH /raw            echoes method, size, content type, and checksum of the raw body
//   POST /multipart                echoes the parsed form fields and file parts
//   POST /slow?ms=N                waits N ms before reading the body, then echoes like /raw
//   ANY  /status/:code             reads the body and answers with that status code
//   PUT|POST /parts/:upload/:n?ms=N  accepts part n of an upload (after an optional delay) with an
//                                  ETag of its checksum, and logs it
//   GET  /parts/:upload            the part log: per part number, hits, method, bytes, and checksum

const port = Number(process.env.TRANSFER_SERVER_PORT ?? 8795)

function checksum(bytes: Uint8Array): number {
  let sum = 0
  for (const byte of bytes) sum = (sum + byte) % 4294967296
  return sum
}

async function echoRaw(req: Request): Promise<Response> {
  const body = new Uint8Array(await req.arrayBuffer())
  const sum = checksum(body)
  return Response.json(
    {
      method: req.method,
      bytes: body.byteLength,
      contentType: req.headers.get('content-type'),
      custom: req.headers.get('x-harness'),
      authorization: req.headers.get('authorization'),
      checksum: sum,
    },
    { status: 201, headers: { ETag: `"${sum}"`, 'X-Upload-Echo': 'raw' } },
  )
}

interface PartLogEntry {
  hits: number
  method: string
  bytes: number
  checksum: number
}

const partLogs = new Map<string, Record<string, PartLogEntry>>()

async function acceptPart(req: Request, upload: string, partNumber: string, delayMs: number): Promise<Response> {
  if (delayMs > 0) await Bun.sleep(delayMs)
  const body = new Uint8Array(await req.arrayBuffer())
  const sum = checksum(body)
  const log = partLogs.get(upload) ?? {}
  log[partNumber] = {
    hits: (log[partNumber]?.hits ?? 0) + 1,
    method: req.method,
    bytes: body.byteLength,
    checksum: sum,
  }
  partLogs.set(upload, log)
  return Response.json(
    { part: Number(partNumber), bytes: body.byteLength, checksum: sum },
    { headers: { ETag: `"part-${partNumber}-${sum}"`, 'X-Part-Number': partNumber } },
  )
}

Bun.serve({
  port,
  hostname: '127.0.0.1',
  maxRequestBodySize: 256 * 1024 * 1024,
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === '/fixture') {
      const size = Number(url.searchParams.get('bytes') ?? 1024)
      const bytes = new Uint8Array(size)
      for (let i = 0; i < size; i++) bytes[i] = i % 251
      return new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })
    }
    if (url.pathname === '/raw') return echoRaw(req)
    if (url.pathname === '/slow') {
      await Bun.sleep(Number(url.searchParams.get('ms') ?? 2000))
      return echoRaw(req)
    }
    if (url.pathname === '/multipart') {
      const form = await req.formData()
      const fields: Record<string, string> = {}
      const files: Array<{ field: string; name: string; type: string; bytes: number; checksum: number }> = []
      for (const [field, value] of form.entries()) {
        if (typeof value === 'string') {
          fields[field] = value
        } else {
          const bytes = new Uint8Array(await value.arrayBuffer())
          files.push({ field, name: value.name, type: value.type, bytes: bytes.byteLength, checksum: checksum(bytes) })
        }
      }
      return Response.json(
        { method: req.method, contentType: req.headers.get('content-type'), fields, files },
        { headers: { 'X-Upload-Echo': 'multipart' } },
      )
    }
    const part = url.pathname.match(/^\/parts\/([^/]+)\/(\d+)$/)
    if (part && req.method !== 'GET') {
      return acceptPart(req, part[1] as string, part[2] as string, Number(url.searchParams.get('ms') ?? 0))
    }
    const partLog = url.pathname.match(/^\/parts\/([^/]+)$/)
    if (partLog) return Response.json(partLogs.get(partLog[1] as string) ?? {})
    const status = url.pathname.match(/^\/status\/(\d{3})$/)
    if (status) {
      await req.arrayBuffer()
      return new Response(`status ${status[1]}`, { status: Number(status[1]), headers: { 'X-Upload-Echo': 'status' } })
    }
    return new Response('not found', { status: 404 })
  },
})

console.log(`transfer test server listening on http://127.0.0.1:${port}`)
