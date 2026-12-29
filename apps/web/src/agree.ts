// Things that need a yes from both people, such as chill mode and photos.
//
// Each side only ever says whether it wants this. It is on while both do, so the two
// browsers agree once every message has arrived, whatever was pressed and in what order.

/** What has just happened, for the screen to show. Null means nothing worth saying. */
export type Change = 'asked' | 'offered' | 'on' | 'refused' | 'off' | null

export class Agreement {
  mine = false
  theirs = false
  #declined = false // after a no, their asking again makes no noise; the button still works
  #send: (want: boolean) => void

  constructor(send: (want: boolean) => void) {
    this.#send = send
  }

  get on(): boolean {
    return this.mine && this.theirs
  }

  want(yes: boolean): Change {
    if (yes === this.mine && (yes || !this.theirs)) return null
    const was = this.on
    this.mine = yes
    this.#declined = !yes
    this.#send(yes) // a no is sent even when nothing was on: it is the answer to their question
    return this.on ? 'on' : yes ? 'asked' : was ? 'off' : null
  }

  hear(yes: boolean): Change {
    const was = this.on
    const same = this.theirs === yes
    this.theirs = yes
    if (this.on) return was ? null : 'on'
    if (was) {
      // Their no ends our yes too: starting again takes a new one from both.
      this.mine = false
      this.#send(false)
      return 'off'
    }
    if (yes) return same || this.#declined ? null : 'offered'
    return this.mine ? 'refused' : null
  }
}
