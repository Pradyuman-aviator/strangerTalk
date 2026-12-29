// The messages a browser and the server exchange. The Go side is in
// apps/server/internal/chat/protocol.go; contract.json keeps the lists equal.
import contract from '../contract.json' with { type: 'json' }

export const topics: readonly string[] = contract.topics
export const langs: readonly string[] = contract.langs
export const reasons: readonly string[] = contract.reasons

/** One message shown as evidence in a report, with everything needed to prove it is real. */
export type ReportItem = { n: number; ts: number; text: string; key: string; commit: string; stamp: string }

export type ToServer =
  | { type: 'hello'; device: string }
  | { type: 'find'; topic: string; lang: string; pub: string }
  | { type: 'anyone' | 'cancel' | 'typing' | 'photo' | 'leave' | 'block' }
  | { type: 'resume'; room: string; token: string; have: number }
  | { type: 'msg'; n: number; ct: string; commit: string }
  | { type: 'flag'; kind: 'minor' | 'peer-minor' | 'cuss' }
  | { type: 'report'; room: string; token: string; reason: string; items: ReportItem[] }

export type EndReason = 'you' | 'left' | 'dropped' | 'age' | 'cuss' | 'safety'

export type FromServer =
  | { type: 'welcome' | 'waiting'; online?: number }
  | { type: 'matched'; room: string; token: string; side: 0 | 1; pub: string; mine: string; topic: string; q: number }
  | { type: 'msg'; n: number; ct: string; commit: string; ts: number; stamp: string }
  | { type: 'ack'; n: number }
  | { type: 'typing' }
  | { type: 'photo'; why?: 'busy' | 'wait' }
  | { type: 'peer'; state: 'away' | 'back' }
  | { type: 'resumed'; got: number; state: 'here' | 'away' }
  | { type: 'ended'; why: EndReason; until?: number }
  | { type: 'banned'; why: 'age' | 'cuss' | 'reports'; until: number }
  | { type: 'reported'; count?: number; why?: string }
