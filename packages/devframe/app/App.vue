<script setup lang="ts">
import type { AuditorContext, CategoryId, Device, PageAudit, PageLocation } from '../src/shared/protocol'
import type { PanelHost } from './host'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DEVICES } from '../src/shared/protocol'
import FindingRow from './components/FindingRow.vue'
import ScoreDial from './components/ScoreDial.vue'
import UnlighthouseMark from './components/UnlighthouseMark.vue'
import { band, clockTime, durationLabel, METRIC_NAMES, metricParts } from './format'

const { host } = defineProps<{ host: PanelHost }>()

const DEVICE_KEY = 'unlighthouse-devframe:device'

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  }
  catch {
    return null
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  }
  catch {
    // Blocked storage only loses the preference for the next visit.
  }
}

const context = ref<AuditorContext | null>(null)
const contextError = ref<string | null>(null)
const storedDevice = stored(DEVICE_KEY)
const device = ref<Device>(DEVICES.includes(storedDevice as Device)
  ? storedDevice as Device
  : 'mobile')

/** The page in view, from the host. `null` when the host cannot see one. */
const hostLocation = ref<PageLocation | null>(null)
const follow = ref(!!host.followPage)
const pageInput = ref('')
/** What the next audit reads: the page in view's full URL, or what was typed. */
const target = ref<string | null>(null)

const audit = ref<PageAudit | null>(null)
const auditing = ref(false)
const category = ref<CategoryId | null>(null)
let request = 0

const report = computed(() => audit.value?._tag === 'Ok'
  ? audit.value
  : null)
const inCategory = computed(() => {
  const all = report.value?.findings ?? []
  return category.value
    ? all.filter(finding => finding.category === category.value)
    : all
})
const findings = computed(() => inCategory.value.filter(finding => !finding.devServerOnly))
const devServerFindings = computed(() => inCategory.value.filter(finding => finding.devServerOnly))
const selectedTitle = computed(() => report.value?.categories.find(c => c.id === category.value)?.title ?? null)
const metrics = computed(() => (report.value?.metrics ?? []).filter(metric => metric.value != null))

async function loadContext(): Promise<void> {
  contextError.value = null
  const result = await host.context()
  if (result._tag === 'Ok') {
    context.value = result.context
    if (!follow.value && !target.value && result.context.origin)
      setTarget('/')
  }
  else {
    contextError.value = result.message
  }
}

/** `reuse` shows the last audit of the page when no source file changed since. */
async function runAudit(reuse = false): Promise<void> {
  if (!target.value || !context.value)
    return
  const id = ++request
  auditing.value = true
  const result = await host.audit({ page: target.value, device: device.value, reuse })
  if (id !== request)
    return
  audit.value = result
  auditing.value = false
}

function setTarget(value: string): void {
  const url = value.startsWith('http')
    ? URL.parse(value)
    : null
  // A bare path resolves against the dev server, so a URL on any other origin stays whole.
  const isLocal = value === hostLocation.value?.href || url?.origin === context.value?.origin
  // `tab:<id>` names a tab whose URL the host cannot read yet.
  pageInput.value = value.startsWith('tab:')
    ? ''
    : url && isLocal
      ? url.pathname + url.search
      : value
  target.value = value
}

function submitPage(): void {
  const value = pageInput.value.trim() || '/'
  follow.value = hostLocation.value?.path === value
  if (target.value === value || (follow.value && target.value === hostLocation.value?.href)) {
    void runAudit()
  }
  else {
    setTarget(follow.value && hostLocation.value
      ? hostLocation.value.href
      : value)
  }
}

function followPage(): void {
  follow.value = true
  if (hostLocation.value)
    setTarget(hostLocation.value.href)
}

function selectCategory(id: CategoryId): void {
  category.value = category.value === id
    ? null
    : id
}

