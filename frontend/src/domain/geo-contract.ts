import type {
  ActionVersion,
  HoldRule,
  TrialPreview,
  TrialPreviewRow,
  TrialScopeItem,
  TrialState,
} from '@/data/types'
import type { EntryRow } from '@/data/types'

/**
 * 地质办理契约
 *
 * 重构前，地层描述（stratum）与地质素描（geo_desc）的动作定义在两处各写一遍：
 *   1. data/modules.ts 的 ModuleMeta.actionTargets（工作台侧）
 *   2. domain/<模块>.ts 的 ACTION_RULES（领域侧）
 * 本契约收拢为同一个动作的唯一定义：工作台元数据与领域文件都从这里取动作目标，
 * 动作名、返回状态、异常标记语义保持与旧版（v1）完全一致。
 *
 * v2 是契约试行版，仅在试行生效期间、且记录被明确纳入受理范围时才生效；
 * 试行撤回后未生效的定义自动作废，已经办结的记录不会被回退。
 */

export const STRATUM_MODULE = 'stratum'
export const GEO_DESC_MODULE = 'geo_desc'
export const CHECKLIST_MODULE = 'checklist'

export const GEO_MODULES = [STRATUM_MODULE, GEO_DESC_MODULE] as const
export type GeoModuleKey = (typeof GEO_MODULES)[number]

export const STRATUM_CONFIRM = '地层确认'
export const SKETCH_CONFIRM = '素描确认'
export const SUBMIT_CONFIRM = '提交确认'
export const WITHDRAW_RECORD = '撤回记录'

/** 新版试行定义产出的复查状态（不进入默认状态序列，不影响未试行页面）。 */
export const REVIEW_STATUS = '待复查'

/** 素描采用地层时，这些地层状态都不能作为已确认依据，素描只能停在待补证。 */
export const SKETCH_BLOCKING_SOURCE_STATUSES = ['待确认', REVIEW_STATUS]

/** 契约里出现的全部状态。 */
export const CONTRACT_STATUSES = ['草稿', '待确认', '已确认', REVIEW_STATUS, '已撤回']

/**
 * v1 动作定义（与重构前完全相同，动作名与返回状态一字不改）。
 * 这是 stratum 与 geo_desc 两个领域共享的同一份定义，不再各写一遍。
 */
export const GEO_ACTION_TARGETS_V1: Record<string, string> = {
  [STRATUM_CONFIRM]: '已确认',
  [SKETCH_CONFIRM]: '已确认',
  [SUBMIT_CONFIRM]: '待确认',
  [WITHDRAW_RECORD]: '已撤回',
}

/**
 * v2 试行版动作定义。
 * 只有「地层确认」改变：试行受理行不再直接确认，而是先挂为待复查，
 * 复查清单据此回写；其余动作与 v1 一致。
 */
export const GEO_ACTION_TARGETS_V2: Record<string, string> = {
  ...GEO_ACTION_TARGETS_V1,
  [STRATUM_CONFIRM]: REVIEW_STATUS,
}

/**
 * 地质素描的前置约束（元数据仍登记在模块 meta.hold 上，规则集中在契约里解释）：
 * 素描确认只能采用「已确认」的原地层；对应地层仍处于待确认或待复查时，
 * 动作不生效、记录留在原状态，回执标记为待补证。
 */
export const SKETCH_HOLD_RULE: HoldRule = {
  action: SKETCH_CONFIRM,
  source: STRATUM_MODULE,
  match_field: '素描编号',
  source_match_field: '描述编号',
  source_statuses: SKETCH_BLOCKING_SOURCE_STATUSES,
  message: '素描确认待补证：对应地层尚未确认，待地层补齐后再继续核对',
}

/** 动作名里出现这些词就属于「往回走」，沿用工作台旧规则标异常。 */
export const GEO_NEGATIVE_VERBS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function isGeoModule(key: string): key is GeoModuleKey {
  return (GEO_MODULES as readonly string[]).includes(key)
}

export function isNegativeAction(action: string): boolean {
  return GEO_NEGATIVE_VERBS.some((verb) => action.startsWith(verb))
}

/** 取某个版本的动作目标；未登记的动作返回 undefined（与旧 actionTarget 行为一致）。 */
export function actionTargetOf(version: ActionVersion, action: string): string | undefined {
  const table = version === 'v2' ? GEO_ACTION_TARGETS_V2 : GEO_ACTION_TARGETS_V1
  return table[action]
}

/** 某条记录是否被明确纳入当前试行受理范围（范围按模块+行号精确定位，不跨行号串模块）。 */
export function isInTrialScope(scope: TrialScopeItem[], module: string, rowId: number): boolean {
  return scope.some((item) => item.module === module && item.rowId === rowId)
}

/**
 * 解析一次地质动作实际适用的定义。
 *
 * 规则：
 * - 没有生效试行（未开启/已撤回）→ 一律 v1；
 * - 试行生效但该记录不在受理范围 → v1（试行只能改变明确纳入的后续操作）；
 * - 试行生效且记录在受理范围，且 v2 对该动作有不同定义 → v2，否则仍按 v1；
 * - 地质素描模块永远不被地层试行纳入，始终走 v1。
 */
