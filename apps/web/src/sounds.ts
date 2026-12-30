// The sounds of drawing, made as they are needed, so there is nothing to download.
// A pen on paper is noise that gets louder and brighter the faster the hand moves.
import { BRUSHES, H, W, type Brush } from './doodle.ts'

const VOICE: Record<Brush, { pitch: number; narrow: number; loud: number }> = {
  pen: { pitch: 3600, narrow: 0.8, loud: 0.12 },
  crayon: { pitch: 1500, narrow: 0.6, loud: 0.2 },
  marker: { pitch: 850, narrow: 2.4, loud: 0.2 },
  rainbow: { pitch: 5200, narrow: 1.2, loud: 0.05 },
  eraser: { pitch: 480, narrow: 0.7, loud: 0.34 },
}
const SCALE = [0, 2, 4, 7, 9] // five notes that sound right together in any order
const note = (step: number) => 261.6 * 2 ** ((SCALE[((step % 5) + 5) % 5]! + 12 * Math.floor(step / 5)) / 12)
const across = (x: number) => (x / W - 0.5) * 1.1

export class Sounds {
  on = true
  #ctx: AudioContext | null = null
  #out!: GainNode
  #paper!: AudioBuffer
  #hands = new Map<0 | 1, Hand>()

  /** Browsers allow sound only after a tap, so this runs in one. */
  unlock(): void {
    if (!this.on) return
    if (!this.#ctx) {
      try {
        this.#ctx = new AudioContext({ latencyHint: 'interactive' })
      } catch {
        this.on = false // no sound device: draw in silence
        return
      }
      const soft = this.#ctx.createDynamicsCompressor()
      this.#out = this.#ctx.createGain()
      this.#out.gain.value = 0.7
      this.#out.connect(soft).connect(this.#ctx.destination)
      this.#paper = rough(this.#ctx)
    }
    if (this.#ctx.state === 'suspended') void this.#ctx.resume()
  }

  toggle(on: boolean): void {
    this.on = on
    if (on) return this.unlock()
    this.hush()
    void this.#ctx?.suspend()
  }

  /** The tip of a pen is here now. Called in every frame that it moves. */
  move(who: 0 | 1, brush: number, x: number, y: number, now: number, loud: number): void {
    if (!this.on || this.#ctx?.state !== 'running') return
    let hand = this.#hands.get(who)
    if (hand?.brush !== brush) {
      hand?.stop()
      hand = new Hand(this.#ctx, this.#paper, this.#out, brush)
      this.#hands.set(who, hand)
    }
    const speed = hand.move(x, y, now, loud)
    if (BRUSHES[brush] !== 'rainbow' || speed < 0.05 || !hand.ring(x, y, now)) return
    this.pluck(Math.round((1 - y / H) * 14) + 2, 0.13 * loud, across(x))
  }

  lift(who: 0 | 1): void {
    this.#hands.get(who)?.stop()
    this.#hands.delete(who)
  }

  hush(): void {
    for (const who of [0, 1] as const) this.lift(who)
  }

  /** One key of a music box. */
  pluck(step: number, loud = 0.16, pan = 0, wait = 0): void {
    const ctx = this.#ctx
    if (!this.on || ctx?.state !== 'running') return
    const at = ctx.currentTime + wait
    const side = new StereoPannerNode(ctx, { pan })
    side.connect(this.#out)
    for (const [times, part, length] of [[1, 1, 0.7], [3.01, 0.22, 0.25]] as const) {
      const osc = new OscillatorNode(ctx, { frequency: note(step) * times })
      const gain = new GainNode(ctx, { gain: 0 })
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(loud * part, at + 0.005)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
      osc.connect(gain).connect(side)
      osc.start(at)
      osc.stop(at + length)
    }
  }

  /** A stamp: a few notes going up. */
  chime(x: number, loud = 1): void {
    ;[5, 7, 9, 12].forEach((n, i) => this.pluck(n, 0.12 * loud, across(x), i * 0.07))
  }

  takeBack(): void {
    ;[8, 5, 3].forEach((n, i) => this.pluck(n, 0.09, 0, i * 0.05))
  }

  /** A page turning: paper that starts dull, gets bright, and is gone. */
  turn(): void {
    const ctx = this.#ctx
    if (!this.on || ctx?.state !== 'running') return
    const at = ctx.currentTime
    const src = new AudioBufferSourceNode(ctx, { buffer: this.#paper, loop: true })
    const tone = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 500, Q: 0.7 })
    const gain = new GainNode(ctx, { gain: 0 })
    tone.frequency.setValueAtTime(500, at)
    tone.frequency.exponentialRampToValueAtTime(4200, at + 0.28)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.34, at + 0.16)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42)
    src.connect(tone).connect(gain).connect(this.#out)
    src.start(at)
    src.stop(at + 0.45)
  }
}

/** One pen on the paper. */
class Hand {
  readonly brush: number
  #ctx: AudioContext
  #src: AudioBufferSourceNode
  #tone: BiquadFilterNode
  #gain: GainNode
  #pan: StereoPannerNode
  #last: { x: number; y: number; at: number } | null = null
  #speed = 0
  #rang = { x: -999, y: -999, at: 0 }

  constructor(ctx: AudioContext, paper: AudioBuffer, out: AudioNode, brush: number) {
    const voice = VOICE[BRUSHES[brush]!]
    this.brush = brush
    this.#ctx = ctx
    this.#src = new AudioBufferSourceNode(ctx, { buffer: paper, loop: true })
    this.#tone = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: voice.pitch, Q: voice.narrow })
    this.#gain = new GainNode(ctx, { gain: 0 })
    this.#pan = new StereoPannerNode(ctx)
    this.#src.connect(this.#tone).connect(this.#gain).connect(this.#pan).connect(out)
    this.#src.start(0, Math.random())
  }

  /** Returns how fast it goes: 1 is a quick stroke. */
  move(x: number, y: number, now: number, loud: number): number {
    const last = this.#last
    this.#last = { x, y, at: now }
    if (!last || now <= last.at) return this.#speed
    this.#speed += (Math.min(1.4, Math.hypot(x - last.x, y - last.y) / (now - last.at) / 1.6) - this.#speed) * 0.4
    const voice = VOICE[BRUSHES[this.brush]!]
    const at = this.#ctx.currentTime
    this.#gain.gain.cancelScheduledValues(at)
    this.#gain.gain.setTargetAtTime(voice.loud * loud * this.#speed ** 0.7, at, 0.018)
    this.#gain.gain.setTargetAtTime(0, at + 0.07, 0.04) // a hand that stops makes no sound, and sends no more frames
    this.#tone.frequency.setTargetAtTime(voice.pitch * (0.75 + 0.5 * this.#speed), at, 0.03)
    this.#pan.pan.setTargetAtTime(across(x), at, 0.05)
    return this.#speed
  }

  /** Whether it has come far enough for the next note. */
  ring(x: number, y: number, now: number): boolean {
    if (now - this.#rang.at < 75 || Math.hypot(x - this.#rang.x, y - this.#rang.y) < 55) return false
    this.#rang = { x, y, at: now }
    return true
  }

  stop(): void {
    const at = this.#ctx.currentTime
    this.#gain.gain.cancelScheduledValues(at)
    this.#gain.gain.setTargetAtTime(0, at, 0.025)
    this.#src.stop(at + 0.2)
  }
}

/** Two seconds of paper: noise that catches on something every now and then. */
function rough(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let catching = 0.6
  let target = 0.6
  for (let i = 0; i < data.length; i++) {
    if (i % 180 === 0) target = 0.35 + Math.random() * 0.65
    catching += (target - catching) * 0.01
    data[i] = (Math.random() * 2 - 1) * catching
  }
  return buffer
}
