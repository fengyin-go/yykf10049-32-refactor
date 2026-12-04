import type { TrialState, TrialStatus } from '@/data/types'
import { DEFAULT_TRIAL_SCOPE } from '@/domain/geo-contract'

// 试行状态独立持久化：刷新、重开浏览器后仍能判断当前动作按哪一版定义办理。
const STORAGE_KEY = 'field-sampler:geo-trial'

function readStorage(): TrialState | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as TrialState
  } catch {
    return null
  }
}

function writeStorage(state: TrialState | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  if (state === null) {
    window.localStorage.removeItem(STORAGE_KEY)
  } else {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  }
}

let cache: TrialState | null | undefined

export function getTrial(): TrialState | null {
  if (cache === undefined) {
    cache = readStorage()
  }
  return cache
}

function persist(state: TrialState | null): void {
  cache = state
  writeStorage(state)
}

/**
 * 开启试行。只登记「明确纳入」的受理范围（默认仅地层 L5），
 * 不改动任何业务行——已经办结的地层与素描不会被回退。
 */
export function startTrial(scope = DEFAULT_TRIAL_SCOPE): TrialState {
  if (getTrial()?.status === 'active') {
    throw new Error('地质办理契约试行已在进行中，不能重复开启')
  }
  const state: TrialState = {
    trialId: `TRIAL-${Date.now()}`,
    status: 'active' as TrialStatus,
    scope: scope.map((item) => ({ ...item })),
    activatedAt: Date.now(),
    revokedAt: null,
  }
  persist(state)
  return state
}

/**
 * 撤回试行。只把试行定义标记为失效（revokedAt 留痕），
 * 只影响之后受理的动作；试行期间已办结的结果与历史回执一律不动。
 */
export function revokeTrial(): TrialState {
  const current = getTrial()
  if (!current || current.status !== 'active') {
    throw new Error('当前没有生效中的地质办理契约试行，无需撤回')
  }
  const state: TrialState = { ...current, status: 'revoked', revokedAt: Date.now() }
  persist(state)
  return state
}

/** 测试或重置场景使用：清掉本机试行状态。 */
export function clearTrial(): void {
  persist(null)
}
