/**
 * 机台释放工具
 *
 * 背景：cnc_machines 有两个状态字段
 *  - status:        机台占用状态（running / idle），随「上机 / 下机」变化
 *  - machine_status: 机台工作状态（开机 / 调机 / 修机 / 维修 / null），随人工操作变化
 *
 * 历史缺陷：下机、下班、自动下机、重置等流程只把 status 改成 idle，
 * 却没有把 machine_status 从「开机」复位，导致报表、看板一直显示机台「运行中」。
 *
 * 本工具统一处理：置 idle 的同时，若 machine_status 仍是「开机」则复位为 null
 * （「调机 / 修机 / 维修」是人工标记，不随下机清除）。
 */

type AnyClient = {
  from: (table: string) => {
    update: (payload: Record<string, unknown>) => {
      in: (column: string, values: Array<number | string>) => {
        eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>
      } & Promise<{ error: { message: string } | null }>
      eq: (column: string, value: number | string) => Promise<{ error: { message: string } | null }>
    }
  }
}

/**
 * 释放机台：置为空闲，并复位「开机」工作状态
 * @returns 第一步（置 idle）的错误信息，第二步错误仅打印日志
 */
export async function releaseMachines(
  client: unknown,
  machineIds: Array<number | string | null | undefined>,
): Promise<{ message: string } | null> {
  const ids = machineIds.filter((v): v is number | string => v !== null && v !== undefined && v !== '')
  if (ids.length === 0) return null

  const db = client as AnyClient

  const { error } = await db.from('cnc_machines').update({ status: 'idle' }).in('id', ids)
  if (error) return error

  // 只复位「开机」，人工标记的调机/修机保留
  const { error: resetError } = await db
    .from('cnc_machines')
    .update({ machine_status: null })
    .in('id', ids)
    .eq('machine_status', '开机')

  if (resetError) {
    console.error('[releaseMachines] 复位机台工作状态失败:', resetError.message)
  }

  return null
}