watch(device, value => store(DEVICE_KEY, value))
watch([target, device, context], () => void runAudit(true))
let lastVisit: number | undefined
watch(hostLocation, (location) => {
  if (!location || !follow.value)
    return
  // A reload or a return to the same URL is a new page to audit, when the host counts visits.
  const revisit = location.visit !== undefined && location.visit !== lastVisit && target.value === location.href
  lastVisit = location.visit
  if (revisit)
    void runAudit(true)
  else
    setTarget(location.href)
})

let stopFollowing: (() => void) | null = null
let stopChanges: (() => void) | null = null
let changeTimer: ReturnType<typeof setTimeout> | undefined

onMounted(() => {
  void loadContext()
  stopFollowing = host.followPage?.((location) => {
    hostLocation.value = location
  }) ?? null
  // Audit again after a hot update, once the burst of saves settles.
  stopChanges = host.onSourceChange?.(() => {
    clearTimeout(changeTimer)
    changeTimer = setTimeout(() => {
      if (target.value)
        void runAudit()
    }, 400)
  }) ?? null
})

onBeforeUnmount(() => {
  stopFollowing?.()
  stopChanges?.()
  clearTimeout(changeTimer)
})

const layerLabel = computed(() => {
  if (report.value?.capture) {
    return report.value.capture === 'client-route'
      ? 'Rendered DOM, client-side route'
      : 'Rendered DOM'
  }
  return report.value?.layer === 'static'
    ? 'Static HTML'
    : 'Chrome'
})
/** Lighthouse leaves a category unscored when nothing in it applies, such as performance for a page already open. */
const scoredCategories = computed(() => (report.value?.categories ?? []).filter(category => category.score !== null))
/** Performance needs a caveat on a dev server, and when no browser measured it. */
const performanceTag = computed(() => {
  if (report.value?.devServer)
    return { label: 'dev', title: 'The dev server serves unbundled modules. Compare changes between audits, not the absolute score.' }
  if (report.value?.layer === 'static')
    return { label: 'est', title: 'Estimated from the page HTML. Measure performance with Lighthouse in Chrome DevTools.' }
  return null
})

async function allowAllSites(): Promise<void> {
  if (await host.requestAccess?.())
    void runAudit()
}
</script>

