import type { EntryRow } from '@/data/types'
import {
  GEO_ACTION_TARGETS_V1,
  actionTargetOf,
} from './geo-contract'

export const MODULE = 'stratum'
export const ENTITY = '地层'
export const NAME = '地层描述'
export const OPERATION_TERM = "地层确认"
export const FIELDS = ["描述编号", "地层深度", "岩性类型", "颜色特征", "负责人", "附注"]
export const REQUIRED_FIELDS = ["描述编号", "地层深度", "岩性类型"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
// 动作定义收拢到地质办理契约（domain/geo-contract.ts），这里不再单独维护一份。
export const ACTION_RULES: Record<string, string> = { ...GEO_ACTION_TARGETS_V1 }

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
