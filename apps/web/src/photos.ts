// Photos: made small before they leave, and checked before they are shown.

export const MAX_BYTES = 72 << 10 // about a second to send, and 40,000 of them fit in a month of free data
const MAX_SIDE = 1280

export type Photo = { data: Uint8Array<ArrayBuffer>; w: number; h: number }
/** What is said about a photo before its pieces follow. The hash lets a report prove which photo it was. */
export type About = { size: number; hash: string; w: number; h: number }

/** Draws the picture again, smaller. Nothing but the pixels survives that: no place, date or phone model. */
export async function shrink(file: Blob): Promise<Photo> {
  const picture = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const pen = canvas.getContext('2d')!
    for (const [side, quality] of [[MAX_SIDE, 0.72], [1120, 0.66], [960, 0.6], [800, 0.55], [640, 0.5], [480, 0.45], [320, 0.4]] as const) {
      const scale = Math.min(1, side / Math.max(picture.width, picture.height))
      const w = (canvas.width = Math.max(1, Math.round(picture.width * scale)))
      const h = (canvas.height = Math.max(1, Math.round(picture.height * scale)))
      pen.fillStyle = '#fff' // JPEG has no see-through, and would make it black
      pen.fillRect(0, 0, w, h)
      pen.drawImage(picture, 0, 0, w, h)
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
      if (blob && blob.size <= MAX_BYTES) return { data: new Uint8Array(await blob.arrayBuffer()), w, h }
    }
    throw new Error('it will not get small enough')
  } finally {
    picture.close()
  }
}

/**
 * The size a JPEG says it has, or null when it is not a plain JPEG of a sensible size.
 * A tiny file can claim to be 65,000 pixels wide, and opening it would eat all the memory of a phone.
 */
export function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  let size: { w: number; h: number } | null = null
  for (let i = 2; i + 4 <= b.length; ) {
    if (b[i] !== 0xff) return null
    const kind = b[i + 1]!
    if (kind === 0xda) return size // the pixels start here, and the browser reads no size after this
    const length = (b[i + 2]! << 8) | b[i + 3]!
    if (length < 2 || i + 2 + length > b.length) return null
    // C0 to CF start a picture, except these three.
    if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc4 && kind !== 0xc8 && kind !== 0xcc) {
      if (size || length < 8) return null
      const [h, w] = [(b[i + 5]! << 8) | b[i + 6]!, (b[i + 7]! << 8) | b[i + 8]!]
      if (!w || !h || w > MAX_SIDE || h > MAX_SIDE) return null
      size = { w, h }
    }
    i += 2 + length
  }
  return null
}

export async function hashOf(data: Uint8Array<ArrayBuffer>): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
}

export function toBase64(b: Uint8Array): string {
  let s = ''
  for (const byte of b) s += String.fromCharCode(byte)
  return btoa(s)
}

/** The type is written here and never taken from a sender, so it can only be opened as a picture. */
export const jpegUrl = (data: Uint8Array) => `data:image/jpeg;base64,${toBase64(data)}`

/** Puts the pieces of one photo back together, and trusts none of them. */
export class Incoming {
  readonly n: number
  #about: About
  #data: Uint8Array<ArrayBuffer>
  #have = 0
  next = 0

  constructor(n: number, about: About) {
    this.n = n
    this.#about = about
    this.#data = new Uint8Array(about.size)
  }

  get full(): boolean {
    return this.#have === this.#data.length
  }

  /** False means that something is wrong and the photo is lost. */
  add(part: number, data: string): boolean {
    let bytes: string
    try {
      bytes = atob(data)
    } catch {
      return false
    }
    if (part !== this.next || !bytes || this.#have + bytes.length > this.#data.length) return false
    for (let i = 0; i < bytes.length; i++) this.#data[this.#have + i] = bytes.charCodeAt(i)
    this.#have += bytes.length
    this.next++
    return true
  }

  async done(): Promise<Uint8Array<ArrayBuffer> | null> {
    return this.full && jpegSize(this.#data) && (await hashOf(this.#data)) === this.#about.hash ? this.#data : null
  }
}