export function resolveGeoAction(
  module: string,
  rowId: number,
  action: string,
  trial: TrialState | null,
): { version: ActionVersion; target: string | undefined; ruleBasis: string } {
  const v1Target = actionTargetOf('v1', action)
  if (!isGeoModule(module) || v1Target === undefined) {
    return { version: 'v1', target: v1Target, ruleBasis: 'v1-旧版动作定义' }
  }
  const trialActive = trial?.status === 'active'
  const inScope =
    trialActive && module === STRATUM_MODULE && isInTrialScope(trial.scope, module, rowId)
  if (!inScope) {
    const reason = !trialActive
      ? trial?.status === 'revoked'
        ? '试行已撤回，未生效定义不再适用'
        : '未开启试行'
      : '该记录未纳入试行受理范围'
    return { version: 'v1', target: v1Target, ruleBasis: `v1-旧版动作定义（${reason}）` }
  }
  const v2Target = actionTargetOf('v2', action)
  if (v2Target === v1Target) {
    return { version: 'v1', target: v1Target, ruleBasis: 'v1-旧版动作定义（v2 未调整该动作）' }
  }
  return {
    version: 'v2',
    target: v2Target,
    ruleBasis: `v2-试行定义（试行 ${trial!.trialId} 受理范围内）`,
  }
}

/** 默认试行受理范围：仅地层 L5（stratum 行号 5），地质素描 G5 同号也不纳入。 */
export const DEFAULT_TRIAL_SCOPE: TrialScopeItem[] = [{ module: STRATUM_MODULE, rowId: 5 }]

function bizNoOf(module: string, row: EntryRow): string {
  const field = module === STRATUM_MODULE ? '描述编号' : '素描编号'
  return String(row[field] ?? '')
}

function buildPreviewRow(
  module: string,
  row: EntryRow,
  scope: TrialScopeItem[],
): TrialPreviewRow {
  const included = isInTrialScope(scope, module, Number(row.id))
  return {
    module,
    rowId: Number(row.id),
    bizNo: bizNoOf(module, row),
    currentStatus: String(row.status),
    included,
    reason: included
      ? '在试行受理范围内，受理后续地层确认动作'
      : '不在试行受理范围内，继续按 v1 旧版定义办理',
    v1Target: GEO_ACTION_TARGETS_V1[STRATUM_CONFIRM],
    v2Target: included ? GEO_ACTION_TARGETS_V2[STRATUM_CONFIRM] : undefined,
  }
}

/**
 * 预览新版动作定义的受理范围（只读，不改任何数据，也不改变试行状态）。
 * 范围只按「模块 + 行号」精确匹配：同号的地质素描 G5 即使行号也是 5，
 * 因模块不匹配也不会被纳入，只在 excluded 里标明排除原因。
 */
export function previewTrial(
  stratumRows: EntryRow[],
  geoDescRows: EntryRow[],
  scope: TrialScopeItem[] = DEFAULT_TRIAL_SCOPE,
): TrialPreview {
  const included = stratumRows
    .filter((row) => isInTrialScope(scope, STRATUM_MODULE, Number(row.id)))
    .map((row) => buildPreviewRow(STRATUM_MODULE, row, scope))

  const excludedStratum = stratumRows
    .filter((row) => !isInTrialScope(scope, STRATUM_MODULE, Number(row.id)))
    .map((row) => buildPreviewRow(STRATUM_MODULE, row, scope))

  const excludedGeo = geoDescRows.map((row) => {
    const preview = buildPreviewRow(GEO_DESC_MODULE, row, scope)
    const sameId = scope.some(
      (item) => item.module === STRATUM_MODULE && item.rowId === Number(row.id),
    )
    preview.reason = sameId
      ? '行号与受理地层相同，但地质素描不属地层试行受理范围，明确排除'
      : '地质素描不纳入地层动作试行，继续按 v1 旧版定义办理'
    return preview
  })

  return {
    scope: scope.map((item) => ({ ...item })),
    included,
    excluded: [...excludedStratum, ...excludedGeo],
  }
}

/**
 * 判断素描确认是否被前置约束挡住（待补证）。
 * 对应地层按「素描编号 == 描述编号」核对原地层；地层处于待确认/待复查即挡住。
 */
export function evaluateSketchHold(
  sketch: EntryRow,
  stratumRows: EntryRow[],
): { held: boolean; link: string; sourceStatus: string | null; message: string } {
  const link = String(sketch[SKETCH_HOLD_RULE.match_field] ?? '')
  const match = stratumRows.find((row) => String(row[SKETCH_HOLD_RULE.source_match_field!]) === link)
  const sourceStatus = match ? String(match.status) : null
  const blocked =
    !link ||
    !match ||
    SKETCH_BLOCKING_SOURCE_STATUSES.includes(sourceStatus ?? '')
  return {
    held: blocked,
    link,
    sourceStatus,
    message: SKETCH_HOLD_RULE.message,
  }
}
