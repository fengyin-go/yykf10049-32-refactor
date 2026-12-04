<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <section v-if="isGeoModuleView" class="geo-panel" data-testid="geo-contract-panel">
      <header class="geo-panel-head">
        <h3>地质办理契约</h3>
        <span class="geo-trial-state" data-testid="trial-state">
          试行状态：{{ trial ? (trial.status === 'active' ? '试行中' : '已撤回') : '未开启' }}
        </span>
      </header>

      <div v-if="isStratumView" class="geo-panel-actions">
        <button class="btn" data-testid="preview-trial" type="button" @click="openPreview">
          预览新版动作定义受理范围
        </button>
        <button
          class="btn primary"
          data-testid="start-trial"
          type="button"
          :disabled="trial?.status === 'active'"
          @click="activateTrial"
        >
          开启试行
        </button>
        <button
          class="btn"
          data-testid="revoke-trial"
          type="button"
          :disabled="trial?.status !== 'active'"
          @click="withdrawTrial"
        >
          撤回试行
        </button>
      </div>

      <div v-if="preview" class="trial-preview" data-testid="trial-preview">
        <h4>受理范围预览（只读，未改动任何记录）</h4>
        <p class="preview-line">纳入试行的后续地层操作：</p>
        <ul>
          <li v-for="row in preview.included" :key="`in-${row.module}-${row.rowId}`" data-testid="preview-included">
            {{ row.module }} 行号 {{ row.rowId }}（{{ row.bizNo }}，当前「{{ row.currentStatus }}」）：
            地层确认 {{ row.v1Target }} → {{ row.v2Target }}
          </li>
        </ul>
        <p class="preview-line">不纳入（同号 G5 也在此明确排除）：</p>
        <ul>
          <li v-for="row in preview.excluded" :key="`out-${row.module}-${row.rowId}`" data-testid="preview-excluded">
            {{ row.module }} 行号 {{ row.rowId }}（{{ row.bizNo }}）：{{ row.reason }}
          </li>
        </ul>
        <button class="btn ghost" data-testid="cancel-preview" type="button" @click="preview = null">
          取消预览
        </button>
      </div>

      <div class="receipt-list" data-testid="receipt-list">
        <h4>办理回执（撤回试行后仍可追溯）</h4>
        <p v-if="!receipts.length" class="preview-line">暂无回执，执行动作后在此留痕。</p>
        <table v-else class="data-table">
          <thead>
            <tr>
              <th>回执号</th><th>作用模块</th><th>行号</th><th>原编号</th><th>动作</th>
              <th>版本</th><th>结果</th><th>状态变化</th><th>规则依据</th><th>时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="receipt in receipts" :key="receipt.receiptId" :data-testid="`receipt-${receipt.receiptId}`">
              <td>{{ receipt.receiptId }}</td>
              <td>{{ receipt.module }}</td>
              <td>{{ receipt.rowId }}</td>
              <td>{{ receipt.bizNo }}</td>
              <td>{{ receipt.action }}</td>
              <td>{{ receipt.version }}</td>
              <td>{{ receipt.held ? '待补证' : receipt.ok ? '已办成' : '未生效' }}</td>
              <td>{{ receipt.fromStatus }} → {{ receipt.targetStatus ?? '（未变化）' }}</td>
              <td>{{ receipt.ruleBasis }}</td>
              <td>{{ formatTime(receipt.timestamp) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="lastResult?.receiptId" class="receipt-trace" data-testid="last-receipt">
        最近回执 {{ lastResult.receiptId }}：模块 {{ lastResult.module }} / 行号 {{ lastResult.rowId }} /
        动作 {{ lastResult.action }} / 版本 {{ lastResult.version }}
        <template v-if="lastResult.held">（待补证，状态未变化）</template>
      </span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  currentGeoTrial,
  downloadEntries,
  geoReceipts,
  listEntries,
  moduleMeta,
  previewGeoTrial,
  revokeGeoTrial,
  runAction as applyAction,
  startGeoTrial,
} from '@/api/local-service'
import { GEO_DESC_MODULE, STRATUM_MODULE } from '@/domain/geo-contract'
import type { ActionReceipt, ActionResult, EntryRow, TrialPreview, TrialState } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})

// 地质办理契约：仅地层描述、地质素描两个模块页面启用。
const isGeoModuleView = computed(() => props.moduleKey === STRATUM_MODULE || props.moduleKey === GEO_DESC_MODULE)
const isStratumView = computed(() => props.moduleKey === STRATUM_MODULE)
const trial = ref<TrialState | null>(null)
const preview = ref<TrialPreview | null>(null)
const receipts = ref<ActionReceipt[]>([])
const lastResult = ref<ActionResult | null>(null)
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function formatTime(value: number): string {
  return new Date(value).toLocaleString()
}

function refreshGeoState() {
  if (!isGeoModuleView.value) return
  trial.value = currentGeoTrial()
  receipts.value = geoReceipts()
}

function openPreview() {
  errorMessage.value = ''
  preview.value = previewGeoTrial()
}

async function activateTrial() {
  errorMessage.value = ''
  const result = startGeoTrial()
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  refreshGeoState()
  await reload()
}

async function withdrawTrial() {
  errorMessage.value = ''
  const result = revokeGeoTrial()
  if (!result.ok) {
    errorMessage.value = result.message
    return
  }
  refreshGeoState()
  await reload()
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    lastResult.value = result
    if (!result.ok) throw new Error(result.message)
    await reload()
    refreshGeoState()
  } catch (error) {
    // 待补证等被挡动作同样有回执，刷新后仍可在回执区追溯。
    refreshGeoState()
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    refreshGeoState()
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>
