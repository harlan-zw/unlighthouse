import { execFileSync } from 'node:child_process'
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Keep queue dependencies out of the public Action's runtime.
async function build() {
  const output = '.vercel/output'
  const webhook = join(output, 'functions/api/github.func')
  const worker = join(output, 'functions/api/scan.func')
  const sdk = join(webhook, 'app')
  await mkdir(sdk, { recursive: true })
  // npm cannot resolve the workspace’s catalog specifiers in a standalone build.
  const manifest = JSON.parse(await readFile('app/package.json', 'utf8'))
  const lock = JSON.parse(await readFile('app/package-lock.json', 'utf8'))
  manifest.dependencies = lock.packages[''].dependencies
  await writeFile(join(sdk, 'package.json'), JSON.stringify(manifest))
  await cp('app/package-lock.json', join(sdk, 'package-lock.json'))
  execFileSync('npm', [
    'ci',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
  ], { cwd: sdk, stdio: 'inherit' })
  await cp(sdk, join(worker, 'app'), { recursive: true })
  await writeFile(join(output, 'config.json'), JSON.stringify({ version: 3 }))
  for (const fn of [webhook, worker]) {
    const entry = fn === worker
      ? 'worker'
      : 'index'
    await writeFile(join(fn, '.vc-config.json'), JSON.stringify({
      runtime: 'nodejs24.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      // The queue callback needs parsed JSON. GitHub signatures require raw bytes.
      shouldAddHelpers: fn === worker,
      maxDuration: fn === worker
        ? 60
        : 10,
      experimentalTriggers: fn === worker
        ? [
            // Build Output API functions need an explicit consumer name.
            {
              type: 'queue/v2beta',
              topic: 'unlighthouse-preview',
              consumer: 'api_Sscan',
              maxConcurrency: 1,
              retryAfterSeconds: 60,
            },
          ]
        : undefined,
    }))
    await writeFile(join(fn, 'index.mjs'), `export { default } from './app/${entry}.ts'\n`)
    for (const name of ['package.json', 'node_modules'])
      await cp(join('runtime', name), join(fn, name), { recursive: true })
    for (const file of await readdir('src')) {
      if (file === 'comment.ts' || (file.startsWith('html') && file.endsWith('.ts') && file !== 'html-main.ts'))
        await cp(join('src', file), join(fn, 'src', file))
    }
    for (const file of await readdir('app')) {
      if (file.endsWith('.ts') && file !== 'build.ts')
        await cp(join('app', file), join(fn, 'app', file))
    }
  }
}
build().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