<template>
  <div class="panel">
    <header class="bar">
      <UnlighthouseMark :size="20" />
      <form class="page" @submit.prevent="submitPage">
        <label class="sr-only" for="page">Page path or URL</label>
        <input
          id="page"
          v-model="pageInput"
          class="page-input mono"
          type="text"
          :placeholder="host.typedPages ? '/about' : 'This tab'"
          :readonly="!host.typedPages"
          spellcheck="false"
          autocomplete="off"
        >
        <button
          v-if="host.followPage && host.typedPages"
          type="button"
          class="follow"
          :aria-pressed="follow"
          :disabled="!hostLocation"
          :title="follow ? 'Following the page in view' : 'Follow the page in view'"
          @click="followPage"
        >
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.25" fill="currentColor" /><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.4" /><path d="M8 1v1.75M8 13.25V15M1 8h1.75M13.25 8H15" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
          <span class="sr-only">Follow the page in view</span>
        </button>
      </form>
      <div v-if="host.devices" class="devices" role="radiogroup" aria-label="Device">
        <button
          v-for="option in DEVICES"
          :key="option"
          type="button"
          role="radio"
          class="device"
          :aria-checked="device === option"
          :title="option === 'mobile' ? 'Mobile: Moto G Power, slow 4G' : 'Desktop: 1350×940, wired'"
          @click="device = option"
        >
          <svg v-if="option === 'mobile'" class="icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="4.25" y="1.75" width="7.5" height="12.5" rx="1.75" fill="none" stroke="currentColor" stroke-width="1.4" /><path d="M7 11.75h2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
          <svg v-else class="icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="8.5" rx="1.25" fill="none" stroke="currentColor" stroke-width="1.4" /><path d="M5.5 14h5M8 11.25V14" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
          <span class="device-label">{{ option === 'mobile' ? 'Mobile' : 'Desktop' }}</span>
        </button>
      </div>
      <button type="button" class="button cta run" :disabled="auditing || !target" @click="runAudit()">
        <svg class="icon" :class="{ spinning: auditing }" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.61-3.89M13.5 2.5v3h-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
        {{ auditing ? 'Auditing' : 'Audit page' }}
      </button>
      <div class="progress" :class="{ active: auditing }" aria-hidden="true" />
    </header>

    <main class="main" :aria-busy="auditing">
      <section v-if="contextError" class="notice notice--error" role="alert">
        <p><strong>Can't reach the dev server:</strong> {{ contextError }}</p>
        <button type="button" class="button" @click="loadContext">
          Connect again
        </button>
      </section>

      <section v-else-if="!audit && !target && context" class="notice">
        <p>Open a page in your app, or type a path above, to audit it.</p>
      </section>

      <div v-else-if="!audit" class="skeleton" role="status" aria-label="Auditing">
        <div class="dials">
          <div v-for="n in 5" :key="n" class="dial-skeleton">
            <span class="ring-skeleton" />
            <span class="line-skeleton" />
          </div>
        </div>
        <div class="line-skeleton wide" />
        <div class="line-skeleton wide" />
      </div>

      <section v-else-if="audit._tag === 'Unreachable'" class="notice notice--error" role="alert">
        <p><strong>Can't reach <code>{{ audit.url }}</code>:</strong> {{ audit.message }}. Check the dev server is running, then audit again.</p>
        <button type="button" class="button" @click="runAudit()">
          Audit again
        </button>
      </section>

      <section v-else-if="audit._tag === 'RestrictedPage'" class="notice" role="status">
        <p>Chrome does not let extensions read this page. Open a website to audit it.</p>
      </section>

      <section v-else-if="audit._tag === 'PermissionRequired'" class="notice" role="status">
        <p><strong>Allow Unlighthouse to read this tab.</strong> Click the toolbar button to audit this tab once, or allow every site to audit each page you open.</p>
        <button v-if="host.requestAccess" type="button" class="button" @click="allowAllSites">
          Allow every site
        </button>
      </section>

      <section v-else-if="audit._tag === 'ChromeMissing'" class="notice notice--error" role="alert">
        <p v-if="audit.executablePath">
          <strong>Chrome not found at <code>{{ audit.executablePath }}</code>.</strong> Fix the <code>executablePath</code> option, then audit again.
        </p>
        <p v-else>
          <strong>Chrome not found.</strong> This page needs a browser. Install Chrome, or set <code>CHROME_PATH</code>, then audit again.
        </p>
        <button type="button" class="button" @click="runAudit()">
          Audit again
        </button>
      </section>

      <section v-else-if="audit._tag === 'OriginNotAllowed'" class="notice notice--error" role="alert">
        <p><code>{{ audit.origin }}</code> is not the dev server. Set it as the <code>site</code> option to audit it.</p>
      </section>

      <section v-else-if="audit._tag === 'OriginUnknown'" class="notice" role="status">
        <p>The dev server address is not known yet. Type a full URL, such as <code>http://localhost:5173/about</code>.</p>
      </section>

      <section v-else-if="audit._tag === 'InvalidPage'" class="notice notice--error" role="alert">
        <p>Type a path such as <code>/about</code>, or a full URL.</p>
      </section>

      <section v-else-if="audit._tag === 'Failed'" class="notice notice--error" role="alert">
        <p><strong>Audit failed:</strong> {{ audit.message }}</p>
        <button type="button" class="button" @click="runAudit()">
          Audit again
        </button>
      </section>

      <div v-else-if="report" class="report" :class="{ stale: auditing }">
        <div class="dials" :style="{ '--dials': scoredCategories.length }">
          <ScoreDial
            v-for="item in scoredCategories"
            :key="item.id"
            :category="item"
            :selected="category === item.id"
            :tag="item.id === 'performance' ? performanceTag : null"
            @select="selectCategory(item.id)"
          />
        </div>

        <dl v-if="metrics.length" class="metrics">
          <div v-for="metric in metrics" :key="metric.id" class="metric" :class="band(metric.score) && `metric--${band(metric.score)}`">
            <dt :title="report.capture === 'page-load' ? `${METRIC_NAMES[metric.id].name}, measured in this tab when the page loaded` : METRIC_NAMES[metric.id].name">
              {{ METRIC_NAMES[metric.id].short }}
            </dt>
            <dd class="numerals">
              {{ metricParts(metric.id, metric.value).value }}<span class="unit">{{ metricParts(metric.id, metric.value).unit }}</span>
            </dd>
          </div>
        </dl>

        <section class="findings" aria-labelledby="findings-title">
          <header class="findings-head">
            <h2 id="findings-title">
              <span class="numerals">{{ findings.length }}</span>
              {{ findings.length === 1 ? 'failing audit' : 'failing audits' }}
              <template v-if="selectedTitle">
                in {{ selectedTitle }}
              </template>
            </h2>
            <button v-if="category" type="button" class="button quiet clear" @click="category = null">
              Show all categories
            </button>
          </header>
          <div v-if="findings.length" class="finding-list">
            <FindingRow v-for="finding in findings" :key="finding.id" :finding="finding" :show-category="!category" />
          </div>
          <p v-else class="passing">
            All audits passing.
          </p>
          <details v-if="devServerFindings.length" class="dev-group">
            <summary title="Every dev server fails these: it serves unminified, uncached modules over HTTP/1.1. Audit a production build to check them.">
              <span class="numerals">{{ devServerFindings.length }}</span> dev server {{ devServerFindings.length === 1 ? 'audit' : 'audits' }}
              <svg class="chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </summary>
            <FindingRow v-for="finding in devServerFindings" :key="finding.id" :finding="finding" :show-category="!category" />
          </details>
        </section>

        <footer class="provenance">
          <span>{{ layerLabel }}, {{ durationLabel(report.durationMs) }}</span>
          <span>Lighthouse {{ report.lighthouseVersion }}</span>
          <time :datetime="report.capturedAt">{{ clockTime(report.capturedAt) }}</time>
          <span v-if="report.previousCapturedAt">Compared with {{ clockTime(report.previousCapturedAt) }}</span>
        </footer>
      </div>
    </main>
  </div>
