import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import type { AddressInfo } from 'node:net'

const mime: Record<string, string> = {
  '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
}

export async function startBuildServer({ port = 0, prefix = '/', transform }: {
  port?: number; prefix?: string; transform?: (path: string, bytes: Buffer) => string | Buffer;
} = {}) {
  const root = resolve('dist')
  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://127.0.0.1')
    const relative = url.pathname.slice(prefix.length) || 'index.html'
    const path = resolve(root, relative)
    if (!url.pathname.startsWith(prefix) || !path.startsWith(root + sep)) {
      response.writeHead(404).end()
      return
    }
    try {
      const bytes = await readFile(path)
      response.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'text/plain', 'Cache-Control': 'no-store' })
        .end(transform?.(relative, bytes) ?? bytes)
    } catch { response.writeHead(404).end() }
  })
  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', done)
  })
  return {
    url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port + prefix,
    close: () => new Promise<void>(done => {
      server.close(() => done())
      server.closeAllConnections()
    }),
  }
}
