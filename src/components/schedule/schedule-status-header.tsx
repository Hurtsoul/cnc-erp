import { View, Text, Image } from '@tarojs/components'
import { useState, useEffect } from 'react'
import { getCompanyLogo, DEFAULT_LOGO } from '@/utils/avatar'

interface MachineOperator {
  employeeId: number
  employeeName: string
  employeeNo: string
  startTime: string
  recordId: number
  partNumber?: string
  processName?: string
  cavityCount?: number
  setupTime?: number
  outputQuantity?: number
  productionTime?: number
  orderId?: number
  orderNo?: string
  processId?: number
}

interface ProductionInfo {
  id: number
  machine_id: number
  partNumber?: string
  processName?: string
  cavityCount?: number
  setupTime?: number
  outputQuantity?: number
  productionTime?: number
  orderId?: number
  orderNo?: string
  processId?: number
  setupPerson?: string
}

interface Machine {
  id: number
  name: string
  machine_no: string
  status: string
  machine_status?: string
  currentOperator?: MachineOperator | null
  productionInfo?: ProductionInfo | null
  isRunning: boolean
  totalProduced?: number
}

interface ScheduleStatusHeaderProps {
  selectedDate: string
  machines: Machine[]
}

/**
 * 排程页顶部区：标题栏 + 状态统计条 + 3D 方块机台状态。
 * 纯展示组件，状态统计与排序逻辑内聚于此，不依赖父级闭包。
 */
export default function ScheduleStatusHeader({ selectedDate, machines }: ScheduleStatusHeaderProps) {
  const [companyLogo, setCompanyLogo] = useState(DEFAULT_LOGO)
  useEffect(() => {
    getCompanyLogo().then(setCompanyLogo)
  }, [])

  // 运行状态：有员工上机的机器（isRunning 为 true）
  const runningCount = machines.filter(m => m.isRunning).length
  // 空闲状态：没有员工上机且 machine_status 不是 '调机' 或 '修机'
  const idleCount = machines.filter(m => !m.isRunning && m.machine_status !== '调机' && m.machine_status !== '修机').length
  const adjustingCount = machines.filter(m => m.machine_status === '调机').length
  const repairingCount = machines.filter(m => m.machine_status === '修机').length

  // 按照数字顺序排序所有机器
  const sortedMachines = [...machines].sort((a, b) => {
    const numA = parseInt(a.machine_no.replace('CNC-', ''))
    const numB = parseInt(b.machine_no.replace('CNC-', ''))
    return numA - numB
  })

  return (
    <View className="bg-gradient-to-r from-slate-800 to-slate-700 px-4 py-5 shadow-lg">
      {/* 顶部标题栏 */}
      <View className="flex flex-row items-center">
        <Image
          src={companyLogo}
          className="w-16 h-16 mr-3 rounded-lg bg-white p-1"
          mode="aspectFit"
        />
        <View className="flex-1">
          <Text className="block text-white text-xl font-bold">排程管理</Text>
          <Text className="block text-slate-300 text-sm mt-1">{selectedDate}</Text>
        </View>
      </View>

      {/* 状态统计条 */}
      <View className="flex flex-row mt-4 bg-slate-800 rounded-xl p-3">
        <View className="flex-1 flex flex-row items-center justify-center">
          <View className="w-3 h-3 rounded-full bg-emerald-400 mr-2" />
          <Text className="text-slate-200 text-xs">运行</Text>
          <Text className="text-emerald-400 font-bold text-base ml-1">{runningCount}</Text>
        </View>
        <View className="w-px bg-slate-600 mx-1" />
        <View className="flex-1 flex flex-row items-center justify-center">
          <View className="w-3 h-3 rounded-full bg-slate-400 mr-2" />
          <Text className="text-slate-200 text-xs">空闲</Text>
          <Text className="text-slate-300 font-bold text-base ml-1">{idleCount}</Text>
        </View>
        <View className="w-px bg-slate-600 mx-1" />
        <View className="flex-1 flex flex-row items-center justify-center">
          <View className="w-3 h-3 rounded-full bg-amber-400 mr-2" />
          <Text className="text-slate-200 text-xs">调机</Text>
          <Text className="text-amber-400 font-bold text-base ml-1">{adjustingCount}</Text>
        </View>
        <View className="w-px bg-slate-600 mx-1" />
        <View className="flex-1 flex flex-row items-center justify-center">
          <View className="w-3 h-3 rounded-full bg-red-400 mr-2" />
          <Text className="text-slate-200 text-xs">修机</Text>
          <Text className="text-red-400 font-bold text-base ml-1">{repairingCount}</Text>
        </View>
      </View>

      {/* 3D 方块机台状态展示 - 按数字顺序排序 */}
      <View className="mt-3 bg-slate-800 rounded-xl p-3">
        <View className="flex flex-row flex-wrap" style={{ gap: '6px' }}>
          {sortedMachines.map(machine => {
            const machineNumber = machine.machine_no.replace('CNC-', '')

            let bgColor, shadowColor
            if (machine.machine_status === '调机') {
              bgColor = 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)'
              shadowColor = 'rgba(245, 158, 11, 0.4)'
            } else if (machine.machine_status === '修机') {
              bgColor = 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)'
              shadowColor = 'rgba(239, 68, 68, 0.4)'
            } else if (machine.isRunning) {
              bgColor = 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
              shadowColor = 'rgba(16, 185, 129, 0.4)'
            } else {
              bgColor = 'linear-gradient(135deg, #64748b 0%, #475569 100%)'
              shadowColor = 'rgba(100, 116, 139, 0.4)'
            }

            return (
              <View
                key={machine.id}
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '4px',
                  background: bgColor,
                  boxShadow: `0 2px 6px ${shadowColor}, inset 0 1px 0 rgba(255,255,255,0.2)`,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  transform: 'translateZ(0)',
                }}
              >
                <View style={{
                  position: 'absolute',
                  top: '2px',
                  left: '2px',
                  right: '2px',
                  height: '50%',
                  borderRadius: '2px 2px 50% 50%',
                  background: 'linear-gradient(180deg, rgba(255,255,255,0.3) 0%, rgba(255,255,255,0) 100%)',
                  pointerEvents: 'none',
                }}
                />
                <Text
                  style={{
                    color: '#ffffff',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    textShadow: '0 1px 2px rgba(0,0,0,0.3)',
                    zIndex: 1,
                  }}
                >
                  {machineNumber}
                </Text>
              </View>
            )
          })}
        </View>
      </View>
    </View>
  )
}