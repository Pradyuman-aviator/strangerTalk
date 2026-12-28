// Copies the built web app to where the Go program embeds it from.
import { cpSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const to = join(import.meta.dirname, '../internal/site/dist')
for (const old of readdirSync(to)) if (old !== '.gitkeep') rmSync(join(to, old), { recursive: true })
cpSync(join(import.meta.dirname, '../../web/dist'), to, { recursive: true })
