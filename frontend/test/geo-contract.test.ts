/* 地质办理契约集成测试：覆盖任务说明里的全部场景。
 * 通过内存 localStorage 桩驱动真实的 local-service / store / 契约代码。 */

// Node 环境没有浏览器 localStorage，安装一个最小内存桩（store 都在函数内惰性读取）。
class MemoryStorage {
  private map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value))
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
  clear(): void {
    this.map.clear()
  }
}
;(globalThis as unknown as { localStorage: MemoryStorage; window: { localStorage: MemoryStorage } }).localStorage =
  new MemoryStorage()
;(globalThis as unknown as { window: { localStorage: MemoryStorage } }).window = {
  localStorage: (globalThis as unknown as { localStorage: MemoryStorage }).localStorage,
}

import {
  createEntry,
  currentGeoTrial,
  exportEntries,
  geoReceipt,
  geoReceipts,
  geoReceiptsOf,
  listEntries,
  previewGeoTrial,
  resetModule,
  revokeGeoTrial,
  runAction,
  startGeoTrial,
} from '@/api/local-service'
import { resetRows } from '@/data/local-store'
import { clearReceipts } from '@/domain/receipt-store'
import { clearTrial, getTrial } from '@/domain/trial-store'
import {
  GEO_ACTION_TARGETS_V1,
  GEO_ACTION_TARGETS_V2,
  REVIEW_STATUS,
  STRATUM_CONFIRM,
  SKETCH_CONFIRM,
  SUBMIT_CONFIRM,
  WITHDRAW_RECORD,
  resolveGeoAction,
} from '@/domain/geo-contract'
import * as stratumDomain from '@/domain/stratum'
import * as geoDescDomain from '@/domain/geo_desc'

let passed = 0
let failed = 0
const failures: string[] = []

function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    passed += 1
  } else {
    failed += 1
    failures.push(`${name}${detail ? ` —— ${detail}` : ''}`)
    console.error(`✗ ${name}${detail ? ` —— ${detail}` : ''}`)
  }
}

