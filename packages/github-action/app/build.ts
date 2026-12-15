import { cp, mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Build one isolated Vercel function with the Action's exact runtime.
async function build() {
  const output = '.vercel/output'
  const fn = join(output, 'functions/api/github.func')
  await mkdir(fn, { recursive: true })
  await writeFile(join(output, 'config.json'), JSON.stringify({ version: 3 }))
  await writeFile(join(fn, '.vc-config.json'), JSON.stringify({
    runtime: 'nodejs24.x',
    handler: 'index.mjs',
    launcherType: 'Nodejs',
    maxDuration: 45,
  }))
  await writeFile(join(fn, 'index.mjs'), 'export { default } from \'./app/index.ts\'\n')
  for (const name of ['package.json', 'node_modules'])
    await cp(join('runtime', name), join(fn, name), { recursive: true })
  for (const file of await readdir('src')) {
    if (file === 'comment.ts' || (file.startsWith('html') && file.endsWith('.ts') && file !== 'html-main.ts'))
      await cp(join('src', file), join(fn, 'src', file))
  }
  for (const name of [
    'index.ts',
    'webhook.ts',
    'github.ts',
    'scan.ts',
  ])
    await cp(join('app', name), join(fn, 'app', name))
}
build().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
