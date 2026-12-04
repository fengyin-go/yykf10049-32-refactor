import type { EntryRow } from '@/data/types'
import {
  GEO_ACTION_TARGETS_V1,
  GEO_DESC_MODULE,
  SKETCH_HOLD_RULE,
  actionTargetOf,
} from './geo-contract'

export const MODULE = 'geo_desc'
export const ENTITY = '地质素描'
export const NAME = '地质素描'
export const OPERATION_TERM = "素描确认"
export const FIELDS = ["素描编号", "素描对象", "岩石类型", "构造特征", "负责人", "附注"]
export const REQUIRED_FIELDS = ["素描编号", "素描对象", "岩石类型"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
// 动作定义收拢到地质办理契约（domain/geo-contract.ts），与地层描述共用同一份，不再各写一遍。
export const ACTION_RULES: Record<string, string> = { ...GEO_ACTION_TARGETS_V1 }
// 素描确认的前置约束（只能采用已确认的原地层）同样登记在契约里。
export const HOLD_RULE = SKETCH_HOLD_RULE

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

// 无试行上下文时按 v1 旧版定义解析，与重构前的返回状态完全一致。
export function actionTarget(action: string): string | undefined {
  return actionTargetOf('v1', action)
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

export { GEO_DESC_MODULE }
