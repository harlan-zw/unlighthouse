<script setup lang="ts">
import type { AgentSetup } from '~/features/agents/setup'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  agentShell,
  agentSkill,
  agentSkillSaveCommand,
  buildAgentPrompt,
  buildClaudeCommand,
  buildMcpConfig,
  isRemoteDashboardHost,
  parseAgentSetup,
  resolveDefaultAgentSite,
} from '~/features/agents/setup'
import { siteSlug } from '~/utils/site'

usePageTitle('Agents')

const route = useRoute()
const { healthy, root: healthRoot, site: healthSite } = useBackendHealth()

const root = useState('agents:project-root', () => '')
const rootEdited = ref(false)
const site = ref(typeof route.query.site === 'string'
  ? route.query.site
  : '')
const siteEdited = ref(false)

const { data: sitesData } = useApiQuery('sites.list', () => ({}))
const sites = computed(() => sitesData.value?.sites ?? [])

watch(healthRoot, (value) => {
  if (value && !rootEdited.value && !root.value.trim())
    root.value = value
}, { immediate: true })

watch([
  () => route.query.site,
  sites,
  healthSite,
], ([querySite, siteList, fallbackSite]) => {
  if (typeof querySite === 'string' && querySite.trim()) {
    site.value = querySite.trim()
    return
  }
  if (!siteEdited.value && !site.value.trim()) {
    const resolved = resolveDefaultAgentSite({
      querySite: typeof querySite === 'string'
        ? querySite
        : undefined,
      sites: siteList,
      healthSite: fallbackSite,
    })
    if (resolved)
      site.value = resolved
  }
}, { immediate: true })

const showRemoteRootNotice = computed(() => {
  if (useIsStatic() || import.meta.server)
    return false
  if (healthy.value !== true || healthRoot.value)
    return false
  return isRemoteDashboardHost(window.location.hostname, getRuntimeApiUrl())
})

const parsedSetup = computed(() => parseAgentSetup({ root: root.value, site: site.value }))
const rootError = computed(() => parsedSetup.value._tag === 'InvalidRoot'
  ? 'Enter an absolute project path.'
  : undefined)
const siteError = computed(() => parsedSetup.value._tag === 'InvalidSite'
  ? 'Enter a URL starting with http:// or https://.'
  : undefined)
const setup = computed(() => parsedSetup.value._tag === 'Ready'
  ? parsedSetup.value.setup
  : null)
const ready = computed(() => setup.value !== null)

const previewSetup = computed<AgentSetup>(() => {
  if (setup.value)
    return setup.value
  const trimmedSite = site.value.trim()
  const validSite = trimmedSite && !siteError.value
    ? trimmedSite
    : undefined
  return {
    root: '/absolute/path/to/project',
    ...(validSite
      ? { site: validSite }
      : {}),
  }
})

const shell = computed(() => agentShell(previewSetup.value))
const command = computed(() => buildClaudeCommand(previewSetup.value))
const config = computed(() => buildMcpConfig(previewSetup.value))
const prompt = computed(() => buildAgentPrompt(previewSetup.value))

const activeMcpTab = ref<'prompt' | 'claude' | 'json'>('prompt')
const mcpTabs = [
  { value: 'prompt', label: 'Setup prompt' },
  { value: 'claude', label: 'Claude Code' },
  { value: 'json', label: 'MCP JSON' },
]

const copyLabel = computed(() => {
  if (activeMcpTab.value === 'claude')
    return 'Copy command'
  if (activeMcpTab.value === 'json')
    return 'Copy JSON'
  return 'Copy setup prompt'
})

function onRootInput(value: string) {
  rootEdited.value = true
  root.value = value
}

function onSiteInput(value: string) {
  siteEdited.value = true
  site.value = value
}

function selectSitePill(url: string) {
  siteEdited.value = true
  site.value = site.value.trim() === url
    ? ''
    : url
}

function guardTerminalCopy(event: Event) {
  if (ready.value)
    return
  const target = event.target
  if (target instanceof HTMLElement && target.closest('.ui-static-terminal__copy, .ui-motion-button')) {
    event.preventDefault()
    event.stopPropagation()
  }
}

function copyActiveMcp() {
  if (!setup.value)
    return
  const text = activeMcpTab.value === 'claude'
    ? command.value
    : activeMcpTab.value === 'json'
      ? config.value
      : prompt.value
  return copyText(text)
}

async function copyText(text: string) {
  if (!navigator.clipboard) {
    toast.error('Could not copy. Select the text and copy it manually.')
    return
  }
  await navigator.clipboard.writeText(text)
    .then(() => toast.success('Copied to clipboard'))
    .catch(() => toast.error('Could not copy. Select the text and copy it manually.'))
}
</script>

