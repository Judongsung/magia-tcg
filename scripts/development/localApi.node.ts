import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { DEVELOPMENT_HTTP } from '../../src/constants/development.ts'

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost'])

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function allowedHost(request: IncomingMessage, secure: boolean) {
  if (!request.headers.host || !LOOPBACK_ADDRESSES.has(request.socket.remoteAddress ?? '')) return false

  const origin = `${secure ? 'https' : 'http'}://${request.headers.host}`
  const hostname = URL.canParse(origin) ? new URL(origin).hostname : ''
  const requestedOrigin = request.headers.origin

  return LOOPBACK_HOSTS.has(hostname) && (request.method === DEVELOPMENT_HTTP.UPDATE
    ? requestedOrigin === origin : !requestedOrigin || requestedOrigin === origin)
}

export function sendJson(response: ServerResponse, status: number, payload: unknown) {
  response.writeHead(status, { 'Content-Type': DEVELOPMENT_HTTP.CONTENT_TYPE, 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(payload))
}

export async function readRequest(request: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) {
      request.resume()
      return
    }
    chunks.push(chunk)
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

export function replaceFile(path: string, contents: string | Buffer) {
  const pending = `${path}.${randomUUID()}.tmp`

  try {
    writeFileSync(pending, contents, { flag: 'wx' })
    renameSync(pending, path)
  } finally {
    rmSync(pending, { force: true })
  }
}

export function jsonContents(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n'
}

export function writeChanges(changes: Map<string, string | Buffer | undefined>) {
  const completed: { path: string; before?: Buffer }[] = []

  try {
    for (const [path, contents] of changes) {
      const before = existsSync(path) ? readFileSync(path) : undefined

      if (contents === undefined) rmSync(path)
      else replaceFile(path, contents)
      completed.push({ path, before })
    }
  } catch (error) {
    const errors = [error]

    for (const { path, before } of completed.reverse()) {
      try {
        if (before) replaceFile(path, before)
        else rmSync(path)
      } catch (rollbackError) {
        errors.push(rollbackError)
      }
    }

    throw new AggregateError(errors, 'Could not update development files')
  }
}
