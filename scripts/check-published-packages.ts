/**
 * Installs each packed public package alone in an empty project, then imports and typechecks every entry.
 *
 * A check in the workspace resolves dev dependencies and source files. A user has neither.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, globSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

interface Manifest {
  name: string
  private?: boolean
  exports: Record<string, string | Record<string, string>>
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

const root = join(import.meta.dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'unlighthouse-published-'))
const readManifest = (path: string): Manifest => JSON.parse(readFileSync(path, 'utf8'))
// `development` and `production` are the conditions that a user or a bundler sets.
const conditionSets = [
  [],
  ['development'],
  ['production'],
]
const failures: string[] = []

function run(command: string, args: string[], cwd: string): string | undefined {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 120_000 })
  if (result.status !== 0)
    return `${result.stdout}${result.stderr}${result.error ?? ''}`.trim()
}

function mustRun(command: string, args: string[], cwd: string): void {
  const failure = run(command, args, cwd)
  if (failure !== undefined)
    throw new Error(`${command} ${args.join(' ')}\n${failure}`)
}

const packages = globSync('packages/*/package.json', { cwd: root })
  .map(path => ({
    dir: join(root, dirname(path)),
    manifest: readManifest(join(root, path)),
  }))
  .filter(({ manifest }) => !manifest.private)
if (!packages.some(({ manifest }) => manifest.name === 'unlighthouse'))
  throw new Error('Found no `unlighthouse` package to check.')

// Third-party packages come from the workspace install, so this check needs no registry.
const overrides: Record<string, string> = {
  '@types/node': `link:${realpathSync(join(root, 'packages/contracts/node_modules/@types/node'))}`,
}
for (const { dir, manifest } of packages) {
  const tarball = join(work, `${basename(dir)}.tgz`)
  mustRun('pnpm', ['pack', '--out', tarball], dir)
  overrides[manifest.name] = `file:${tarball}`
  for (const name of Object.keys({
    ...manifest.dependencies,
    ...manifest.peerDependencies,
  })) {
    if (!packages.some(other => other.manifest.name === name))
      overrides[name] = `link:${realpathSync(join(dir, 'node_modules', name))}`
  }
}

function install(project: string, dependencies: string[]): void {
  mkdirSync(project, { recursive: true })
  writeFileSync(join(project, 'package.json'), JSON.stringify({
    private: true,
    type: 'module',
    dependencies: Object.fromEntries(['@types/node', ...dependencies].map(name => [name, '*'])),
  }))
  // `hoist: false` hides a package that nobody declared.
  writeFileSync(join(project, 'pnpm-workspace.yaml'), JSON.stringify({
    packages: ['.'],
    hoist: false,
    overrides,
  }))
  mustRun('pnpm', [
    'install',
    '--offline',
    '--ignore-scripts',
    '--no-frozen-lockfile',
  ], project)
}

function checkImports(name: string, project: string, entries: string[]): void {
  writeFileSync(join(project, 'import.mjs'), `
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
let failed = false
for (const entry of ${JSON.stringify(entries)}) {
  try {
    const url = import.meta.resolve(entry)
    if (!existsSync(fileURLToPath(url)))
      throw new Error('Missing file: ' + url)
    if (/\\.[cm]?[jt]s$/.test(url))
      await import(url)
  }
  catch (error) {
    failed = true
    console.error(entry + ': ' + error)
  }
}
process.exit(failed ? 1 : 0)
`)
  for (const conditions of conditionSets) {
    const failure = run(process.execPath, [
      ...conditions.map(condition => `--conditions=${condition}`),
      'import.mjs',
    ], project)
    if (failure !== undefined)
      failures.push(`Import ${name} with conditions [${conditions}]\n${failure}`)
  }
}

function checkTypes(name: string, project: string, entries: string[]): void {
  writeFileSync(join(project, 'entries.ts'), entries
    .map((entry, index) => `export type * as entry${index} from '${entry}'\n`)
    .join(''))
  writeFileSync(join(project, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ESNext',
      module: 'NodeNext',
      strict: true,
      noEmit: true,
      skipLibCheck: false,
      types: ['node'],
    },
    include: ['*.ts'],
  }))
  const failure = run(process.execPath, [
    join(root, 'node_modules/typescript/lib/tsc.js'),
    '-p',
    project,
  ], project)
  if (failure === undefined)
    return
  // Third-party packages are links to files outside the project. Their faults are not ours.
  const diagnostics = failure.split('\n').filter(line => /error TS\d+:/.test(line))
  const ours = diagnostics.filter(line => !line.startsWith('../'))
  if (!diagnostics.length || ours.length)
    failures.push(`Typecheck ${name}\n${ours.join('\n') || failure}`)
}

/** Each declared dependency costs every user an install. */
function checkUnusedDependencies(installed: string, manifest: Manifest): void {
  const code = globSync('**/*.{mjs,mts}', { cwd: installed }).map(path => readFileSync(join(installed, path), 'utf8')).join('\n')
  const imported = new Set(Array.from(code.matchAll(/\b(?:from|import)[\s(]*["'](@[^/"']+\/[^/"']+|[^/"']+)/g), match => match[1]))
  const unused = Object.keys(manifest.dependencies ?? {}).filter(name => !imported.has(name))
  if (unused.length)
    failures.push(`Unused dependencies of ${manifest.name}: ${unused.join(', ')}`)
}

try {
  for (const { dir, manifest: { name } } of packages) {
    const project = join(work, `${basename(dir)}-user`)
    install(project, [name])
    const installed = join(project, 'node_modules', name)
    const manifest = readManifest(join(installed, 'package.json'))
    const entries = Object.entries(manifest.exports)
    const specifier = (path: string) => join(name, path)
    const before = failures.length
    checkImports(name, project, entries.map(([path]) => specifier(path)))
    checkUnusedDependencies(installed, manifest)
    if (name === 'unlighthouse')
      copyFileSync(join(root, 'test/fixtures/published-consumer/unlighthouse.config.ts'), join(project, 'unlighthouse.config.ts'))
    // The types of an entry may name an optional peer. The imports above may not need it.
    const optionalPeers = Object.keys(manifest.peerDependenciesMeta ?? {})
    if (optionalPeers.length)
      install(project, [name, ...optionalPeers])
    const typed = entries.filter(([, target]) => typeof target === 'string'
      ? target.endsWith('.mjs')
      : true)
    if (typed.length)
      checkTypes(name, project, typed.map(([path]) => specifier(path)))
    console.log(`${failures.length === before
      ? 'ok'
      : 'FAILED'} ${name}: ${entries.length} entries`)
  }
}
finally {
  rmSync(work, { recursive: true, force: true })
}

if (failures.length) {
  console.error(`\n${failures.join('\n\n')}`)
  process.exitCode = 1
}
