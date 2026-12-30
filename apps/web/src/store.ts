// The few things this browser remembers. None of it is sent anywhere except the
// device id, a random number that lets the server keep skipped people apart.

type Saved = {
  device: string
  birth: { year: number; month: number }
  blocked: { why: 'age' | 'cuss' | 'reports'; until: number }
  topic: string
  lang: string
  theme: 'dark' | 'light'
  emoji: string[]
  tips: boolean
  quiet: boolean
}

const memory = new Map<string, string>() // private windows can refuse storage

export function load<K extends keyof Saved>(key: K): Saved[K] | null {
  try {
    const raw = localStorage.getItem(`st:${key}`) ?? memory.get(key)
    return raw ? (JSON.parse(raw) as Saved[K]) : null
  } catch {
    const raw = memory.get(key)
    return raw ? (JSON.parse(raw) as Saved[K]) : null
  }
}

export function save<K extends keyof Saved>(key: K, value: Saved[K]): void {
  memory.set(key, JSON.stringify(value))
  try {
    localStorage.setItem(`st:${key}`, JSON.stringify(value))
  } catch {
    // Kept in memory for this visit.
  }
}

export function deviceId(): string {
  const known = load('device')
  if (known) return known
  const fresh = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
  save('device', fresh)
  return fresh
}
