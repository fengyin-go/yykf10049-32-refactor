import type { ActionReceipt } from '@/data/types'

// 办理回执独立持久化：即使试行撤回，历史回执也保留，可追溯每次动作实际作用的模块、行号与版本。
const STORAGE_KEY = 'field-sampler:geo-receipts'

function readStorage(): ActionReceipt[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return []
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as ActionReceipt[]) : []
  } catch {
    return []
  }
}

function writeStorage(receipts: ActionReceipt[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(receipts))
}

let cache: ActionReceipt[] | undefined

function all(): ActionReceipt[] {
  if (cache === undefined) {
    cache = readStorage()
  }
  return cache
}

function persist(receipts: ActionReceipt[]): ActionReceipt[] {
  cache = receipts
  writeStorage(receipts)
  return receipts
}

export function listReceipts(): ActionReceipt[] {
  return all().map((item) => ({ ...item }))
}

export function listReceiptsOf(module: string, rowId: number): ActionReceipt[] {
  return all()
    .filter((item) => item.module === module && item.rowId === rowId)
    .map((item) => ({ ...item }))
}

export function getReceipt(receiptId: string): ActionReceipt | undefined {
  return all().find((item) => item.receiptId === receiptId)
}

export function appendReceipt(receipt: ActionReceipt): ActionReceipt {
  const next = [...all(), receipt]
  persist(next)
  return { ...receipt }
}

let sequence = 0

export function nextReceiptId(): string {
  sequence += 1
  return `RCPT-${Date.now()}-${sequence}`
}

/** 测试或重置场景使用：清掉本机全部回执。 */
export function clearReceipts(): void {
  persist([])
}
