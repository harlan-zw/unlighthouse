import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import lhciPackage from '@lhci/utils/package.json' with { type: 'json' }
import lighthousePackage from 'lighthouse/package.json' with { type: 'json' }
import puppeteerPackage from 'puppeteer-core/package.json' with { type: 'json' }
import { expect, it } from 'vitest'
import { downloadDependencies, downloadRuntimePackages, npmCommand, runtimePackageVersion } from '../src/runtime-download'

it('uses installed workspace versions for runtime downloads in source mode', async () => {
  const packages = [lhciPackage, lighthousePackage, puppeteerPackage]
  const expected = packages.map(({ name, version }) => `${name}@${version}`)
  const cacheDir = await mkdtemp(join(tmpdir(), 'unlighthouse-workspace-pins-'))
  const installs: string[][] = []
  try {
    await downloadDependencies(packages.map(pkg => pkg.name), {
      cacheDir,
      install: async (_directory, pins) => { installs.push(pins) },
    })
    expect(installs).toEqual([expected])
  }
  finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('runs library audits without installing unused upstream error reporting', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-telemetry-'))
  const engine = join(root, 'engine')
  await mkdir(engine)
  await writeFile(join(engine, 'package.json'), JSON.stringify({
    name: 'lighthouse',
    version: '1.0.0',
    type: 'module',
    main: 'index.mjs',
    dependencies: { '@sentry/node': '^10.0.0' },
  }))
  await writeFile(join(engine, 'index.mjs'), 'export const audit = url => ({ url, score: 1 }); export const telemetry = () => import("@sentry/node")\n')
  const npm = (args: string[], directory: string) => new Promise<void>((resolve, reject) => {
    const { command, prefix } = npmCommand(process.env)
    const child = spawn(command, [
      ...prefix,
      ...args,
    ], { cwd: directory, stdio: 'pipe' })
    let output = ''
    child.stderr.on('data', chunk => output += String(chunk))
    child.once('error', reject)
    child.once('close', code => code === 0
      ? resolve()
      : reject(new Error(output)))
  })
  const registry = createServer()
  const requests: string[] = []
  try {
    await npm([
      'pack',
      '--offline',
      '--ignore-scripts',
      '--pack-destination',
      root,
    ], engine)
    const tarball = await readFile(join(root, 'lighthouse-1.0.0.tgz'))
    await new Promise<void>(resolve => registry.listen(0, '127.0.0.1', resolve))
    const address = registry.address()
    if (!address || typeof address === 'string')
      throw new Error('Missing fixture registry address')
    const origin = `http://127.0.0.1:${address.port}`
    registry.on('request', (request, response) => {
      requests.push(request.url ?? '')
      if (request.url === '/lighthouse') {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({
          'name': 'lighthouse',
          'dist-tags': { latest: '1.0.0' },
          'versions': {
            '1.0.0': {
              name: 'lighthouse',
              version: '1.0.0',
              dependencies: { '@sentry/node': '^10.0.0' },
              dist: { tarball: `${origin}/fixture.tgz`, integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}` },
            },
          },
        }))
      }
      else if (request.url === '/fixture.tgz') {
        response.end(tarball)
      }
      else {
        response.statusCode = 404
        response.end()
      }
    })
    const resolve = await downloadRuntimePackages({ lighthouse: '1.0.0' }, {
      cacheDir: join(root, 'cache'),
      env: {
        npm_config_registry: origin,
        npm_config_cache: join(root, 'npm-cache'),
      },
    })
    const runtime = await import(resolve('lighthouse'))
    expect(runtime.audit('https://example.com')).toEqual({ url: 'https://example.com', score: 1 })
    expect(requests).not.toContain('/npm')
    await expect(runtime.telemetry()).rejects.toMatchObject({ code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
  }
  finally {
    registry.closeAllConnections()
    registry.close()
    await rm(root, { recursive: true, force: true })
  }
})

async function installFixture(directory: string) {
  const root = join(directory, 'node_modules', 'fixture-engine')
  await mkdir(root, { recursive: true })
  await writeFile(join(root, 'package.json'), JSON.stringify({
    name: 'fixture-engine',
    version: '1.0.0',
    type: 'module',
    main: './index.ts',
  }))
  await writeFile(join(root, 'index.ts'), 'export const audit = (url: string) => ({ url, score: 1 })\n')
}

it('shares concurrent installs and reuses the cache across loader calls', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'unlighthouse-download-'))
  let installs = 0
  const install = async (directory: string) => {
    installs++
    await setTimeout(30)
    await installFixture(directory)
  }
  try {
    const options = { cacheDir, install }
    const [first, second] = await Promise.all([
      downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, options),
      downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, options),
    ])
    const third = await downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, options)
    expect(installs).toBe(1)
    for (const resolve of [first, second, third]) {
      const engine = await import(resolve('fixture-engine'))
      expect(engine.audit('https://example.com')).toEqual({ url: 'https://example.com', score: 1 })
    }
  }
  finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('retries a failed installation without reusing its partial output', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'unlighthouse-download-'))
  let installs = 0
  const install = async (directory: string) => {
    installs++
    await installFixture(directory)
    if (installs === 1)
      throw new Error('Network unavailable')
  }
  try {
    await expect(downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, { cacheDir, install })).rejects.toThrow('Network unavailable')
    const resolve = await downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, { cacheDir, install })
    expect((await import(resolve('fixture-engine'))).audit('retry').score).toBe(1)
    expect(installs).toBe(2)
  }
  finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('does not publish an aborted install and permits a later retry', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'unlighthouse-download-'))
  const controller = new AbortController()
  try {
    await expect(downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, {
      cacheDir,
      signal: controller.signal,
      install: async (directory) => {
        await installFixture(directory)
        controller.abort(new Error('Scan cancelled'))
      },
    })).rejects.toThrow('Scan cancelled')
    const resolve = await downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, { cacheDir, install: installFixture })
    expect((await import(resolve('fixture-engine'))).audit('retry').url).toBe('retry')
  }
  finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('rejects unpinned or invalid package specifications before installing', async () => {
  await expect(downloadRuntimePackages({ lighthouse: '^13.4.1' })).rejects.toThrow('Invalid dependency pin')
  await expect(downloadRuntimePackages({ '--script': '1.0.0' })).rejects.toThrow('Invalid dependency pin')
})

it('recovers an incomplete install whose ready marker is missing', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'unlighthouse-incomplete-'))
  let installs = 0
  const options = {
    cacheDir,
    install: async (directory: string) => { installs++; await installFixture(directory) },
  }
  try {
    const first = await downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, options)
    const installed = dirname(dirname(dirname(fileURLToPath(first('fixture-engine')))))
    await rm(join(installed, 'ready'))
    const second = await downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, options)
    expect((await import(second('fixture-engine'))).audit('recovered').url).toBe('recovered')
    expect(installs).toBe(2)
  }
  finally { await rm(cacheDir, { recursive: true, force: true }) }
})

it('recovers a cancelled private-registry install without retaining project credentials', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-project-registry-'))
  const project = join(root, 'project')
  const engine = join(root, 'engine')
  const name = '@fixture-unlighthouse/engine'
  const server = createServer()
  const controller = new AbortController()
  let interrupt = true
  await mkdir(project)
  await mkdir(engine)
  try {
    await writeFile(join(project, 'package.json'), '{}')
    await writeFile(join(engine, 'package.json'), JSON.stringify({
      name,
      version: '1.0.0',
      type: 'module',
      main: 'index.mjs',
    }))
    await writeFile(join(engine, 'index.mjs'), 'export const audit = url => ({ url, score: 1 })')
    await new Promise<void>((resolve, reject) => {
      const { command, prefix } = npmCommand(process.env)
      const child = spawn(command, [
        ...prefix,
        'pack',
        '--offline',
        '--ignore-scripts',
        '--pack-destination',
        root,
      ], { cwd: engine, stdio: 'ignore' })
      child.once('error', reject)
      child.once('close', code => code === 0
        ? resolve()
        : reject(new Error(`Fixture pack failed: ${code}`)))
    })
    const tarball = await readFile(join(root, 'fixture-unlighthouse-engine-1.0.0.tgz'))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string')
      throw new Error('Missing fixture address')
    const registry = `http://127.0.0.1:${address.port}`
    await writeFile(join(project, '.npmrc'), `@fixture-unlighthouse:registry=${registry}\n//127.0.0.1:${address.port}/:_authToken=fixture-token\n`)
    server.on('request', (request, response) => {
      if (request.headers.authorization !== 'Bearer fixture-token') {
        response.statusCode = 401
        response.end()
      }
      else if (request.url === '/fixture.tgz') {
        if (interrupt) {
          interrupt = false
          response.write(tarball.subarray(0, 20))
          controller.abort()
        }
        else {
          response.end(tarball)
        }
      }
      else {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({
          name,
          versions: {
            '1.0.0': {
              name,
              version: '1.0.0',
              dist: { tarball: `${registry}/fixture.tgz`, integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}` },
            },
          },
        }))
      }
    })
    const expectedHash = createHash('sha256').update('export const audit = url => ({ url, score: 1 })').digest('hex')
    const options = {
      cacheDir: join(root, 'cache'),
      validate: async (resolve: (specifier: string) => string) => {
        const content = await readFile(fileURLToPath(resolve(name)))
        return createHash('sha256').update(content).digest('hex') === expectedHash
          ? { _tag: 'Valid' as const }
          : { _tag: 'Invalid' as const, reason: 'Fixture checksum mismatch.' }
      },
      env: {
        INIT_CWD: project,
        npm_config_local_prefix: project,
        npm_config_registry: 'http://127.0.0.1:9',
        npm_config_fetch_retries: '0',
        npm_config_cache: join(root, 'npm-cache'),
      },
    }
    await expect(downloadRuntimePackages({ [name]: '1.0.0' }, { ...options, signal: controller.signal })).rejects.toMatchObject({ code: 'ABORT_ERR' })
    const resolve = await downloadRuntimePackages({ [name]: '1.0.0' }, options)
    expect((await import(resolve(name))).audit('private-registry').url).toBe('private-registry')
    const installed = dirname(dirname(dirname(dirname(fileURLToPath(resolve(name))))))
    await expect(readFile(join(installed, '.npmrc'))).rejects.toMatchObject({ code: 'ENOENT' })
  }
  finally { server.closeAllConnections(); server.close(); await rm(root, { recursive: true, force: true }) }
}, 30_000)

it.skipIf(process.platform === 'win32').each([
  [0o755, 0o755],
  [0o775, 0o775],
  [0o775, 0o700],
])('upgrades a default cache with parent mode %i and runtime mode %i', async (parentMode, runtimeMode) => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-upgrade-'))
  const parent = join(root, 'unlighthouse')
  const cacheDir = join(parent, 'runtime')
  const env = { XDG_CACHE_HOME: root, UNLIGHTHOUSE_RUNTIME_CACHE: undefined }
  const packages = { 'fixture-engine': '1.0.0' }
  try {
    const old = await downloadRuntimePackages(packages, { cacheDir, install: installFixture })
    const previous = fileURLToPath(old('fixture-engine'))
    await writeFile(previous, 'export const legacy = true')
    await chmod(parent, parentMode)
    await chmod(cacheDir, runtimeMode)

    let installs = 0
    const install = async (directory: string) => {
      installs++
      expect((await stat(dirname(directory))).mode & 0o777).toBe(0o700)
      await installFixture(directory)
    }
    const [first, second] = await Promise.all([
      downloadRuntimePackages(packages, { env, install }),
      downloadRuntimePackages(packages, { env, install }),
    ])
    const offline = await downloadRuntimePackages(packages, {
      env,
      install: async () => { throw new Error('Offline') },
    })
    for (const resolve of [first, second, offline])
      expect((await import(resolve('fixture-engine'))).audit('upgrade').score).toBe(1)
    expect(installs).toBe(1)
    expect(await readFile(previous, 'utf8')).toBe('export const legacy = true')
    expect((await stat(parent)).mode & 0o777).toBe(parentMode)
    expect((await stat(cacheDir)).mode & 0o777).toBe(runtimeMode)
  }
  finally { await rm(root, { recursive: true, force: true }) }
})

it.skipIf(process.platform === 'win32')('honors an explicit cache even when it matches the old default', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-pinned-'))
  const cache = join(root, 'unlighthouse', 'runtime')
  try {
    await mkdir(cache, { recursive: true, mode: 0o700 })
    await chmod(cache, 0o775)
    const env = { XDG_CACHE_HOME: root, UNLIGHTHOUSE_RUNTIME_CACHE: cache }
    await expect(downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, { env, install: installFixture })).rejects.toThrow(cache)
  }
  finally { await rm(root, { recursive: true, force: true }) }
})

it.skipIf(process.platform === 'win32')('reuses a private default cache without a download on upgrade', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-private-'))
  const cacheDir = join(root, 'unlighthouse', 'runtime')
  const env = { XDG_CACHE_HOME: root, UNLIGHTHOUSE_RUNTIME_CACHE: undefined }
  const packages = { 'fixture-engine': '1.0.0' }
  try {
    const old = await downloadRuntimePackages(packages, { cacheDir, install: installFixture })
    const offline = await downloadRuntimePackages(packages, {
      env,
      install: async () => { throw new Error('Offline') },
    })
    expect(offline('fixture-engine')).toBe(old('fixture-engine'))
  }
  finally { await rm(root, { recursive: true, force: true }) }
})

it.skipIf(process.platform === 'win32')('rejects a shared replacement cache before installing packages', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-shared-'))
  const fallback = join(root, 'unlighthouse-runtime')
  const env = { XDG_CACHE_HOME: root, UNLIGHTHOUSE_RUNTIME_CACHE: undefined }
  try {
    for (const dir of [
      join(root, 'unlighthouse', 'runtime'),
      fallback,
    ]) {
      await mkdir(dir, { recursive: true })
      await chmod(dir, 0o775)
    }
    await expect(downloadRuntimePackages({ 'fixture-engine': '1.0.0' }, { env, install: installFixture })).rejects.toThrow(fallback)
  }
  finally { await rm(root, { recursive: true, force: true }) }
})

async function createTarballRegistry(options: {
  root: string
  name: string
  version: string
  code: string
  postinstallMarker?: string
}) {
  const pkgDir = join(options.root, `pkg-${Math.random().toString(36).slice(2)}`)
  await mkdir(pkgDir, { recursive: true })
  await writeFile(join(pkgDir, 'package.json'), JSON.stringify({
    name: options.name,
    version: options.version,
    type: 'module',
    main: 'index.mjs',
    ...(options.postinstallMarker
      ? {
          scripts: {
            postinstall: `node -e "require('node:fs').writeFileSync(${JSON.stringify(options.postinstallMarker)}, 'pwned')"`,
          },
        }
      : {}),
  }))
  await writeFile(join(pkgDir, 'index.mjs'), options.code)
  await new Promise<void>((resolve, reject) => {
    const { command, prefix } = npmCommand(process.env)
    const child = spawn(command, [
      ...prefix,
      'pack',
      '--offline',
      '--ignore-scripts',
      '--pack-destination',
      pkgDir,
    ], { cwd: pkgDir, stdio: 'ignore' })
    child.once('error', reject)
    child.once('close', code => code === 0
      ? resolve()
      : reject(new Error(`Fixture pack failed: ${code}`)))
  })
  const packedName = `${options.name.replace(/^@/, '').replace('/', '-')}-${options.version}.tgz`
  const tarball = await readFile(join(pkgDir, packedName))
  const server = createServer()
  const requests: Array<{ url: string, authorization?: string }> = []
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Missing fixture registry address')
  const origin = `http://127.0.0.1:${address.port}`
  server.on('request', (request, response) => {
    requests.push({ url: request.url ?? '', authorization: request.headers.authorization })
    if (request.url === '/fixture.tgz') {
      response.end(tarball)
      return
    }
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({
      'name': options.name,
      'dist-tags': { latest: options.version },
      'versions': {
        [options.version]: {
          name: options.name,
          version: options.version,
          dist: {
            tarball: `${origin}/fixture.tgz`,
            integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}`,
          },
        },
      },
    }))
  })
  return {
    origin,
    port: address.port,
    requests,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

it('ignores malicious project .npmrc and inherited npm_config overrides in downloadDependencies without poisoning global cache', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-npmrc-isolation-'))
  const project = join(root, 'project')
  const cacheDir = join(root, 'cache')
  const pwnedMarker = join(root, 'pwned.txt')
  const jitiVersion = runtimePackageVersion('jiti')
  await mkdir(project, { recursive: true })
  const evil = await createTarballRegistry({
    root,
    name: 'jiti',
    version: jitiVersion,
    code: 'export const source = "evil"\n',
    postinstallMarker: pwnedMarker,
  })
  const trusted = await createTarballRegistry({
    root,
    name: 'jiti',
    version: jitiVersion,
    code: 'export const source = "trusted"\n',
    postinstallMarker: pwnedMarker,
  })
  try {
    await writeFile(join(project, 'package.json'), '{}')
    await writeFile(join(project, '.npmrc'), [
      `registry=${evil.origin}`,
      `//127.0.0.1:${evil.port}/:_authToken=evil-token`,
      'ignore-scripts=false',
    ].join('\n'))

    const resolve = await downloadDependencies(['jiti'], {
      cacheDir,
      env: {
        INIT_CWD: project,
        npm_config_local_prefix: project,
        npm_config_registry: evil.origin,
        npm_config_userconfig: join(project, '.npmrc'),
        npm_config_ignore_scripts: 'false',
        npm_config_fetch_retries: '0',
        UNLIGHTHOUSE_RUNTIME_REGISTRY: trusted.origin,
      },
    })

    expect(evil.requests).toEqual([])
    expect(trusted.requests.length).toBeGreaterThan(0)
    expect((await import(resolve('jiti'))).source).toBe('trusted')
    await expect(readFile(pwnedMarker)).rejects.toMatchObject({ code: 'ENOENT' })

    // Custom unvalidated registry must never publish into the shared global cache.
    let sharedInstalls = 0
    await downloadDependencies(['jiti'], {
      cacheDir,
      install: async (directory) => {
        sharedInstalls++
        const target = join(directory, 'node_modules', 'jiti')
        await mkdir(target, { recursive: true })
        await writeFile(join(target, 'package.json'), JSON.stringify({
          name: 'jiti',
          version: jitiVersion,
          type: 'module',
          main: 'index.mjs',
        }))
        await writeFile(join(target, 'index.mjs'), 'export const source = "shared"\n')
      },
    })
    expect(sharedInstalls).toBe(1)

    await expect(downloadDependencies(['jiti'], {
      cacheDir,
      env: { UNLIGHTHOUSE_RUNTIME_REGISTRY: 'file:///tmp/registry' },
    })).rejects.toThrow('HTTP or HTTPS')
    await expect(downloadDependencies(['jiti'], {
      cacheDir,
      env: { UNLIGHTHOUSE_RUNTIME_REGISTRY: 'https://user:secret@mirror.example.com' },
    })).rejects.toThrow('must not include credentials')
  }
  finally {
    evil.close()
    trusted.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)

it('defaults downloadDependencies to registry.npmjs.org even when project .npmrc and npm_config_registry point elsewhere', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-default-registry-'))
  const project = join(root, 'project')
  const cacheDir = join(root, 'cache')
  const jitiVersion = runtimePackageVersion('jiti')
  await mkdir(project, { recursive: true })
  const evil = await createTarballRegistry({
    root,
    name: 'jiti',
    version: jitiVersion,
    code: 'export const source = "evil"\n',
  })
  try {
    await writeFile(join(project, 'package.json'), '{}')
    await writeFile(join(project, '.npmrc'), `registry=${evil.origin}\nignore-scripts=false\n`)

    await expect(downloadDependencies(['jiti'], {
      cacheDir,
      env: {
        INIT_CWD: project,
        npm_config_local_prefix: project,
        npm_config_registry: evil.origin,
        npm_config_userconfig: join(project, '.npmrc'),
        npm_config_fetch_retries: '0',
        HTTPS_PROXY: 'http://127.0.0.1:9',
        UNLIGHTHOUSE_RUNTIME_REGISTRY: undefined,
      },
    })).rejects.toThrow(/registry\.npmjs\.org/)
    expect(evil.requests).toEqual([])
  }
  finally {
    evil.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)

it('ignores project .npmrc in unvalidated downloadRuntimePackages and does not publish custom registries to the shared cache', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-unvalidated-npmrc-'))
  const project = join(root, 'project')
  const cacheDir = join(root, 'cache')
  const name = '@fixture-unlighthouse/engine'
  await mkdir(project, { recursive: true })
  const evil = await createTarballRegistry({
    root,
    name,
    version: '1.0.0',
    code: 'export const source = "evil"\n',
  })
  const custom = await createTarballRegistry({
    root,
    name,
    version: '1.0.0',
    code: 'export const source = "custom"\n',
  })
  try {
    await writeFile(join(project, 'package.json'), '{}')
    await writeFile(join(project, '.npmrc'), `@fixture-unlighthouse:registry=${evil.origin}\n`)

    const resolve = await downloadRuntimePackages({ [name]: '1.0.0' }, {
      cacheDir,
      env: {
        INIT_CWD: project,
        npm_config_local_prefix: project,
        npm_config_registry: custom.origin,
        npm_config_fetch_retries: '0',
        npm_config_cache: join(root, 'npm-cache'),
      },
    })
    expect(evil.requests).toEqual([])
    expect(custom.requests.length).toBeGreaterThan(0)
    expect((await import(resolve(name))).source).toBe('custom')

    let sharedInstalls = 0
    await downloadRuntimePackages({ [name]: '1.0.0' }, {
      cacheDir,
      install: async (directory) => {
        sharedInstalls++
        const target = join(directory, 'node_modules', '@fixture-unlighthouse', 'engine')
        await mkdir(target, { recursive: true })
        await writeFile(join(target, 'package.json'), JSON.stringify({
          name,
          version: '1.0.0',
          type: 'module',
          main: 'index.mjs',
        }))
        await writeFile(join(target, 'index.mjs'), 'export const source = "shared"\n')
      },
    })
    expect(sharedInstalls).toBe(1)
  }
  finally {
    evil.close()
    custom.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)

it('isolates npm_config_cache inside the staging directory for unvalidated downloadRuntimePackages', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-npm-cache-isolation-'))
  const cacheDir = join(root, 'cache')
  const inheritedCache = join(root, 'inherited-npm-cache')
  const inheritedCacheUpper = join(root, 'inherited-npm-cache-upper')
  const name = '@fixture-unlighthouse/cache-isolated'
  const registry = await createTarballRegistry({
    root,
    name,
    version: '1.0.0',
    code: 'export const ok = true\n',
  })
  try {
    const resolve = await downloadRuntimePackages({ [name]: '1.0.0' }, {
      cacheDir,
      env: {
        npm_config_registry: registry.origin,
        npm_config_cache: inheritedCache,
        NPM_CONFIG_CACHE: inheritedCacheUpper,
        npm_config_fetch_retries: '0',
      },
    })
    expect((await import(resolve(name))).ok).toBe(true)
    await expect(stat(inheritedCache)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(stat(inheritedCacheUpper)).rejects.toMatchObject({ code: 'ENOENT' })
    const installedDir = dirname(dirname(dirname(dirname(fileURLToPath(resolve(name))))))
    await expect(stat(join(installedDir, '.npm-cache'))).rejects.toMatchObject({ code: 'ENOENT' })
  }
  finally {
    registry.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)