</template>

<style scoped>
.panel {
  container-type: inline-size;
  min-height: 100vh;
}

.bar {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
}

.page {
  position: relative;
  flex: 1;
  min-width: 0;
}

.page-input {
  width: 100%;
  height: 32px;
  padding: 0 34px 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--control);
  color: var(--text-highlighted);
  font-size: 13px;
  transition: border-color 150ms var(--ease-standard);
}

.page-input:hover {
  border-color: var(--border-accented);
}

.page-input:focus-visible {
  outline: none;
  border-color: var(--text-muted);
}

.follow {
  position: absolute;
  top: 4px;
  right: 4px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-dimmed);
  cursor: pointer;
}

.follow:hover:not(:disabled) {
  background: var(--hover);
  color: var(--text-highlighted);
}

.follow[aria-pressed='true'] {
  color: var(--primary);
}

.follow:disabled {
  cursor: default;
  opacity: 0.4;
}

.devices {
  display: flex;
  padding: 2px;
  border-radius: var(--radius-control);
  background: var(--bg-sunken);
  box-shadow: inset 0 0 0 1px var(--border);
}

.device {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 9px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  font-size: 13px;
  cursor: pointer;
  transition: background-color 150ms var(--ease-standard), color 150ms var(--ease-standard);
}

.device:hover {
  color: var(--text-highlighted);
}

.device[aria-checked='true'] {
  background: var(--control);
  box-shadow: var(--elevation-flat);
  color: var(--text-highlighted);
}