function eq(name: string, actual: unknown, expected: unknown) {
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`)
}

function rowOf(module: string, id: number) {
  const row = listEntries(module).items.find((item) => Number(item.id) === id)
  if (!row) throw new Error(`${module} 缺少行 ${id}`)
  return row
}

function resetAll() {
  resetRows('stratum')
  resetRows('geo_desc')
  resetRows('checklist')
  clearTrial()
  clearReceipts()
}

// ---------- 场景 1：未开启试行，动作效果与旧导出保持不变 ----------
resetAll()
{
  const before = rowOf('stratum', 2)
  eq('未试行：地层待确认行初始状态', before.status, '待确认')
  const res = runAction('stratum', 2, STRATUM_CONFIRM)
  check('未试行：地层确认成功', res.ok === true, res.message)
  eq('未试行：地层确认后为已确认（v1 行为不变）', rowOf('stratum', 2).status, '已确认')
  check('未试行：回执版本为 v1', res.version === 'v1', `实际 ${res.version}`)
  check('未试行：已确认不再待处理', rowOf('stratum', 2).pending === false)

  const sketch = runAction('geo_desc', 2, SKETCH_CONFIRM)
  check('未试行：素描确认成功', sketch.ok === true, sketch.message)
  eq('未试行：素描确认后为已确认', rowOf('geo_desc', 2).status, '已确认')
  check('未试行：素描回执版本为 v1', sketch.version === 'v1')

  const export_ = exportEntries('stratum')
  check('未试行：导出仍是 id/字段/status 结构', export_.content.includes('"id","描述编号"') && export_.content.endsWith('"status"') || export_.content.split('\n')[0].includes('"status"'))
  check('未试行：导出包含已确认状态', export_.content.includes('"已确认"'))
  check('未试行：导出不泄漏待复查新状态', !export_.content.includes(REVIEW_STATUS))
}

// ---------- 场景 2：试行预览只显示 L5，同号 G5 不纳入；取消预览不影响既有素描撤回 ----------
resetAll()
{
  const preview = previewGeoTrial()
  eq('预览：纳入行仅 1 条', preview.included.length, 1)
  eq('预览：纳入的是 stratum 行 5', [preview.included[0].module, preview.included[0].rowId], ['stratum', 5])
  const g5 = preview.excluded.find((row) => row.module === 'geo_desc' && row.rowId === 5)
  check('预览：G5 同号被明确排除', !!g5 && g5.included === false, JSON.stringify(g5))
  check('预览：G5 排除原因说明跨模块不串号', !!g5 && g5.reason.includes('明确排除'))
  const l1 = preview.excluded.find((row) => row.module === 'stratum' && row.rowId === 1)
  check('预览：其余地层行也不纳入', !!l1 && l1.included === false)
  check('预览：只读，不改变试行状态', currentGeoTrial() === null)

  // 取消预览后，既有素描仍可按 v1 撤回
  runAction('geo_desc', 3, SKETCH_CONFIRM) // 先确认（seed id3 已确认则重复确认幂等）
  const withdraw = runAction('geo_desc', 2, WITHDRAW_RECORD)
  check('取消预览后：既有素描可撤回', withdraw.ok === true, withdraw.message)
  eq('取消预览后：素描撤回状态不变', rowOf('geo_desc', 2).status, '已撤回')
  check('撤回动作异常标记保持旧规则', rowOf('geo_desc', 2).abnormal === true)

  // 重复开启试行必须被拒绝（只能有一个生效试行）
  startGeoTrial()
  const again = startGeoTrial()
  check('试行：重复开启被拒绝', again.ok === false && again.message.includes('进行中'))
  // 无生效试行时撤回也必须被拒绝
  revokeGeoTrial()
  const revokeAgain = revokeGeoTrial()
  check('试行：无生效试行时撤回被拒绝', revokeAgain.ok === false)
}

// ---------- 场景 3：试行开启后 L5 地层确认挂待复查并回写复查清单；非受理行走 v1 ----------
resetAll()
{
  const started = startGeoTrial()
  check('试行：开启成功', started.ok === true, started.message)
  const trial = currentGeoTrial()
  check('试行：状态为 active', trial?.status === 'active')

  const res5 = runAction('stratum', 5, STRATUM_CONFIRM)
  check('试行受理：L5 动作成功受理', res5.ok === true, res5.message)
  check('试行受理：L5 按 v2 办理', res5.version === 'v2', `实际 ${res5.version}`)
  eq('试行受理：L5 挂为待复查', rowOf('stratum', 5).status, REVIEW_STATUS)
  check('试行受理：待复查仍属于待处理', rowOf('stratum', 5).pending === true)
  check('试行受理：待复查标异常便于盯办', rowOf('stratum', 5).abnormal === true)

  // 复查清单回写
  const checklist = listEntries('checklist').items
  const back = checklist.find((row) => String(row['清单编号']) === 'STRA-0005')
  check('复查清单：地层确认结果已回写', !!back, JSON.stringify(checklist.map((r) => r['清单编号'])))
  eq('复查清单：回写状态为待复查', back?.status, REVIEW_STATUS)
  check('复查清单：回写记录标异常', back?.abnormal === true)

  // 非受理行 L2 仍按 v1 直接确认
  const res2 = runAction('stratum', 2, STRATUM_CONFIRM)
  check('非受理行：L2 按 v1 办理', res2.version === 'v1')
  eq('非受理行：L2 直接已确认', rowOf('stratum', 2).status, '已确认')

  // v1 已确认的 L3 不被试行回退
  eq('试行不回退：已办结 L3 仍是已确认', rowOf('stratum', 3).status, '已确认')

  // 提交确认 / 撤回记录动作名与目标状态保持不变（v2 未调整这些动作）
  const submit = runAction('stratum', 1, SUBMIT_CONFIRM)
  eq('动作不变：提交确认目标待确认', rowOf('stratum', 1).status, '待确认')
  check('动作不变：提交确认仍记 v1', submit.version === 'v1')
}

// ---------- 场景 4：试行期间素描采用未办结 L5 停在待补证；旧版同号素描记录不变 ----------
resetAll()
{
  startGeoTrial()
  runAction('stratum', 5, STRATUM_CONFIRM) // L5 -> 待复查
  const held = runAction('geo_desc', 5, SKETCH_CONFIRM)
  check('素描待补证：动作不生效', held.ok === false && held.held === true, held.message)
  eq('素描待补证：G5 留在待确认原状态', rowOf('geo_desc', 5).status, '待确认')
  check('素描待补证：在途操作也有回执', !!held.receiptId)
  const heldReceipt = geoReceipt(held.receiptId!)
  check('素描待补证：回执标明待补证', heldReceipt?.held === true && heldReceipt?.targetStatus === null)
  check('素描待补证：回执标明实际模块/行号/版本',
    heldReceipt?.module === 'geo_desc' && heldReceipt?.rowId === 5 && heldReceipt?.version === 'v1')

  // 较早采用旧版的同号素描记录（seed id3 已确认）不被改变
  eq('旧版素描：已确认的同号记录不变', rowOf('geo_desc', 3).status, '已确认')
}

// ---------- 场景 5：撤回试行后同一幅图仍可核对原编号，且后续按 v1 办成 ----------
resetAll()
{
  startGeoTrial()
  runAction('stratum', 5, STRATUM_CONFIRM) // 试行期间 L5 -> 待复查（不回退）
  runAction('geo_desc', 5, SKETCH_CONFIRM) // 待补证，G5 留待确认
  const revoked = revokeGeoTrial()
  check('撤回：撤回成功', revoked.ok === true, revoked.message)
  check('撤回：状态变为 revoked', currentGeoTrial()?.status === 'revoked')

  // 试行期间办成的 L5 待复查不被回退
  eq('撤回不回退：L5 保留待复查结果', rowOf('stratum', 5).status, REVIEW_STATUS)

  // 撤回只影响未生效定义：再确认 L5 时按 v1 受理（补齐）
  const redo = runAction('stratum', 5, STRATUM_CONFIRM)
  check('撤回后：L5 重新确认按 v1', redo.version === 'v1', `实际 ${redo.version}`)
  eq('撤回后：L5 补齐为已确认', rowOf('stratum', 5).status, '已确认')

  // 复查清单同步更新为已确认、去异常
  const back = listEntries('checklist').items.find((row) => String(row['清单编号']) === 'STRA-0005')
  eq('复查清单：补齐后回写已确认', back?.status, '已确认')
  check('复查清单：补齐后去异常', back?.abnormal === false)

  // 同一幅图（G5，原编号 STRA-0005）现在能核对原编号并采用
  const adopt = runAction('geo_desc', 5, SKETCH_CONFIRM)
  check('撤回后：G5 可就同一原编号核对采用', adopt.ok === true && adopt.held === false, adopt.message)
  eq('撤回后：G5 已确认', rowOf('geo_desc', 5).status, '已确认')
}

// ---------- 场景 6：旧页提交确认与试行撤回并发，回执只能有一个一致结论 ----------
resetAll()
{
  startGeoTrial()
  // 旧页面在「受理时」拿到的试行快照（受理发生在撤回之前）。
  const snapshotAtAccept = getTrial()!
  check('并发：受理时试行仍 active', snapshotAtAccept.status === 'active')

  // 路径 A：撤回在受理之后到达——按受理时规则办成，撤回不回退已受理动作。
  const accepted = resolveGeoAction('stratum', 5, STRATUM_CONFIRM, snapshotAtAccept)
  check('并发路径A：受理时解析为 v2', accepted.version === 'v2' && accepted.target === REVIEW_STATUS)
  revokeGeoTrial()
  // 用受理时快照重放：结论与受理瞬间一致，不被事后撤回改写。
  const replay = resolveGeoAction('stratum', 5, STRATUM_CONFIRM, snapshotAtAccept)
  check('并发路径A：受理快照重放仍是 v2', replay.version === 'v2' && replay.target === REVIEW_STATUS)
  const a = runAction('stratum', 5, STRATUM_CONFIRM)
  // 注意：真实落库时 store 已撤回，新的受理按 v1；路径 A 的 v2 结论由受理快照独立留痕，二者不混报。
  check('并发路径A：撤回后新受理按 v1', a.version === 'v1' && a.targetStatus === '已确认')
  const receiptA = geoReceipt(a.receiptId!)
  check('并发路径A：回执版本与状态一致（v1→已确认）',
    receiptA.version === 'v1' && receiptA.targetStatus === '已确认')

  // 路径 B：撤回先于受理生效——按撤回后规则走 v1，挂待复查的情况不会发生。
  resetAll()
  startGeoTrial()
  revokeGeoTrial()
  const b = runAction('stratum', 5, STRATUM_CONFIRM)
  eq('并发路径B：按撤回后规则已确认', rowOf('stratum', 5).status, '已确认')
  check('并发路径B：回执记 v1', b.version === 'v1')
  const receiptB = geoReceipt(b.receiptId!)
  check('并发路径B：回执版本与状态一致（v1→已确认）',
    receiptB.version === 'v1' && receiptB.targetStatus === '已确认')

  // 重开 L5 的全部回执：每条回执版本与结果状态自洽，不会在两边报不同结果。
  for (const receipt of geoReceiptsOf('stratum', 5)) {
    const consistent =
      (receipt.version === 'v2' && receipt.targetStatus === REVIEW_STATUS) ||
      (receipt.version === 'v1' && receipt.targetStatus === '已确认')
    check('并发：回执版本与结果状态一致', consistent, JSON.stringify(receipt))
  }

  // 再补一个真正在试行受理期间落库 v2 的回执，验证 v2 与待复查也自洽。
  resetAll()
  startGeoTrial()
  const c = runAction('stratum', 5, STRATUM_CONFIRM)
  const receiptC = geoReceipt(c.receiptId!)
  check('并发：试行期受理回执自洽（v2→待复查）',
    receiptC.version === 'v2' && receiptC.targetStatus === REVIEW_STATUS)
  revokeGeoTrial()
}

// ---------- 场景 7：回执必须标明模块、行号、动作版本；撤回后仍可追溯 ----------
resetAll()
{
  startGeoTrial()
  const r1 = runAction('stratum', 5, STRATUM_CONFIRM)
  const r2 = runAction('geo_desc', 5, SKETCH_CONFIRM) // 待补证
  revokeGeoTrial()
  const r3 = runAction('stratum', 5, STRATUM_CONFIRM) // v1 补齐

  for (const ref of [r1, r2, r3]) {
    const receipt = geoReceipt(ref.receiptId!)
    check('回执：可按回执号重开', !!receipt, ref.receiptId)
    check('回执：标明实际作用模块', typeof receipt?.module === 'string' && receipt.module.length > 0)
    check('回执：标明行号', typeof receipt?.rowId === 'number')
    check('回执：标明动作版本', receipt?.version === 'v1' || receipt?.version === 'v2')
    check('回执：动作名保留', typeof receipt?.action === 'string' && receipt.action.length > 0)
  }
  const all = geoReceipts()
  check('回执：撤回后历史回执仍保留', all.length === 3, `实际 ${all.length}`)
  const trace = geoReceiptsOf('stratum', 5)
  check('回执：可按模块+行号追溯同一行全部结果', trace.length === 2)
  check('回执：保留 v2 待复查历史', trace.some((r) => r.version === 'v2' && r.targetStatus === REVIEW_STATUS))
  check('回执：保留 v1 已确认历史', trace.some((r) => r.version === 'v1' && r.targetStatus === '已确认'))
}

// ---------- 场景 8：动作定义收拢——工作台与领域共用同一份，动作名/状态/异常标记不变 ----------
{
  eq('收拢：领域 stratum 动作表来自契约 v1', stratumDomain.ACTION_RULES, GEO_ACTION_TARGETS_V1)
  eq('收拢：领域 geo_desc 动作表来自契约 v1', geoDescDomain.ACTION_RULES, GEO_ACTION_TARGETS_V1)
  eq('收拢：v1 地层确认→已确认', stratumDomain.actionTarget(STRATUM_CONFIRM), '已确认')
  eq('收拢：v1 素描确认→已确认', geoDescDomain.actionTarget(SKETCH_CONFIRM), '已确认')
  eq('收拢：提交确认→待确认不变', stratumDomain.actionTarget(SUBMIT_CONFIRM), '待确认')
  eq('收拢：撤回记录→已撤回不变', stratumDomain.actionTarget(WITHDRAW_RECORD), '已撤回')
  eq('收拢：v2 仅地层确认改为待复查', GEO_ACTION_TARGETS_V2[STRATUM_CONFIRM], REVIEW_STATUS)
  eq('收拢：v2 素描确认仍是已确认', GEO_ACTION_TARGETS_V2[SKETCH_CONFIRM], '已确认')
  check('收拢：未登记动作仍返回 undefined', stratumDomain.actionTarget('不存在动作') === undefined)
}

// ---------- 场景 8b：v2 试行不改变素描确认；地质模块未知动作报错与旧版一致；v1 确认不标异常 ----------
resetAll()
{
  startGeoTrial()
  // 即便试行中，地质素描确认仍按 v1（G2 有已确认原地层 GEO_-0002，可正常采用）
  const sketch = runAction('geo_desc', 2, SKETCH_CONFIRM)
  check('试行不波及素描：G2 按 v1 确认', sketch.ok === true && sketch.version === 'v1', sketch.message)
  eq('试行不波及素描：G2 已确认', rowOf('geo_desc', 2).status, '已确认')
  check('试行不波及素描：已确认不标异常', rowOf('geo_desc', 2).abnormal === false)

  // 地质模块未知动作：旧报错文案，且不落回执、不改状态
  const before = rowOf('stratum', 1).status
  const bad = runAction('stratum', 1, '不存在动作')
  check('地质未知动作：报错文案不变', bad.ok === false && bad.message.includes('没有登记'))
  check('地质未知动作：不产生回执', bad.receiptId === undefined)
  eq('地质未知动作：状态不变', rowOf('stratum', 1).status, before)

  // v1 普通确认不标异常（只有往回走动作与待复查才标异常）
  const normal = runAction('stratum', 2, STRATUM_CONFIRM)
  check('v1 确认：不标异常', normal.ok === true && rowOf('stratum', 2).abnormal === false)
  revokeGeoTrial()
}

// ---------- 场景 9：非地质模块行为完全不变（无回执、无试行、旧消息） ----------
{
  const res = runAction('location', 2, '点位确认')
  check('其他模块：动作照常', res.ok === true, res.message)
  eq('其他模块：确认后已确认', rowOf('location', 2).status, '已确认')
  check('其他模块：不附带地质回执字段', res.receiptId === undefined && res.version === undefined)
  const bad = runAction('location', 2, '不存在的动作')
  check('其他模块：未知动作报错文案不变', bad.ok === false && bad.message.includes('没有登记'))
}

// ---------- 场景 10：登记新行后 resetModule 回到种子，试行/回执互不串数据 ----------
resetAll()
{
  const created = createEntry('stratum', {
    描述编号: 'STRA-0099', 地层深度: '10m', 岩性类型: '砂岩', 颜色特征: '', 负责人: '', 附注: '',
  })
  check('登记：新地层成功', created.ok === true, created.message)
  check('登记：新行不自动进入试行受理范围', previewGeoTrial().included.every((r) => r.bizNo !== 'STRA-0099'))
  const page = resetModule('stratum')
  check('重置：回到种子数据', !page.items.some((r) => String(r['描述编号']) === 'STRA-0099'))
  check('重置：L5 种子仍在', page.items.some((r) => Number(r.id) === 5))
}

// ---------- 汇总 ----------
console.log(`\n地质办理契约测试：通过 ${passed} 项，失败 ${failed} 项`)
if (failed > 0) {
  console.error('失败项：\n - ' + failures.join('\n - '))
  process.exit(1)
} else {
  console.log('全部通过 ✅')
}
