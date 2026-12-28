// The emoji panel. All of these are old enough to show on a five-year-old phone,
// and the ones people use to be crude or violent are left out.
import { load, save } from './store.ts'

const GROUPS: [name: string, tab: string, list: string][] = [
  ['Faces', '😀', '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤧 🥵 🥶 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 💀 🤡 👻 👽 🤖'],
  ['Hands', '👋', '👋 🤚 ✋ 🖖 👌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💪 🤷 🤦 🙋 🙇 💃 🕺 🧘 🏃'],
  ['Hearts', '❤️', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 💕 💞 💓 💗 💖 💘 💝 ✨ ⭐ 🌟 💫 🔥 💯 💥 💢 💤 🎉 🎊 ✅ ❌ ❓ ❗ ♾️'],
  ['Animals and nature', '🐱', '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🦉 🦄 🐝 🦋 🐢 🐍 🐙 🐬 🐳 🦈 🐘 🦥 🌵 🌲 🌴 🌱 🍀 🍁 🌸 🌹 🌻 🌞 🌙 🌈 ☁️ ⛈️ ❄️ 🌊'],
  ['Food', '🍕', '🍎 🍌 🍉 🍇 🍓 🥭 🍍 🥥 🥑 🌶️ 🌽 🥕 🍞 🥐 🧀 🥚 🍳 🥞 🍔 🍟 🍕 🌭 🥪 🌮 🥗 🍝 🍜 🍛 🍣 🥟 🍚 🍦 🍩 🍪 🎂 🍰 🍫 🍬 🍿 ☕ 🍵 🧃 🥤 🧋 🥛'],
  ['Things to do', '🎮', '⚽ 🏀 🏏 🎾 🏐 🏸 🏓 🥊 🏆 🥇 🎮 🕹️ 🎲 ♟️ 🧩 🎨 🎬 🎤 🎧 🎸 🎹 🥁 📚 📖 ✏️ 📝 💻 ⌨️ 📱 📷 🔭 💡 🔒 🔑 ⏰ 📅 💰 🎁 🎈 🚗 🏍️ 🚲 🚂 ✈️ 🚀 🏠 🏫 🏖️ 🏔️ 🌍'],
]

/** One to three emoji and nothing else. */
export function onlyEmoji(text: string): boolean {
  const left = text.replace(/\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]*(\u200d\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]*)*/gu, '•')
  return /^\s*•(\s*•){0,2}\s*$/.test(left) && !text.includes('•')
}

/** Fills `panel` the first time it opens. `pick` gets the emoji that was chosen. */
export function emojiPanel(panel: HTMLElement, pick: (emoji: string) => void) {
  let grid: HTMLElement
  let recent: HTMLElement

  const section = (name: string, list: string[]) => {
    const box = document.createElement('div')
    box.className = 'emoji'
    box.setAttribute('role', 'group')
    box.setAttribute('aria-label', name)
    box.append(...list.map((e) => Object.assign(document.createElement('button'), { type: 'button', textContent: e, tabIndex: -1 })))
    return box
  }

  function build() {
    const tabs = document.createElement('div')
    tabs.className = 'tabs'
    grid = document.createElement('div')
    grid.className = 'emojis'
    recent = section('Recent', load('emoji') ?? [])
    recent.hidden = !recent.childElementCount
    grid.append(recent)
    for (const [name, face, list] of GROUPS) {
      const box = section(name, list.split(' '))
      const tab = Object.assign(document.createElement('button'), { type: 'button', textContent: face, title: name })
      tab.setAttribute('aria-label', name)
      tab.onclick = () => (grid.scrollTop = box.offsetTop - grid.offsetTop)
      grid.append(box)
      tabs.append(tab)
    }
    panel.append(tabs, grid)

    grid.onclick = (e) => {
      const b = (e.target as Element).closest('button')
      if (!b) return
      const emoji = b.textContent!
      pick(emoji)
      save('emoji', [emoji, ...(load('emoji') ?? []).filter((x) => x !== emoji)].slice(0, 16))
    }
    grid.onkeydown = (e) => {
      const all = [...grid.querySelectorAll<HTMLElement>('button')].filter((b) => b.offsetParent)
      const i = all.indexOf(e.target as HTMLElement)
      // Rows are as wide as the panel allows, so up and down look for the nearest one on another line.
      const row = (dir: 1 | -1) => {
        const from = all[i]!
        for (let j = i + dir, best = -1; ; j += dir) {
          const b = all[j]
          if (!b) return best
          if (b.offsetTop === from.offsetTop) continue
          if (best >= 0 && b.offsetTop !== all[best]!.offsetTop) return best
          if (best < 0 || Math.abs(b.offsetLeft - from.offsetLeft) < Math.abs(all[best]!.offsetLeft - from.offsetLeft)) best = j
        }
      }
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: row(1), ArrowUp: row(-1) }[e.key]
      if (to === undefined || i < 0) return
      e.preventDefault()
      focus(all[to])
    }
  }

  const focus = (b: HTMLElement | undefined, go = true) => {
    if (!b) return
    grid.querySelectorAll<HTMLElement>('[tabindex="0"]').forEach((x) => (x.tabIndex = -1))
    b.tabIndex = 0
    if (go) b.focus()
  }

  return {
    open() {
      if (!panel.childElementCount) build()
      // The recent row is filled when the panel opens, so nothing moves under the finger while picking.
      const list = load('emoji') ?? []
      recent.hidden = !list.length
      recent.replaceChildren(...section('', list).children)
      panel.hidden = false
      grid.scrollTop = 0
      focus(grid.querySelector<HTMLElement>('.emoji:not([hidden]) button') ?? undefined, false)
    },
    close: () => void (panel.hidden = true),
    /** For someone who opened it from the keyboard. */
    focus: () => grid.querySelector<HTMLElement>('[tabindex="0"]')?.focus(),
  }
}
