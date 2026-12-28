// End-to-end encryption for one chat, using only the browser's own WebCrypto.
//
//   ECDH P-256 -> HKDF-SHA-256 -> one AES-256-GCM key per direction
//
// Keys are made for one chat, kept in memory and never saved, so an old chat
// cannot be opened later, not even by the two people who were in it.

const utf8 = new TextEncoder()
const text = new TextDecoder('utf-8', { fatal: true })
const PAD = 128 // plaintext is padded to a multiple of this, to blur how long a message is

export type Sealed = { n: number; ct: string; commit: string }
/** A decrypted message and the one-off key that proves what it said, for reports. */
export type Opened = { text: string; key: string }

export async function newKeys(): Promise<{ priv: CryptoKey; pub: string }> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
  return { priv: pair.privateKey, pub: toBase64(await crypto.subtle.exportKey('raw', pair.publicKey)) }
}

export async function openSession(opts: { priv: CryptoKey; pub: string; peerPub: string; room: string; side: 0 | 1 }): Promise<Session> {
  const { priv, pub, peerPub, room, side } = opts
  const peer = await crypto.subtle.importKey('raw', fromBase64(peerPub), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, priv, 256)
  const root = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey', 'deriveBits'])

  // Both public keys go into every derived key, so a swapped key changes them all.
  const pubs = side === 0 ? `${pub}|${peerPub}` : `${peerPub}|${pub}`
  const params = (use: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8.encode(room), info: utf8.encode(`strangertalk v1|${use}|${pubs}`) })
  const key = (from: number, use: KeyUsage) => crypto.subtle.deriveKey(params(`from ${from}`), root, { name: 'AES-GCM', length: 256 }, false, [use])

  const [mine, theirs, code] = await Promise.all([
    key(side, 'encrypt'),
    key(1 - side, 'decrypt'),
    crypto.subtle.deriveBits(params('safety code'), root, 32),
  ])
  return new Session(mine, theirs, room, side, [...new Uint8Array(code)].map((b) => EMOJI[b % EMOJI.length]!).join(' '))
}

export class Session {
  /** Four pictures both people can compare. The same on both sides unless a key was swapped. */
  readonly code: string
  #mine: CryptoKey
  #theirs: CryptoKey
  #room: string
  #side: number
  #sent = 0

  constructor(mine: CryptoKey, theirs: CryptoKey, room: string, side: 0 | 1, code: string) {
    this.#mine = mine
    this.#theirs = theirs
    this.#room = room
    this.#side = side
    this.code = code
  }

  /**
   * Encrypts the next message. The number is taken here, never passed in, so
   * the same nonce cannot be used twice. To resend, send the same result again.
   */
  async seal(message: string): Promise<Sealed> {
    const n = ++this.#sent
    const key = crypto.getRandomValues(new Uint8Array(32))
    const commit = await commitTo(key, message)
    const json = utf8.encode(JSON.stringify({ k: toBase64(key), m: message }))
    const padded = new Uint8Array(Math.ceil(json.length / PAD) * PAD).fill(32) // JSON ignores trailing spaces
    padded.set(json)
    const ct = await crypto.subtle.encrypt(this.#params(this.#side, n, commit), this.#mine, padded)
    return { n, ct: toBase64(ct), commit }
  }

  /** Decrypts message n from the other person. Throws if anything about it was changed. */
  async open({ n, ct, commit }: Sealed): Promise<Opened> {
    const plain = await crypto.subtle.decrypt(this.#params(1 - this.#side, n, commit), this.#theirs, fromBase64(ct))
    const { k, m } = JSON.parse(text.decode(plain)) as { k: unknown; m: unknown }
    if (typeof k !== 'string' || typeof m !== 'string') throw new Error('malformed message')
    // Without this check a sender could write something awful that can never be reported.
    if ((await commitTo(fromBase64(k), m)) !== commit) throw new Error('message does not match its commitment')
    return { text: m, key: k }
  }

  #params(side: number, n: number, commit: string): AesGcmParams {
    const iv = new Uint8Array(12)
    new DataView(iv.buffer).setBigUint64(4, BigInt(n))
    return { name: 'AES-GCM', iv, additionalData: utf8.encode(`${this.#room}|${side}|${n}|${commit}`) }
  }
}

async function commitTo(key: Uint8Array<ArrayBuffer>, message: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toBase64(await crypto.subtle.sign('HMAC', k, utf8.encode(message)))
}

function toBase64(b: ArrayBuffer | Uint8Array): string {
  let s = ''
  for (const byte of new Uint8Array(b)) s += String.fromCharCode(byte)
  return btoa(s)
}

function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}

// 64 pictures that are easy to tell apart and to say out loud.
const EMOJI = [
  '🐶', '🐱', '🦊', '🐻', '🐼', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🦉', '🐴', '🦄', '🐝',
  '🐢', '🐙', '🐳', '🐘', '🐪', '🌵', '🌲', '🌻', '🍄', '🌙', '⭐', '🌈', '🔥', '⚡', '⛄', '🌊',
  '🍎', '🍌', '🍉', '🍇', '🥭', '🍍', '🥕', '🌽', '🍕', '🍔', '🍩', '🍪', '☕', '🏏', '⚽', '🏀',
  '🎸', '🥁', '🎲', '🎧', '📷', '💡', '🔑', '✂️', '🎈', '🎁', '⏰', '☂️', '🚲', '🚂', '🚀', '⛵',
]
