// 测试运行器：用项目自带 esbuild 把 TS 测试入口打包成 ESM，再交给 Node 执行。
// 项目本身没有测试框架，断言用轻量自检函数，失败时退出码非 0。
import { build } from 'esbuild'
import { writeFileSync, rmSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const out = '/tmp/geo-contract-test-bundle.mjs'

const result = await build({
  entryPoints: [resolve(here, 'geo-contract.test.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  alias: { '@': resolve(root, 'src') },
})

writeFileSync(out, result.outputFiles[0].text)
try {
  await import(pathToFileURL(out).href)
} finally {
  rmSync(out, { force: true })
}
