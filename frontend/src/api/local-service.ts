import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type {
  ActionReceipt,
  ActionResult,
  EntryRow,
  ModuleMeta,
  OverviewResult,
  PageResult,
  TrialPreview,
} from '@/data/types'
import { domainFor } from '@/domain'
import {
  CHECKLIST_MODULE,
  GEO_DESC_MODULE,
  REVIEW_STATUS,
  STRATUM_CONFIRM,
  STRATUM_MODULE,
  evaluateSketchHold,
  isGeoModule,
  isNegativeAction,
  previewTrial,
  resolveGeoAction,
} from '@/domain/geo-contract'
import { appendReceipt, getReceipt, listReceipts, listReceiptsOf, nextReceiptId } from '@/domain/receipt-store'
import { getTrial, revokeTrial, startTrial } from '@/domain/trial-store'

// 非地质模块会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

/** 前置约束：地质模块由契约统一解释；其余模块沿用旧的同字段、单状态判断。 */
function holdBlocked(
  meta: ModuleMeta,
  rows: EntryRow[],
  index: number,
  action: string,
): { held: boolean; message: string | null } {
  const hold = meta.hold
  if (!hold || hold.action !== action) {
    return { held: false, message: null }
  }
  if (isGeoModule(meta.key)) {
    const result = evaluateSketchHold(rows[index], listRows(hold.source))
    return { held: result.held, message: hold.message }
  }
  const link = rows[index][hold.match_field]
  const blocked =
    !link ||
    listRows(hold.source).some(
      (row) => row[hold.match_field] === link && row.status === hold.source_status,
    )
  return { held: blocked, message: hold.message }
}

function bizNoOf(meta: ModuleMeta, row: EntryRow): string {
  return String(row[meta.fields[0]] ?? '')
}

/**
 * 地层确认结果回写复查清单（checklist）。
 * 同一地层编号只保留一条复查记录，重复确认按最新结果更新；
 * 已确认 → 已确认，待复查（v2 试行）→ 待复查并标异常，便于在复查清单里盯办。
 */
function writeBackChecklist(stratum: EntryRow, target: string): void {
  const rows = listRows(CHECKLIST_MODULE)
  const link = String(stratum['描述编号'] ?? '')
  const existingIndex = rows.findIndex((row) => String(row['清单编号'] ?? '') === link)
  const abnormal = target === REVIEW_STATUS
  const entry: EntryRow = {
    id: existingIndex >= 0 ? rows[existingIndex].id : Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1,
    清单编号: link,
    任务区域: '地层复查',
    装备项目: `地层确认结果回写（行号 ${stratum.id}）`,
    核对状态: target,
    负责人: String(stratum['负责人'] ?? ''),
    附注: `地层描述行 ${stratum.id} 经「${STRATUM_CONFIRM}」办理为「${target}」`,
    status: target,
    pending: target !== '已确认',
    abnormal,
  }
  const next = existingIndex >= 0 ? [...rows] : [...rows, entry]
  if (existingIndex >= 0) next[existingIndex] = entry
  saveRows(CHECKLIST_MODULE, next)
}

/** 地质模块动作：经契约解析版本、落办理回执，并在受挡时停在待补证。 */
function runGeoAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const current = rows[index]
  const bizNo = bizNoOf(meta, current)
  const trial = getTrial()
  const resolved = resolveGeoAction(key, id, action, trial)

  // 动作名未登记：保持与旧工作台一致的报错，不产生状态变化。
  if (resolved.target === undefined) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }

  // 前置约束（素描确认待补证）：动作不生效，记录留在原状态，也要留在途回执。
  const hold = holdBlocked(meta, rows, index, action)
  const receiptId = nextReceiptId()
  if (hold.held) {
    const heldReceipt: ActionReceipt = {
      receiptId,
      module: key,
      rowId: id,
      bizNo,
      action,
      version: resolved.version,
      ok: false,
      held: true,
      ruleBasis: `前置约束待补证（${resolved.ruleBasis}）`,
      fromStatus: String(current.status),
      targetStatus: null,
      abnormal: false,
      trialId: trial?.status === 'active' ? trial.trialId : null,
      message: hold.message ?? '动作被前置约束挡住',
      timestamp: Date.now(),
    }
    appendReceipt(heldReceipt)
    return {
      ok: false,
      message: hold.message ?? '动作被前置约束挡住',
      receiptId,
      module: key,
      rowId: id,
      bizNo,
      action,
      version: resolved.version,
      ruleBasis: heldReceipt.ruleBasis,
      targetStatus: null,
      held: true,
    }
  }

  const target = resolved.target
  // 「往回走」动作沿用旧异常规则；v2 试行产出的待复查同样标异常，便于复查清单与看板盯办。
  const abnormal = isNegativeAction(action) || target === REVIEW_STATUS
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...current,
    status: target,
    // 待复查仍属于待处理；已确认/末状态不再待处理。
    pending: target !== lastStatus && target !== '已确认',
    abnormal,
  }
  const nextRows = [...rows]
  nextRows[index] = updated
  saveRows(key, nextRows)

  // 地层确认结果回写复查清单（v1 已确认 / v2 待复查都回写）。
  if (key === STRATUM_MODULE && action === STRATUM_CONFIRM) {
    writeBackChecklist(current, target)
  }

  const receipt: ActionReceipt = {
    receiptId,
    module: key,
    rowId: id,
    bizNo,
    action,
    version: resolved.version,
    ok: true,
    held: false,
    ruleBasis: resolved.ruleBasis,
    fromStatus: String(current.status),
    targetStatus: target,
    abnormal,
    trialId: resolved.version === 'v2' && trial?.status === 'active' ? trial.trialId : null,
    message: `${meta.entity}已${action}，当前状态「${target}」`,
    timestamp: Date.now(),
  }
  appendReceipt(receipt)

  return {
    ok: true,
    message: receipt.message,
    receiptId,
    module: key,
    rowId: id,
    bizNo,
    action,
    version: resolved.version,
    ruleBasis: resolved.ruleBasis,
    targetStatus: target,
    held: false,
  }
}

export function runAction(key: string, id: number, action: string): ActionResult {
  // 地质两个模块走地质办理契约；其余 18 个模块保持原有工作台逻辑一字不动。
  if (isGeoModule(key)) {
    return runGeoAction(key, id, action)
  }

  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

// ---- 地质办理契约：试行预览 / 试行 / 撤回 / 回执查询 ----

export function previewGeoTrial(): TrialPreview {
  return previewTrial(listRows(STRATUM_MODULE), listRows(GEO_DESC_MODULE))
}

export function startGeoTrial(): ActionResult {
  try {
    const state = startTrial()
    return {
      ok: true,
      message: `地质办理契约试行 ${state.trialId} 已开启，受理范围：地层行号 ${state.scope
        .map((item) => item.rowId)
        .join('、')}`,
      receiptId: state.trialId,
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '试行开启失败' }
  }
}

export function revokeGeoTrial(): ActionResult {
  try {
    const state = revokeTrial()
    return {
      ok: true,
      message: `地质办理契约试行 ${state.trialId} 已撤回，撤回仅影响之后受理的动作，已办结结果不回退`,
      receiptId: state.trialId,
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '试行撤回失败' }
  }
}

export function currentGeoTrial() {
  return getTrial()
}

export function geoReceipts(): ActionReceipt[] {
  return listReceipts()
}

export function geoReceiptsOf(module: string, rowId: number): ActionReceipt[] {
  return listReceiptsOf(module, rowId)
}

export function geoReceipt(receiptId: string): ActionReceipt | undefined {
  return getReceipt(receiptId)
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `﻿${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
