import { build } from 'esbuild'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
export async function client(dir, entry) {
  const { name } = JSON.parse(readFileSync(resolve(dir, 'package.json')))
  const path = resolve(dir, entry + '.css')
  const css = existsSync(path) ? readFileSync(path, 'utf8') : ''
  await build({
    entryPoints: [resolve(dir, entry + '.jsx')],
    outfile: resolve(dir, 'lib/client.js'),
    bundle: true,
    format: 'cjs',
    minify: true,
    target: 'es2022',
    charset: 'utf8',
    external: ['react', '@deepseek-ai/dsh-client-ui-primitives'],
    define: { __BUNDLE_NAME__: JSON.stringify(name) },
    banner: {
      js: `window.__ModuleLoader__.load({id:${JSON.stringify(name)},factory:(require)=>{const module={exports:{}};`,
    },
    footer: {
      js: `return module.exports;},meta:()=>({stylesheets:{'client.css':{text:()=>${JSON.stringify(css)}}}})});`,
    },
  })
}
