<script setup lang="ts">
import type { Finding } from '../../src/shared/protocol'
import { computed, ref } from 'vue'
import { savingsLabel } from '../format'
import CategorySpark from './CategorySpark.vue'
import CodeText from './CodeText.vue'

const { finding, showCategory = false } = defineProps<{ finding: Finding, showCategory?: boolean }>()

const savings = computed(() => Object.entries(finding.savings).map(([metric, value]) => savingsLabel(metric, value)))
const hiddenItems = computed(() => finding.itemCount - finding.items.length)
const copied = ref<string | null>(null)

async function copy(selector: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(selector)
    copied.value = selector
    setTimeout(() => {
      if (copied.value === selector)
        copied.value = null
    }, 1500)
  }
  catch {
    // A dock iframe can block the clipboard. The selector stays selectable.
  }
}
</script>

<template>
  <details class="finding" :class="finding.score === 0 ? 'finding--fail' : 'finding--warn'">
    <summary>
      <span class="dot" :aria-label="finding.score === 0 ? 'Failed' : 'Needs work'" role="img" />
      <span class="title"><CodeText :text="finding.title" /></span>
      <span class="meta">
        <CategorySpark v-if="showCategory" :category="finding.category" :size="9" />
        <span v-if="finding.displayValue" class="value" :title="finding.displayValue">{{ finding.displayValue }}</span>
        <span v-else-if="finding.itemCount" class="value numerals">{{ finding.itemCount }} {{ finding.itemCount === 1 ? 'element' : 'elements' }}</span>
      </span>
      <svg class="chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </summary>
    <div class="body">
      <p v-if="finding.description" class="description">
        <CodeText :text="finding.description" />
        <a v-if="finding.docsUrl" :href="finding.docsUrl" target="_blank" rel="noopener" class="docs">Read the docs</a>
      </p>
      <ul v-if="savings.length" class="savings" aria-label="Estimated savings">
        <li v-for="label in savings" :key="label" class="mono">
          {{ label }}
        </li>
      </ul>
      <ul v-if="finding.items.length" class="items">
        <li v-for="(item, index) in finding.items" :key="index" class="item">
          <template v-if="item.selector">
            <div class="item-head">
              <code class="selector" :title="item.selector">{{ item.selector }}</code>
              <button type="button" class="copy" :aria-label="`Copy selector ${item.selector}`" @click="copy(item.selector)">
                {{ copied === item.selector ? 'Copied' : 'Copy selector' }}
              </button>
            </div>
            <code v-if="item.snippet" class="snippet">{{ item.snippet }}</code>
          </template>
          <code v-else-if="item.url" class="selector" :title="item.url">{{ item.url }}</code>
          <code v-else-if="item.snippet" class="snippet">{{ item.snippet }}</code>
        </li>
        <li v-if="hiddenItems > 0" class="more numerals">
          {{ hiddenItems }} more
        </li>
      </ul>
    </div>
  </details>
</template>

<style scoped>
.finding {
  border-top: 1px solid var(--border);
}

summary {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 8px 12px;
  list-style: none;
  cursor: pointer;
  transition: background-color 150ms var(--ease-standard);
}

summary::-webkit-details-marker {
  display: none;
}

summary:hover {
  background: var(--hover);
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
}

.finding--fail .dot {
  background: var(--error-fill);
}

.finding--warn .dot {
  background: var(--warning-fill);
}

.title {
  min-width: 0;
  color: var(--text-highlighted);
  overflow-wrap: break-word;
}

.meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.value {
  max-width: 26ch;
  overflow: hidden;
  font-size: 12px;
  color: var(--text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chevron {
  grid-column: -2;
  grid-row: 1;
  width: 14px;
  height: 14px;
  color: var(--text-dimmed);
  transition: transform 150ms var(--ease-standard);
}

.finding[open] .chevron {
  transform: rotate(90deg);
}

@container (max-width: 520px) {
  summary {
    grid-template-columns: auto minmax(0, 1fr) auto;
    row-gap: 2px;
  }

  .meta {
    grid-column: 2;
    grid-row: 2;
  }

  .value {
    max-width: 100%;
  }
}

.body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0 12px 14px 29px;
}

.description {
  max-width: 72ch;
  margin: 0;
  color: var(--text-muted);
}

.docs {
  margin-left: 4px;
  white-space: nowrap;
}

.savings {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.savings li {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--bg-muted);
  box-shadow: var(--elevation-flat);
  font-size: 11px;
  color: var(--text);
}

.items {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  border-radius: var(--radius-control);
  background: var(--bg-sunken);
  list-style: none;
}

.item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 8px 10px;
}

.item + .item,
.more {
  border-top: 1px solid var(--border);
}

.item-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}

.selector {
  min-width: 0;
  overflow: hidden;
  color: var(--text-highlighted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.snippet {
  display: -webkit-box;
  overflow: hidden;
  font-size: 11.5px;
  color: var(--text-dimmed);
  overflow-wrap: anywhere;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.copy {
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  font-size: 12px;
  color: var(--text-muted);
  cursor: pointer;
}

.copy:hover {
  color: var(--text-highlighted);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.more {
  padding: 6px 10px;
  font-size: 12px;
  color: var(--text-dimmed);
}
</style>
