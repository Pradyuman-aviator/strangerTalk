// Bundles the page into dist/. With --watch it rebuilds on every save.
import { context, build, type BuildOptions } from 'esbuild'
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist')
const watch = process.argv.includes('--watch')

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })
cpSync(join(root, 'public'), dist, { recursive: true })

const options: BuildOptions = {
  absWorkingDir: root,
  entryPoints: [
    { in: 'src/app.ts', out: 'app' },
    { in: 'src/theme.ts', out: 'theme' },
    { in: 'src/app.css', out: 'app' },
    { in: 'src/index.html', out: 'index' },
  ],
  loader: { '.html': 'copy' },
  outdir: dist,
  bundle: true,
  format: 'esm',
  target: ['chrome111', 'firefox115', 'safari16.4'],
  external: ['/fonts/*'],
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
}

if (watch) await (await context(options)).watch()
else await build(options)
