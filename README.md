# Doodle Stranger

Random text chat with strangers. Pick a topic, get matched, talk. No signup, no photos, and messages are end-to-end encrypted, so the server passes them on without being able to read them.

It is for people who are 18 or over.

## Run it

You need Node 22.18 or newer and Go 1.27.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:8090 in two tabs, choose the same topic in both, and press Find someone. Development mode lets two tabs of one browser meet; the real server does not.

| Command | What it does |
|---|---|
| `npm run build` | Builds the site and one server program with the site inside it, in `apps/server/bin` |
| `npm run check` | Build, type checks and every test |
| `cd apps/server && go run ./cmd/loadtest -people 2000` | Fills a server with fake people and times their messages |

## How it is built

```mermaid
flowchart LR
  A[Browser A<br>checks, then encrypts] <-->|WebSocket| S[Go server<br>matches and passes on]
  S <-->|WebSocket| B[Browser B<br>decrypts, then checks]
  S --> R[(Reports file)]
```

| Folder | What is in it |
|---|---|
| `apps/server` | Go: matching, chat rooms, limits against floods, reports, serving the site |
| `apps/web` | TypeScript, no framework: the screens and the chat client |
| `apps/e2e` | Two real clients talking through the real server |
| `packages/e2ee` | The encryption |
| `packages/safety` | Bad words, ages, links and personal details |
| `packages/protocol` | Every message the browser and server may exchange |
| `packages/doodles` | The drawings and the animal faces, sketched live on a canvas |

### Matching

People wait in one queue for each topic and language, plus one for "anything". Finding a partner looks at the front of a queue, so it costs the same with 100 people waiting as with 100,000 (0.6 and 0.9 microseconds in the benchmark). Leaving a queue is also constant time. Two people who have met are kept apart for a day.

### Delivery

Each message has a number. The sender keeps it until the server confirms it, and sends the same encrypted bytes again after a reconnect. The server drops repeats and refuses gaps, so a message arrives once and in order. A lost connection keeps its seat for 30 seconds.

### Encryption

Each chat makes new ECDH P-256 keys in both browsers. HKDF turns the shared secret into one AES-256-GCM key for each direction. Message lengths are padded to hide how much was typed. Keys live in the page's memory and are gone when it closes.

### Reports without reading chats

The server cannot read messages, so how can it trust a report? Every message carries a commitment (an HMAC of its text under a one-time key), and the server stamps that commitment as it passes. A report reveals the text and the key, which lets the server check that the message is real and unchanged. This is called message franking.

### Bad words and age

The word filter is an Aho-Corasick automaton: one pass over the message, however long the word list is. It runs in the browser before encryption, and again on the other side. A message that says its writer is under 18 ends the chat.

Smaller signs, such as school tomorrow, homework or a parent taking the phone, add up to a score. A high score only asks for the birth date again. Signs of college or a job lower it. The points were chosen by hand, not learned from chats, because nobody can read the chats.

### Attacks

| Attack | What stops it |
|---|---|
| Sending HTML or script as a message | Messages are only ever shown as text. The page's policy also makes the browser refuse to turn any text into HTML or script |
| A message built to freeze the other person's page | Every check runs in a bounded time, and a test tries thousands of nasty messages |
| Downloading the site in a loop to use up its data | Each network has a data budget, and so does the whole site. Fonts stop first, because the page works without them |
| Opening connections until nobody else fits | Limits for each network, and a line that says nothing for 10 seconds is dropped. When the server is full, a newcomer takes the place of an idle line from the greediest network |
| One phone using thousands of IPv6 addresses | A whole /56 block counts as one network |
| Floods of messages, searches, pings or half-sent messages | Each has its own limit. Honest bursts are slowed down, not dropped |
| Fake reports to get someone banned | The evidence must be real, and more devices on one network count half |
| Other websites using the chat, or framing this one | The server checks where a connection comes from, and the page refuses to be framed |

The tests for these are in `apps/server/internal/chat/attack_test.go`. Every push is also scanned for known holes in Go and in the packages.

### Load

On a laptop (i5-13450HX), with the fake people running in the same program and no real network: 2,000 people, 1,000 chats, 16,000 messages in 8 seconds. None were lost, and 99% arrived in about a millisecond.

## What it does not do

- **The four-picture safety code is short.** It catches a mix-up, but a dishonest server with enough computing power could fake it. You are also trusting the page the server sends you.
- **The checks run in the browser.** Someone who edits the page can skip the word filter on their side. The other side still checks what arrives.
- **Age checks are not proof.** People can lie about their birthday, and the school-talk score is a guess that can miss a teenager or question an adult.
- **Clearing the browser's storage clears a ban.** That is the price of having no accounts.
- **A large botnet can still take it down.** The limits stop one person or a few networks. Thousands of real addresses together can use up a small free server, or its monthly data.
- **It runs as one server.** Rooms and bans are in memory, so a restart ends every chat. More than one copy would need shared state.

## Deploy

The `Dockerfile` makes one small image that listens on `$PORT`. It needs a host that allows WebSockets and runs a single copy. The image reads each visitor's address from `CF-Connecting-IP`, which Cloudflare sets, and Render sits behind Cloudflare. On any other host, change `-ip-header` in the `Dockerfile` to the header that host sets, or visitors can fake their address. Reports are written to `/data`; without a permanent disk there, they are lost on restart.

## Credits

Drawings use the pen engine from [anidoodle](https://github.com/alexgreensh/anidoodle) (Apache-2.0). Headings use [Kalam](https://github.com/itfoundry/kalam) (SIL Open Font License).
