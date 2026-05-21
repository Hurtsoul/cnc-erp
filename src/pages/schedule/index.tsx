import { useState, useEffect } from 'react'
import { View, Text, ScrollView, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Network } from '@/network'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { User, Pencil, Save } from 'lucide-react-taro'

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
}

interface Machine {
  id: number
  name: string
  machine_no: string
  status: string
  currentOperator?: MachineOperator | null
  isRunning: boolean
  totalProduced?: number
}

interface EditingInfo {
  partNumber: string
  processName: string
  cavityCount: string
  setupTime: string
  outputQuantity: string
  productionTime: string
}

export default function SchedulePage() {
  const [machines, setMachines] = useState<Machine[]>([])
  const [selectedDate] = useState(new Date().toISOString().split('T')[0])
  const [isLoading, setIsLoading] = useState(false)
  const [editingMachine, setEditingMachine] = useState<number | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [editingInfo, setEditingInfo] = useState<EditingInfo>({
    partNumber: '',
    processName: '',
    cavityCount: '1',
    setupTime: '0',
    outputQuantity: '0',
    productionTime: '0'
  })

  // 初始化权限
  useEffect(() => {
    const initAuth = async () => {
      let userInfo = Taro.getStorageSync('userInfo')
      console.log('[排程页面] 本地用户信息:', userInfo)
      
      // 如果没有用户信息，跳转登录
      if (!userInfo?.id) {
        console.log('[排程页面] 无用户信息，跳转登录')
        Taro.redirectTo({ url: '/pages/login/index' })
        return
      }
      
      // 如果本地没有 role 字段，从服务器刷新
      if (!userInfo?.role) {
        console.log('[排程页面] 本地无权限，正在刷新...')
        try {
          const res = await Network.request({
            url: `/api/auth/check-admin?employee_id=${userInfo.id}`
          })
          console.log('[排程页面] 权限刷新结果:', res.data)
          if (res.data?.data) {
            const { isAdmin: isAdminRes, role } = res.data.data
            userInfo = { ...userInfo, role: role || (isAdminRes ? 'admin' : 'employee') }
            Taro.setStorageSync('userInfo', userInfo)
          }
        } catch (error) {
          console.error('[排程页面] 获取权限失败:', error)
        }
      }
      
      const isAdminUser = userInfo?.role === 'admin'
      console.log('[排程页面] 最终权限判断:', { role: userInfo?.role, isAdmin: isAdminUser })
      setIsAdmin(isAdminUser)
    }
    
    initAuth()
  }, [])

  useEffect(() => {
    loadData()
  }, [selectedDate])

  const loadData = async () => {
    setIsLoading(true)
    try {
      const machinesRes = await Network.request({
        url: '/api/machines/status/operators',
        method: 'GET'
      })
      
      console.log('Machines response:', machinesRes.data)
      
      if (machinesRes.data?.data) {
        setMachines(machinesRes.data.data as Machine[])
      }
    } catch (error) {
      console.error('加载数据失败:', error)
    } finally {
      setIsLoading(false)
    }
  }

  const formatTime = (dateString: string) => {
    const date = new Date(dateString)
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const handleEditInfo = (machine: Machine) => {
    // 如果机器有现有记录（不管有没有生产信息），优先使用机器自己的数据
    if (machine.currentOperator) {
      setEditingInfo({
        partNumber: machine.currentOperator.partNumber || '',
        processName: machine.currentOperator.processName || '',
        cavityCount: String(machine.currentOperator.cavityCount || 1),
        setupTime: String(machine.currentOperator.setupTime || 0),
        outputQuantity: String(machine.currentOperator.outputQuantity || 0),
        productionTime: String(machine.currentOperator.productionTime || 0)
      })
    } else {
      // 机器完全没有记录时，从本地存储读取上次填写的数据
      try {
        const lastData = Taro.getStorageSync('schedule_last_input')
        if (lastData) {
          setEditingInfo({
            partNumber: lastData.partNumber || '',
            processName: lastData.processName || '',
            cavityCount: String(lastData.cavityCount || 1),
            setupTime: String(lastData.setupTime || 0),
            outputQuantity: String(lastData.outputQuantity || 0),
            productionTime: String(lastData.productionTime || 0)
          })
        } else {
          setEditingInfo({
            partNumber: '',
            processName: '',
            cavityCount: '1',
            setupTime: '0',
            outputQuantity: '0',
            productionTime: '0'
          })
        }
      } catch {
        setEditingInfo({
          partNumber: '',
          processName: '',
          cavityCount: '1',
          setupTime: '0',
          outputQuantity: '0',
          productionTime: '0'
        })
      }
    }
    setEditingMachine(machine.id)
  }

  const handleSaveInfo = async (machine: Machine) => {
    // 获取当前用户ID
    const userInfo = Taro.getStorageSync('userInfo')
    const userId = userInfo?.id

    try {
      // 使用新的 API，无需员工关联
      await Network.request({
        url: `/api/machines/${machine.id}/production-info`,
        method: 'POST',
        data: {
          part_number: editingInfo.partNumber || undefined,
          process_name: editingInfo.processName || undefined,
          cavity_count: editingInfo.cavityCount ? parseInt(editingInfo.cavityCount) : undefined,
          setup_time: editingInfo.setupTime ? parseInt(editingInfo.setupTime) : undefined,
          output_quantity: editingInfo.outputQuantity ? parseInt(editingInfo.outputQuantity) : undefined,
          production_time: editingInfo.productionTime ? parseInt(editingInfo.productionTime) : undefined,
          updated_by: userId
        }
      })

      // 保存到本地存储，下次自动填充
      Taro.setStorageSync('schedule_last_input', {
        partNumber: editingInfo.partNumber,
        processName: editingInfo.processName,
        cavityCount: editingInfo.cavityCount,
        setupTime: editingInfo.setupTime,
        outputQuantity: editingInfo.outputQuantity,
        productionTime: editingInfo.productionTime
      })

      Taro.showToast({ title: '保存成功', icon: 'success' })
      setEditingMachine(null)
      loadData()
    } catch (error) {
      console.error('保存失败:', error)
      Taro.showToast({ title: '保存失败', icon: 'error' })
    }
  }

  return (
    <View className="min-h-screen bg-gray-50 pb-4">
      {/* 标题栏 */}
      <View className="bg-blue-600 px-4 py-4 flex flex-row items-center">
        <Image 
          src="https://code.coze.cn/api/sandbox/coze_coding/file/proxy?expire_time=-1&file_path=assets%2Flogohumcolor.png&nonce=08ff2509-8bf0-419c-bab3-7e546f3da335&project_id=7640453239866982454&sign=3fee1db69844434785875b0f40ebbdb0a5323e4c1b2f899edebfa4b43a06292f"
          className="w-20 h-20 mr-3"
          mode="aspectFit"
        />
        <View>
          <Text className="block text-gray-900 text-xl font-bold">排程管理</Text>
          <Text className="block text-blue-100 text-sm mt-1">{selectedDate}</Text>
        </View>
      </View>

      {/* 设备状态列表 */}
      <ScrollView scrollY className="p-4" style={{ height: 'calc(100vh - 120px)' }}>
        <Text className="block text-lg font-semibold text-gray-900 mb-3">设备状态</Text>
        
        {isLoading ? (
          <View className="text-center py-8">
            <Text className="text-gray-500">加载中...</Text>
          </View>
        ) : (
          <View className="space-y-3">
            {machines.map((machine) => (
              <Card key={machine.id} className="bg-white border-gray-200">
                <CardContent className="p-4">
                  {/* 机器标题行 */}
                  <View className="flex flex-row items-center justify-between mb-3">
                    <View className="flex flex-row items-center">
                      <Text className="font-semibold text-gray-900">{machine.machine_no}</Text>
                      <Text className="text-gray-500 text-sm ml-2">{machine.name}</Text>
                    </View>
                    {machine.isRunning ? (
                      <View className="flex flex-row items-center">
                        <View className="w-2 h-2 rounded-full bg-green-500 mr-2" />
                        <Text className="text-green-600 text-sm">运行中</Text>
                      </View>
                    ) : (
                      <View className="flex flex-row items-center">
                        <View className="w-2 h-2 rounded-full bg-gray-400 mr-2" />
                        <Text className="text-gray-500 text-sm">空闲</Text>
                      </View>
                    )}
                  </View>

                  {/* 操作员工信息 */}
                  {machine.currentOperator && (
                    <View className="bg-gray-50 rounded-lg p-3 mb-3">
                      <View className="flex flex-row items-center justify-between mb-2">
                        <View className="flex flex-row items-center">
                          <User size={14} color="#10B981" className="mr-1" />
                          <Text className="text-green-400 text-sm font-medium">
                            {machine.currentOperator.employeeName}
                          </Text>
                          <Text className="text-gray-500 text-xs ml-2">
                            {formatTime(machine.currentOperator.startTime)} 上机
                          </Text>
                        </View>
                      </View>

                      {/* 生产信息展示/编辑 */}
                      {editingMachine === machine.id ? (
                        <View className="mt-3 space-y-2">
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">料号:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                placeholder="请输入料号"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.partNumber}
                                onInput={(e) => setEditingInfo({ ...editingInfo, partNumber: e.detail.value })}
                              />
                            </View>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">工序:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                placeholder="请输入工序"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.processName}
                                onInput={(e) => setEditingInfo({ ...editingInfo, processName: e.detail.value })}
                              />
                            </View>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">一模出:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                type="number"
                                placeholder="个"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.cavityCount}
                                onInput={(e) => setEditingInfo({ ...editingInfo, cavityCount: e.detail.value })}
                              />
                            </View>
                            <Text className="text-gray-500 text-sm ml-1">个</Text>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">装夹时间:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                type="number"
                                placeholder="秒"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.setupTime}
                                onInput={(e) => setEditingInfo({ ...editingInfo, setupTime: e.detail.value })}
                              />
                            </View>
                            <Text className="text-gray-500 text-sm ml-1">秒</Text>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">当班产量:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                type="number"
                                placeholder="件"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.outputQuantity}
                                onInput={(e) => setEditingInfo({ ...editingInfo, outputQuantity: e.detail.value })}
                              />
                            </View>
                            <Text className="text-gray-500 text-sm ml-1">件</Text>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">生产时间:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                type="number"
                                placeholder="秒"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.productionTime}
                                onInput={(e) => setEditingInfo({ ...editingInfo, productionTime: e.detail.value })}
                              />
                            </View>
                            <Text className="text-gray-500 text-sm ml-1">秒</Text>
                          </View>
                          <View className="flex flex-row gap-2 mt-2">
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1"
                              onClick={() => setEditingMachine(null)}
                            >
                              取消
                            </Button>
                            <Button
                              size="sm"
                              className="flex-1 bg-green-500"
                              onClick={() => handleSaveInfo(machine)}
                            >
                              <Save size={14} color="white" className="mr-1" />
                              保存
                            </Button>
                          </View>
                        </View>
                      ) : (
                        <View>
                          {/* 已填写的信息 */}
                          {(machine.currentOperator.partNumber || machine.currentOperator.processName || 
                            machine.currentOperator.outputQuantity) && (
                            <View className="mt-2 space-y-1">
                              {machine.currentOperator.partNumber && (
                                <View className="flex flex-row">
                                  <Text className="text-gray-500 text-xs w-16">料号:</Text>
                                  <Text className="text-gray-200 text-xs">{machine.currentOperator.partNumber}</Text>
                                </View>
                              )}
                              {machine.currentOperator.processName && (
                                <View className="flex flex-row">
                                  <Text className="text-gray-500 text-xs w-16">工序:</Text>
                                  <Text className="text-gray-200 text-xs">{machine.currentOperator.processName}</Text>
                                </View>
                              )}
                              {machine.currentOperator.cavityCount && machine.currentOperator.cavityCount > 1 && (
                                <View className="flex flex-row">
                                  <Text className="text-gray-500 text-xs w-16">一模出:</Text>
                                  <Text className="text-gray-200 text-xs">{machine.currentOperator.cavityCount} 个</Text>
                                </View>
                              )}
                              {machine.currentOperator.setupTime && machine.currentOperator.setupTime > 0 && (
                                <View className="flex flex-row">
                                  <Text className="text-gray-500 text-xs w-16">装夹:</Text>
                                  <Text className="text-gray-200 text-xs">{machine.currentOperator.setupTime} 秒</Text>
                                </View>
                              )}
                              {machine.currentOperator.outputQuantity && machine.currentOperator.outputQuantity > 0 && (
                                <View className="flex flex-row">
                                  <Text className="text-gray-500 text-xs w-16">产量:</Text>
                                  <Text className="text-orange-400 text-xs font-medium">{machine.currentOperator.outputQuantity} 件</Text>
                                </View>
                              )}
                              {machine.currentOperator.productionTime && machine.currentOperator.productionTime > 0 && (
                                <View className="flex flex-row">
                                  <Text className="text-gray-500 text-xs w-16">生产时间:</Text>
                                  <Text className="text-blue-400 text-xs font-medium">{machine.currentOperator.productionTime} 秒</Text>
                                </View>
                              )}
                            </View>
                          )}
                          {isAdmin && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-2 w-full border-gray-300 text-white"
                              onClick={() => handleEditInfo(machine)}
                            >
                              <Pencil size={14} color="#60A5FA" className="mr-1" />
                              填写生产信息
                            </Button>
                          )}
                        </View>
                      )}
                    </View>
                  )}

                  {/* 空闲机器 */}
                  {!machine.currentOperator && (
                    <View className="bg-gray-700 rounded-lg p-3">
                      {editingMachine === machine.id ? (
                        <View className="space-y-2">
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">料号:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                placeholder="请输入料号"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.partNumber}
                                onInput={(e) => setEditingInfo({ ...editingInfo, partNumber: e.detail.value })}
                              />
                            </View>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">工序:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                placeholder="请输入工序"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.processName}
                                onInput={(e) => setEditingInfo({ ...editingInfo, processName: e.detail.value })}
                              />
                            </View>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">一模出:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                type="number"
                                placeholder="个"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.cavityCount}
                                onInput={(e) => setEditingInfo({ ...editingInfo, cavityCount: e.detail.value })}
                              />
                            </View>
                            <Text className="text-gray-500 text-sm ml-1">个</Text>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">装夹时间:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                type="number"
                                placeholder="秒"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.setupTime}
                                onInput={(e) => setEditingInfo({ ...editingInfo, setupTime: e.detail.value })}
                              />
                            </View>
                            <Text className="text-gray-500 text-sm ml-1">秒</Text>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">当班产量:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                type="number"
                                placeholder="件"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.outputQuantity}
                                onInput={(e) => setEditingInfo({ ...editingInfo, outputQuantity: e.detail.value })}
                              />
                            </View>
                            <Text className="text-gray-500 text-sm ml-1">件</Text>
                          </View>
                          <View className="flex flex-row items-center">
                            <Text className="text-gray-300 text-sm w-20">生产时间:</Text>
                            <View className="flex-1 bg-gray-600 rounded px-2 py-1">
                              <Input
                                type="number"
                                placeholder="秒"
                                placeholderClass="text-gray-500"
                                className="text-gray-900"
                                value={editingInfo.productionTime}
                                onInput={(e) => setEditingInfo({ ...editingInfo, productionTime: e.detail.value })}
                              />
                            </View>
                            <Text className="text-gray-500 text-sm ml-1">秒</Text>
                          </View>
                          <View className="flex flex-row gap-2 mt-2">
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1 border-gray-300 text-white"
                              onClick={() => setEditingMachine(null)}
                            >
                              取消
                            </Button>
                            <Button
                              size="sm"
                              className="flex-1 bg-green-500"
                              onClick={() => handleSaveInfo(machine)}
                            >
                              <Save size={14} color="white" className="mr-1" />
                              保存
                            </Button>
                          </View>
                        </View>
                      ) : (
                        <View className="flex flex-row items-center justify-between">
                          <Text className="text-gray-500 text-sm">空闲中</Text>
                          {isAdmin && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-gray-300 text-white"
                              onClick={() => handleEditInfo(machine)}
                            >
                              <Pencil size={14} color="#60A5FA" className="mr-1" />
                              填写生产信息
                            </Button>
                          )}
                        </View>
                      )}
                    </View>
                  )}
                </CardContent>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  )
}
