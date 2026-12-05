import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { pipeline } from 'node:stream/promises'

const blocked = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(address, prefix, 'ipv4')
for (const [address, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
]) blocked.addSubnet(address, prefix, 'ipv6')
const globalIpv6 = new net.BlockList()
globalIpv6.addSubnet('2000::', 3, 'ipv6')

export function isPublicAddress(address) {
  const family = net.isIP(address)
  if (family === 4) return !blocked.check(address, 'ipv4')
  if (family === 6) return globalIpv6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
  return false
}

async function openSource(source, signal, redirects = 0) {
  const url = new URL(source)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80'))) {
    throw new Error('unsupported video URL')
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = net.isIP(hostname)
    ? [{ address: hostname, family: net.isIP(hostname) }]
    : await dns.lookup(hostname, { all: true, verbatim: true })
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new Error('unsupported video host')
  }
  const selected = addresses[0]
  const upstream = await new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      headers: { Accept: 'video/*,application/octet-stream;q=0.9,*/*;q=0.8', 'User-Agent': 'Mozilla/5.0' },
      lookup: (_hostname, _options, callback) => callback(null, selected.address, selected.family),
      signal,
      timeout: 30_000,
    }, resolve)
    request.on('timeout', () => request.destroy(new Error('video source timed out')))
    request.on('error', reject)
  })
  if ([301, 302, 303, 307, 308].includes(upstream.statusCode) && upstream.headers.location) {
    upstream.destroy()
    if (redirects >= 5) throw new Error('too many video redirects')
    return openSource(new URL(upstream.headers.location, url).href, signal, redirects + 1)
  }
  return upstream
}

export async function handleVideoDownload(req, res, source) {
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  try {
    const upstream = await openSource(source, controller.signal)
    if (upstream.statusCode !== 200) {
      upstream.destroy()
      res.writeHead(502, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ error: `video source returned ${upstream.statusCode}` }))
    }
    const contentType = upstream.headers['content-type'] || ''
    if (/^(?:text\/html|application\/json)/i.test(contentType)) {
      upstream.destroy()
      res.writeHead(502, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ error: 'video source returned a non-video response' }))
    }
    const headers = {
      'Content-Type': contentType || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }
    if (upstream.headers['content-length']) headers['Content-Length'] = upstream.headers['content-length']
    res.writeHead(200, headers)
    await pipeline(upstream, res)
  } catch (error) {
    if (!controller.signal.aborted) console.warn(`[video-download] ${error.code || error.message || 'source unavailable'}`)
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(502, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'video download source unavailable' }))
    } else if (!res.destroyed) res.destroy()
  }
}
