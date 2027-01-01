// The extension talks to a local ActivityWatch server on 127.0.0.1 by default.
// The server setting takes either a port (another local server, for example one
// per OS user on a shared machine) or a full http(s) URL (a server on another
// machine, for example one that several computers report to).
export const DEFAULT_PORT = 5600
export const TESTING_PORT = 5666

/**
 * Returns the server origin (`http://host:port`, no trailing slash) for a port
 * or an http(s) URL, or undefined for blank or invalid input. A URL must not
 * carry credentials, a path, a query or a fragment: the API lives at `/api`.
 */
export function parseServerUrl(value: unknown): string | undefined {
  const text = typeof value === 'number' ? String(value) : value
  if (typeof text !== 'string') return undefined
  const trimmed = text.trim()
  if (/^\d+$/.test(trimmed)) {
    const port = Number(trimmed)
    return port >= 1 && port <= 65535 ? `http://127.0.0.1:${port}` : undefined
  }
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return undefined
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  if (url.username || url.password || url.search || url.hash) return undefined
  if (url.pathname !== '/') return undefined
  return url.origin
}

export function serverBaseUrl(value: unknown, testing: boolean): string {
  return (
    parseServerUrl(value) ??
    `http://127.0.0.1:${testing ? TESTING_PORT : DEFAULT_PORT}`
  )
}

/** True when the origin is this machine, which the manifest already permits. */
export function isLoopbackOrigin(origin: string): boolean {
  const { hostname } = new URL(origin)
  return (
    hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]'
  )
}