.spinning {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.progress {
  position: absolute;
  right: 0;
  bottom: -1px;
  left: 0;
  height: 1px;
  overflow: hidden;
  opacity: 0;
  transition: opacity 150ms var(--ease-exit);
}

.progress.active {
  opacity: 1;
}

.progress::after {
  position: absolute;
  inset: 0;
  width: 30%;
  background: var(--text-highlighted);
  animation: sweep 1.1s var(--ease-standard) infinite;
  content: '';
}

@keyframes sweep {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(340%);
  }
}

.main {
  padding: 12px;
}

.notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  max-width: 920px;
  padding: 12px 14px;
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--elevation-flat);
}

.notice p {
  flex: 1 1 280px;
  margin: 0;
}

.notice--error {
  box-shadow: 0 0 0 1px color-mix(in oklab, var(--error) 35%, var(--border));
}

.notice strong {
  color: var(--text-highlighted);
  font-variation-settings: 'wght' var(--wght-emphasis);
}

.report {
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition: opacity 150ms var(--ease-standard);
}

.report.stale {
  opacity: 0.55;
}

.dials {
  display: grid;
  grid-template-columns: repeat(var(--dials, 5), minmax(0, 1fr));
  gap: 4px;
  max-width: 920px;
}

.metrics {
  display: flex;
  flex-wrap: wrap;
  overflow: hidden;
  margin: 0;
  max-width: 920px;
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--elevation-flat);
}

/* Each cell draws its left and top hairlines; the frame clips the outer ones,
   so a wrapped row needs no empty cells. */
.metric {
  display: flex;
  flex: 1 1 96px;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 12px;
  box-shadow: -1px -1px 0 var(--border);
}

.metric dt {
  width: fit-content;
  font-size: 11px;
  letter-spacing: var(--tracking-eyebrow);
  color: var(--text-dimmed);
  cursor: help;
}

.metric dd {
  margin: 0;
  font-size: 16px;
  color: var(--text-highlighted);
}

.metric--average dd {
  color: var(--warning);
}

.metric--poor dd {
  color: var(--error);
}

.unit {
  margin-left: 2px;
  font-size: 11px;
  color: var(--text-dimmed);
}

.findings {
  max-width: 920px;
  overflow: hidden;
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--elevation-flat);
}

.findings-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
  padding: 4px 4px 4px 12px;
}

.findings-head h2 {
  margin: 0;
  font-size: 13px;
  font-variation-settings: 'wght' var(--wght-heading), 'wdth' var(--wdth-heading);
  color: var(--text-highlighted);
}

.clear {
  height: 28px;
  font-size: 12px;
}

.dev-group > summary {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 12px;
  border-top: 1px solid var(--border);
  background: var(--bg-muted);
  color: var(--text-dimmed);
  font-size: 12px;
  list-style: none;
  cursor: pointer;
}

.dev-group > summary::-webkit-details-marker {
  display: none;
}

.dev-group > summary:hover {
  color: var(--text-highlighted);
}

.dev-group .chevron {
  width: 12px;
  height: 12px;
  transition: transform 150ms var(--ease-standard);
}

.dev-group[open] > summary .chevron {
  transform: rotate(90deg);
}

.passing {
  margin: 0;
  padding: 12px;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
}

.provenance {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-size: 12px;
  color: var(--text-dimmed);
}

.skeleton {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 920px;
}

.dial-skeleton {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 10px 6px;
}

.ring-skeleton {
  width: 52px;
  height: 52px;
  border: 4px solid var(--border);
  border-radius: 999px;
}

.line-skeleton {
  width: 64px;
  height: 10px;
  border-radius: 4px;
  background: var(--border);
  animation: pulse 1.4s var(--ease-standard) infinite;
}

.line-skeleton.wide {
  width: 100%;
  height: 40px;
  border-radius: var(--radius);
}

@keyframes pulse {
  50% {
    opacity: 0.5;
  }
}

@container (max-width: 520px) {
  .device-label {
    display: none;
  }

  .device {
    padding: 0 7px;
  }

}

@container (max-width: 400px) {
  .dials {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
  }

  .dials > * {
    flex: 0 0 calc((100% - 8px) / 3);
  }

  .run {
    padding: 0 9px;
  }
}
</style>
