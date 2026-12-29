import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hashOf, Incoming, jpegSize, toBase64 } from '../src/photos.ts'

const part = (kind: number, body: number[]) => [0xff, kind, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]
const frame = (w: number, h: number, kind = 0xc0) => part(kind, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0])
const jpeg = (...parts: number[][]) => new Uint8Array([0xff, 0xd8, ...parts.flat(), 0xff, 0xda, 0, 2, 1, 2, 3])

test('the size inside a JPEG is read before the picture is opened', () => {
  assert.deepEqual(jpegSize(jpeg(part(0xe0, [1, 2, 3]), part(0xc4, [9]), frame(640, 480))), { w: 640, h: 480 })
  assert.deepEqual(jpegSize(jpeg(frame(1280, 1280, 0xc2))), { w: 1280, h: 1280 })
})

test('a picture that would fill the memory, or is no JPEG at all, is refused', () => {
  const bad: Record<string, Uint8Array> = {
    huge: jpeg(frame(65_000, 65_000)),
    'a small size, then a huge one': jpeg(frame(10, 10), frame(65_000, 65_000)),
    'no size': jpeg(part(0xe0, [1])),
    'no width': jpeg(frame(0, 10)),
    'cut short': jpeg(frame(640, 480)).slice(0, 9),
    svg: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'),
    png: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    nothing: new Uint8Array(),
  }
  for (const [name, bytes] of Object.entries(bad)) assert.equal(jpegSize(bytes), null, name)
  // Whatever the bytes are, it ends, and it never throws.
  for (let i = 0; i < 20_000; i++) {
    const noise = crypto.getRandomValues(new Uint8Array(60))
    noise.set([0xff, 0xd8, 0xff])
    jpegSize(noise)
  }
})

test('pieces make the same photo again, and only in the right order', async () => {
  const data = jpeg(frame(100, 50), part(0xfe, Array.from({ length: 500 }, (_, i) => i & 255)))
  const about = { size: data.length, hash: await hashOf(data), w: 100, h: 50 }
  const pieces = [data.slice(0, 200), data.slice(200, 400), data.slice(400)].map(toBase64)
  const good = new Incoming(1, about)
  assert.ok(pieces.every((p, i) => good.add(i, p)))
  assert.deepEqual(await good.done(), data)

  const feed = (...list: [number, string][]) => {
    const it = new Incoming(1, about)
    return list.every(([i, p]) => it.add(i, p))
  }
  assert.equal(feed([1, pieces[1]!]), false, 'a gap')
  assert.equal(feed([0, pieces[0]!], [0, pieces[0]!]), false, 'a repeat')
  assert.equal(feed([0, '']), false, 'nothing in it')
  assert.equal(feed([0, '***']), false, 'not base64')
  assert.equal(feed([0, toBase64(new Uint8Array(data.length + 1))]), false, 'more than was announced')

  const other = new Incoming(1, { ...about, hash: await hashOf(new Uint8Array(3)) })
  pieces.forEach((p, i) => other.add(i, p))
  assert.equal(await other.done(), null, 'a different photo than the one announced')
})
