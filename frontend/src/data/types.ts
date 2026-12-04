/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

/** 动作定义版本：v1 为重构前的旧版定义，v2 为地质办理契约试行版定义。 */
export type ActionVersion = 'v1' | 'v2'

/** 跨模块前置约束（hold）。旧 shape 仅支持单一 source_status，新 shape 支持多状态与异字段匹配。 */
export type HoldRule = {
  action: string
  source: string
  match_field: string
  source_match_field?: string
  source_status?: string
  source_statuses?: string[]
  message: string
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: HoldRule | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
  // 地质办理契约回执线索：非地质模块不返回这些字段，旧调用方只认 ok/message，行为不变。
  receiptId?: string
  module?: string
  rowId?: number
  bizNo?: string
  action?: string
  version?: ActionVersion
  ruleBasis?: string
  targetStatus?: string | null
  held?: boolean
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}

/** 试行受理范围中的一个定位：模块 + 行号。 */
export type TrialScopeItem = {
  module: string
  rowId: number
}

export type TrialStatus = 'active' | 'revoked'

/** 一次地质办理契约试行的生命周期状态，落盘持久化。 */
export type TrialState = {
  trialId: string
  status: TrialStatus
  scope: TrialScopeItem[]
  activatedAt: number
  revokedAt: number | null
}

/** 预览中的单行受理结论。 */
export type TrialPreviewRow = {
  module: string
  rowId: number
  bizNo: string
  currentStatus: string
  included: boolean
  reason: string
  v1Target: string | undefined
  v2Target: string | undefined
}

/** 新版动作定义受理范围预览：纳入行与同号被排除行分开列。 */
export type TrialPreview = {
  scope: TrialScopeItem[]
  included: TrialPreviewRow[]
  excluded: TrialPreviewRow[]
}

/**
 * 办理回执：每次地质模块动作（含被挡在待补证的在途操作）都落一条，
 * 试行撤回后历史回执仍然保留，可按模块/行号/回执号追溯。
 */
export type ActionReceipt = {
  receiptId: string
  module: string
  rowId: number
  bizNo: string
  action: string
  version: ActionVersion
  ok: boolean
  held: boolean
  ruleBasis: string
  fromStatus: string
  targetStatus: string | null
  abnormal: boolean
  trialId: string | null
  message: string
  timestamp: number
}
