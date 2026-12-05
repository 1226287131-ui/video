import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchVideoForDownload } from '../src/videoDownload.ts'
import { isPublicAddress } from '../server/download-proxy.mjs'

test('downloads a readable video directly', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    return new Response('video')
  })
  const blob = await fetchVideoForDownload('https://media.example/video.mp4')
  assert.equal(await blob.text(), 'video')
  assert.equal(calls.length, 1)
})

test('uses the download proxy when a cross-origin video cannot be read', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    if (calls.length === 1) throw new TypeError('Failed to fetch')
    return new Response('video')
  })
  const blob = await fetchVideoForDownload('https://media.example/video.mp4?signature=abc')
  assert.equal(await blob.text(), 'video')
  assert.equal(calls[1], '/api/video-proxy/download?url=https%3A%2F%2Fmedia.example%2Fvideo.mp4%3Fsignature%3Dabc')
})

test('reports failure instead of opening the source when the proxy fails', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('unavailable', { status: 502 }))
  await assert.rejects(fetchVideoForDownload('https://media.example/video.mp4'))
})

test('never sends an authenticated request to the download proxy', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    throw new TypeError('Failed to fetch')
  })
  await assert.rejects(fetchVideoForDownload('https://api.example/content', 'secret'))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer secret')
})

test('blocks private and special-use addresses in the download proxy', () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1', '::1', '::ffff:127.0.0.1', '2001:db8::1', '2002:7f00:1::']) {
    assert.equal(isPublicAddress(address), false, address)
  }
  for (const address of ['8.8.8.8', '2606:4700:4700::1111']) {
    assert.equal(isPublicAddress(address), true, address)
  }
})
