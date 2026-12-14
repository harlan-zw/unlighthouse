<script setup lang="ts">
import type { UiTabItem } from '#layers/design-system/app/components/element/UiTabs.vue'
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
const mcpTabs: UiTabItem<'prompt' | 'claude' | 'json'>[] = [
  { value: 'prompt', label: 'Setup prompt' },
  { value: 'claude', label: 'Claude Code' },
  { value: 'json', label: 'MCP JSON' },
]

const activeMcpText = computed(() => {
  if (activeMcpTab.value === 'claude')
    return command.value
  if (activeMcpTab.value === 'json')
    return config.value
  return prompt.value
})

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

function onCopied() {
  toast.success('Copied to clipboard')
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

    <UiCard id="mcp" size="sm" title="MCP" title-tag="h2">
      <div class="space-y-3">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Project root" required :error="rootError" hint="Absolute path">
            <UiInput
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
            <UiInput
              :model-value="site"
              placeholder="https://example.com"
              class="w-full font-mono"
              :ui="{ base: 'min-h-11 lg:min-h-8 ps-9', leading: 'ps-3 pointer-events-none' }"
              :spellcheck="false"
              autocomplete="url"
              @update:model-value="onSiteInput"
            >
              <template #leading>
                <UiFavicon
                  v-if="site.trim() && !siteError"
                  :domain="site.trim()"
                  :size="16"
                  decorative
                  class="shrink-0"
                />
                <UiIcon
                  v-else
                  name="globe"
                  class="size-4 shrink-0 text-dimmed"
                  aria-hidden="true"
                />
              </template>
            </UiInput>
            <div v-if="sites.length" class="mt-2 flex flex-wrap gap-2" role="group" aria-label="Registered sites">
              <UiButton
                v-for="entry in sites"
                :key="entry.id"
                :purpose="site.trim() === entry.url ? 'cta' : 'secondary'"
                size="xs"
                :aria-pressed="site.trim() === entry.url"
                class="min-h-11 sm:min-h-8"
                @click="selectSitePill(entry.url)"
              >
                <UiFavicon :domain="siteSlug(entry.url)" :size="12" alt="" />
                <span>{{ entry.name || siteSlug(entry.url) }}</span>
              </UiButton>
            </div>
          </UFormField>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-default pt-3">
          <UiTabs
            v-model="activeMcpTab"
            kind="subnav"
            :items="mcpTabs"
            aria-label="MCP setup method"
          />
          <div class="flex items-center gap-2">
            <span v-if="!ready" class="text-xs text-dimmed">Template preview</span>
            <UiCopyButton
              purpose="cta"
              size="sm"
              :text="activeMcpText"
              :label="copyLabel"
              :disabled="!ready"
              @copied="onCopied"
            />
          </div>
        </div>

        <div :class="!ready && 'opacity-75'">
          <CodeBlock
            v-if="activeMcpTab === 'prompt'"
            :code="prompt"
            :copyable="false"
            tabindex="0"
            role="region"
            aria-label="Setup prompt"
            class="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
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

    <UiCard id="skill" size="sm" role="region" aria-label="Skill">
      <div class="space-y-3">
        <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <UiDisclosure label="Skill: View SKILL.md" class="min-w-0 flex-1">
            <CodeBlock :code="agentSkill" tabindex="0" role="region" aria-label="Skill" class="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented" />
          </UiDisclosure>
          <div class="flex flex-wrap shrink-0 items-center gap-2">
            <UiCopyButton purpose="secondary" size="xs" :text="agentSkill" label="Copy instructions" @copied="onCopied" />
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 border-t border-default pt-3 text-xs text-muted">
          <span>Save SKILL.md:</span>
          <CodeBlock inline :code="agentSkillSaveCommand" class="text-xs" />
          <UiCopyButton purpose="quiet" size="xs" :text="agentSkillSaveCommand" label="Copy save command" @copied="onCopied" />
        </div>
      </div>
    </UiCard>
  </div>
</template>

<style scoped>
.agent-setup-terminal :deep(pre),
.agent-setup-terminal :deep(pre code) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.agent-setup-terminal :deep(.ui-motion-button:has(.ui-static-terminal__copy)),
.agent-setup-terminal :deep(.ui-static-terminal__copy) {
  display: none;
}
</style>