<template>
  <div class="mx-auto max-w-4xl space-y-4">
    <UiPageHeader title="Agents" flush>
      <template #actions>
        <UiButton to="https://unlighthouse.dev/integrations/mcp" target="_blank" purpose="quiet" icon="external">
          Read MCP docs
        </UiButton>
      </template>
    </UiPageHeader>

    <UiAlert
      v-if="useIsStatic()"
      status="info"
      title="MCP needs the original scan output"
      description="This exported report cannot host MCP. Use the project that contains the scans."
    />

    <UiAlert
      v-else-if="showRemoteRootNotice"
      status="info"
      title="Local project root required"
      description="This dashboard connects to a remote host. Enter the local project root that holds your Unlighthouse scans."
    />

    <UiCard id="mcp" size="sm">
      <template #header>
        <div class="flex items-center justify-between gap-3">
          <h2 class="break-words font-strong text-default">
            MCP
          </h2>
          <UiHelpLabel
            text="Local stdio"
            tooltip="Requires local unlighthouse-mcp. When Site URL is omitted, Unlighthouse selects the site with the most stored scans."
          />
        </div>
      </template>
      <div class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Project root" required :error="rootError" hint="Absolute path">
            <UInput
              :model-value="root"
              placeholder="/absolute/path/to/project"
              class="w-full font-mono"
              :ui="{ base: 'min-h-11 lg:min-h-8' }"
              :spellcheck="false"
              autocomplete="off"
              @update:model-value="onRootInput"
            />
          </UFormField>
          <UFormField label="Site URL" :error="siteError" hint="Optional">
            <UInput
              :model-value="site"
              placeholder="https://example.com"
              class="w-full font-mono"
              :ui="{ base: 'min-h-11 lg:min-h-8' }"
              :spellcheck="false"
              autocomplete="url"
              @update:model-value="onSiteInput"
            />
            <div v-if="sites.length" class="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Registered sites">
              <button
                v-for="entry in sites"
                :key="entry.id"
                type="button"
                class="inline-flex min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs transition-colors"
                :class="site.trim() === entry.url
                  ? 'border-accented bg-elevated text-highlighted font-medium'
                  : 'border-default text-muted hover:bg-elevated/50 hover:text-default'"
                @click="selectSitePill(entry.url)"
              >
                <UiFavicon :domain="siteSlug(entry.url)" :size="12" alt="" />
                <span>{{ entry.name || siteSlug(entry.url) }}</span>
              </button>
            </div>
          </UFormField>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-default pt-4">
          <UTabs
            v-model="activeMcpTab"
            :content="false"
            size="sm"
            :items="mcpTabs"
          />
          <div class="flex items-center gap-2">
            <span v-if="!ready" class="text-xs text-dimmed">Template preview</span>
            <UiButton purpose="cta" size="sm" icon="copy" :disabled="!ready" @click="copyActiveMcp">
              {{ copyLabel }}
            </UiButton>
          </div>
        </div>

        <div
          :class="[!ready && 'opacity-75 agent-setup-terminal--disabled']"
          @click.capture="guardTerminalCopy"
          @keydown.enter.capture="guardTerminalCopy"
          @keydown.space.capture="guardTerminalCopy"
        >
          <CodeBlock
            v-if="activeMcpTab === 'prompt'"
            :code="prompt"
            :copyable="ready"
            tabindex="0"
            role="region"
            aria-label="Setup prompt"
            class="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <UiStaticTerminal
            v-else-if="activeMcpTab === 'claude'"
            class="agent-setup-terminal"
            :lines="[{ command }]"
            :cwd="previewSetup.root"
            :title="shell"
          />
          <UiStaticTerminal
            v-else
            class="agent-setup-terminal"
            :lines="[{ command: config, prompt: false, language: 'json' }]"
            title="MCP config"
            language="json"
            :cwd="previewSetup.root"
          />
        </div>
      </div>
    </UiCard>

    <section id="skill" aria-label="Skill" class="rounded-lg border border-default bg-default px-3 py-2 sm:px-4 space-y-2">
      <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <UiDisclosure label="Skill: View SKILL.md" class="min-w-0 flex-1">
          <CodeBlock :code="agentSkill" tabindex="0" role="region" aria-label="Skill" class="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" />
        </UiDisclosure>
        <div class="flex flex-wrap shrink-0 items-center gap-2 sm:pt-0.5">
          <UiHelpLabel
            text="SKILL.md"
            tooltip="Save as SKILL.md in your agent's skill directory after connecting MCP."
          />
          <UiButton purpose="secondary" size="xs" icon="copy" @click="copyText(agentSkill)">
            Copy instructions
          </UiButton>
          <UiButton purpose="quiet" size="xs" icon="terminal" @click="copyText(agentSkillSaveCommand)">
            Copy save command
          </UiButton>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2 border-t border-default pt-2 text-xs text-muted">
        <span>Save SKILL.md:</span>
        <CodeBlock inline :code="agentSkillSaveCommand" class="text-xs" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.agent-setup-terminal :deep(pre),
.agent-setup-terminal :deep(pre code) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.agent-setup-terminal--disabled :deep(.ui-motion-button:has(.ui-static-terminal__copy)) {
  pointer-events: none;
  opacity: 0.35;
}
</style>
