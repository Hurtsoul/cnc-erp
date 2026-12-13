import { useState } from 'react'
import { View, Text, Image } from '@tarojs/components'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { formatBeijingDate } from '@/utils/date'
import { Ellipsis, ChevronDown, ChevronUp, Package, CircleCheck, Clock, Circle, TriangleAlert, Play, FileText } from 'lucide-react-taro'
import type { Order, Process } from './types'

interface OrderCardProps {
  order: Order
  selected?: boolean
  batchMode?: boolean
  highlighted?: boolean
  onClick?: () => void
  onLongPress?: () => void
  onToggleSelect?: () => void
  onMoreClick?: () => void
  onProcessAction?: (process: Process, action: string) => void
  onArriveConfirm?: (orderId: number) => void
  /** 零件缩略图 */
  thumbnail?: string
}

const STATUS_COLORS: Record<string, string> = {
  pending: '#2F6BFF',
  producing: '#8B5CF6',
  completed: '#16A37B',
  overdue: '#EF4444',
}

const STATUS_LABELS: Record<string, string> = {
  pending: '待处理',
  producing: '生产中',
  completed: '已完成',
  overdue: '已逾期',
}

const STATUS_BADGE_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  pending: 'default',
  producing: 'secondary',
  completed: 'default',
  overdue: 'destructive',
}

const PRIORITY_LABELS: Record<number, string> = {
  0: 'P0',
  1: 'P1',
  2: 'P2',
  3: 'P3',
}

const PRIORITY_STYLES: Record<string, { backgroundColor: string; color: string }> = {
  P0: { backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#EF4444' },
  P1: { backgroundColor: 'rgba(249, 115, 22, 0.1)', color: '#F97316' },
  P2: { backgroundColor: 'rgba(59, 130, 246, 0.1)', color: '#3B82F6' },
  P3: { backgroundColor: 'rgba(107, 114, 128, 0.1)', color: '#6B7280' },
}

const PROCESS_STATUS_CONFIG: Record<string, { icon: any; color: string; bgColor: string; label: string }> = {
  completed: { icon: CircleCheck, color: '#16A37B', bgColor: 'rgba(22, 163, 123, 0.1)', label: '已完成' },
  producing: { icon: Play, color: '#8B5CF6', bgColor: 'rgba(139, 92, 246, 0.1)', label: '进行中' },
  pending: { icon: Circle, color: '#94A3B8', bgColor: 'rgba(148, 163, 184, 0.1)', label: '待处理' },
  paused: { icon: Clock, color: '#F59E0B', bgColor: 'rgba(245, 158, 11, 0.1)', label: '已暂停' },
  exception: { icon: TriangleAlert, color: '#EF4444', bgColor: 'rgba(239, 68, 68, 0.1)', label: '异常' },
}

const MATERIAL_STATUS_LABELS: Record<string, { label: string; color: string; bgColor: string }> = {
  pending_arrival: { label: '未到料', color: '#94A3B8', bgColor: 'rgba(148, 163, 184, 0.1)' },
  arrived: { label: '物料已到', color: '#16A37B', bgColor: 'rgba(22, 163, 123, 0.1)' },
  in_production: { label: '生产中', color: '#8B5CF6', bgColor: 'rgba(139, 92, 246, 0.1)' },
  completed: { label: '已完成', color: '#6B7280', bgColor: 'rgba(107, 114, 128, 0.1)' },
}

export function OrderCard({ 
  order, 
  selected = false, 
  batchMode = false, 
  highlighted = false,
  onClick, 
  onLongPress, 
  onToggleSelect,
  onMoreClick,
  onProcessAction,
  onArriveConfirm,
  thumbnail
}: OrderCardProps) {
  const [expanded, setExpanded] = useState(false)

  // Calculate progress from processes
  // 进度条反映“已启动工序占比”（producing/completed），填产（producing）即刻推进进度；
  // completed 数量仍用于细分统计展示。
  const processes = order.processes || []
  const totalProcesses = processes.length
  const completedProcesses = processes.filter(p => p.status === 'completed').length
  const activeProcesses = processes.filter(p => p.status === 'producing' || p.status === 'completed').length
  const progress = totalProcesses > 0 ? (activeProcesses / totalProcesses) * 100 : 0

  const status = order.status === 'overdue' ? 'overdue' : order.status
  const borderColor = STATUS_COLORS[status] || STATUS_COLORS.pending
  const priorityLabel = PRIORITY_LABELS[order.priority] || 'P3'
  const materialStatus = order.material_status || 'pending_arrival'
  const materialInfo = MATERIAL_STATUS_LABELS[materialStatus] || MATERIAL_STATUS_LABELS.pending_arrival

  const handleLongPress = (e: any) => {
    e.stopPropagation()
    onLongPress?.()
  }

  const handleMoreClick = (e: any) => {
    e.stopPropagation()
    onMoreClick?.()
  }

  const handleExpandToggle = (e: any) => {
    e.stopPropagation()
    setExpanded(!expanded)
  }

  const handleProcessAction = (e: any, process: Process, action: string) => {
    e.stopPropagation()
    onProcessAction?.(process, action)
  }

  const handleArriveConfirm = (e: any) => {
    e.stopPropagation()
    onArriveConfirm?.(order.id)
  }

  const handleCardClick = () => {
    if (batchMode) {
      onToggleSelect?.()
      return
    }
    onClick?.()
  }

  return (
    <View
      className={`flex flex-col bg-surface rounded-xl shadow-card cursor-pointer transition-all active:scale-98 overflow-hidden ${batchMode ? 'flex-row items-stretch' : ''} ${selected ? 'ring-2 ring-primary' : ''} ${highlighted ? 'ring-2 ring-primary animate-pulse' : ''}`}
      style={{ borderLeft: `4px solid ${borderColor}` }}
      onClick={handleCardClick}
      onLongPress={handleLongPress}
    >
      {batchMode && (
        <View className="flex items-center justify-center w-11 flex-shrink-0 pl-3 pr-1" onClick={(e) => { e.stopPropagation(); onToggleSelect?.() }}>
          <Checkbox checked={selected} onCheckedChange={() => onToggleSelect?.()} />
        </View>
      )}
      <View className="flex-1 p-4 overflow-hidden" style={{ minWidth: 0 }}>
        {/* 顶部：订单号 + 状态 + 更多按钮 */}
        <View className="flex items-center mb-3" style={{ gap: '10px' }}>
          {/* 料号缩略图（左上角） */}
          {thumbnail ? (
            <Image
              src={thumbnail}
              mode="aspectFill"
              style={{ width: '52px', height: '52px', borderRadius: '8px', flexShrink: 0, border: '1px solid #E6EAF2', backgroundColor: '#F6F8FB' }}
            />
          ) : (
            <View
              className="flex items-center justify-center"
              style={{ width: '52px', height: '52px', borderRadius: '8px', flexShrink: 0, backgroundColor: '#F6F8FB', border: '1px solid #E6EAF2' }}
            >
              <Package size={20} color="#B0B8C6" />
            </View>
          )}
          <Text className="text-lg font-semibold text-on-surface truncate" style={{ flex: 1, minWidth: 0 }}>
            {order.order_no}
          </Text>
          <View className="flex items-center flex-shrink-0" style={{ gap: '8px' }}>
            <Badge variant={STATUS_BADGE_VARIANT[status]} className="text-sm px-2 py-1 flex-shrink-0">
              {STATUS_LABELS[status]}
            </Badge>
            {!batchMode && onMoreClick && (
              <View onClick={handleMoreClick} className="flex-shrink-0" style={{ padding: '8px' }}>
                <Ellipsis size={20} color="#94A3B8" />
              </View>
            )}
          </View>
        </View>

        {/* 中部：料号 + 客户 + 数量 + 优先级 */}
        <View className="flex items-center mb-3" style={{ gap: '8px', flexWrap: 'wrap' }}>
          {order.part_number ? (
            <Text className="text-base text-on-surface-variant truncate" style={{ maxWidth: '40%' }}>{order.part_number}</Text>
          ) : null}
          {order.customer_name ? (
            <Text className="text-base text-on-surface-variant truncate" style={{ maxWidth: '35%' }}>{order.customer_name}</Text>
          ) : null}
          <Text className="text-base text-on-surface-variant flex-shrink-0">{order.quantity}件</Text>
          <View className="flex-shrink-0" style={{ backgroundColor: PRIORITY_STYLES[priorityLabel]?.backgroundColor || PRIORITY_STYLES.P3.backgroundColor, borderRadius: '4px', paddingLeft: '8px', paddingRight: '8px', paddingTop: '2px', paddingBottom: '2px' }}>
            <Text style={{ fontSize: '14px', fontWeight: 500, color: PRIORITY_STYLES[priorityLabel]?.color || PRIORITY_STYLES.P3.color }}>{priorityLabel}</Text>
          </View>
        </View>

        {/* 材料 / 调机员 */}
        {(order.material || order.setter_name) && (
          <View className="flex items-center mb-3" style={{ gap: '6px', flexWrap: 'wrap' }}>
            {order.material ? (
              <View style={{ backgroundColor: 'rgba(107, 114, 128, 0.08)', borderRadius: '4px', paddingLeft: '6px', paddingRight: '6px', paddingTop: '2px', paddingBottom: '2px' }}>
                <Text className="text-sm text-on-surface-variant">材料 {order.material}</Text>
              </View>
            ) : null}
            {order.setter_name ? (
              <View style={{ backgroundColor: 'rgba(47, 107, 255, 0.08)', borderRadius: '4px', paddingLeft: '6px', paddingRight: '6px', paddingTop: '2px', paddingBottom: '2px' }}>
                <Text className="text-sm" style={{ color: '#2F6BFF' }}>调机 {order.setter_name}</Text>
              </View>
            ) : null}
          </View>
        )}

        {/* 底部：进度条 + 交期 */}
        <View className="flex items-center" style={{ gap: '10px' }}>
          <View className="flex-1" style={{ minWidth: 0 }}>
            <Progress value={progress} className="h-2" />
          </View>
          <Text className="text-base text-on-surface-variant flex-shrink-0">
            {completedProcesses}/{totalProcesses}
          </Text>
          <Text className={`text-sm flex-shrink-0 ${order.status === 'overdue' ? 'text-error font-medium' : 'text-on-surface-variant'}`}>
            交期 {order.deadline ? formatBeijingDate(order.deadline) : '-'}
          </Text>
        </View>

        {/* 物料跟踪码 + 物料状态 */}
        <View className="flex items-center mt-3" style={{ gap: '8px' }}>
          {order.tracking_no ? (
            <View className="flex items-center flex-1" style={{ gap: '6px', backgroundColor: 'rgba(47, 107, 255, 0.05)', borderRadius: '6px', padding: '6px 10px' }}>
              <Package size={14} color="#2F6BFF" />
              <Text className="text-sm font-mono text-primary" style={{ fontFamily: 'monospace' }}>
                {order.tracking_no}
              </Text>
            </View>
          ) : (
            <View className="flex-1">
              <Button 
                size="sm" 
                variant="outline" 
                onClick={handleArriveConfirm}
                className="text-sm h-7"
              >
                确认到料
              </Button>
            </View>
          )}
          <View 
            className="flex items-center flex-shrink-0" 
            style={{ 
              backgroundColor: materialInfo.bgColor, 
              borderRadius: '4px', 
              padding: '4px 8px',
              gap: '4px'
            }}
          >
            <View style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: materialInfo.color }} />
            <Text style={{ fontSize: '14px', color: materialInfo.color, fontWeight: 500 }}>
              {materialInfo.label}
            </Text>
          </View>
        </View>

        {/* 展开/折叠按钮 */}
        {!batchMode && (
        <View 
          className="flex items-center justify-center mt-3" 
          onClick={handleExpandToggle}
          style={{ padding: '8px', cursor: 'pointer' }}
        >
          <Text className="text-base text-on-surface-variant mr-2">
            {expanded ? '收起工序' : '查看工序流程'}
          </Text>
          {expanded ? <ChevronUp size={16} color="#94A3B8" /> : <ChevronDown size={16} color="#94A3B8" />}
        </View>
        )}

        {/* 展开态：工序流程时间线 */}
        {expanded && !batchMode && (
          <View className="mt-2 pt-3" style={{ borderTop: '1px solid rgba(148, 163, 184, 0.2)' }}>
            {/* 进度条 */}
            {processes.length > 0 && (
              <View className="mb-4 p-3" style={{ backgroundColor: 'rgba(148, 163, 184, 0.05)', borderRadius: '8px' }}>
                <View className="flex items-center justify-between mb-2">
                  <Text className="text-sm font-medium text-on-surface">工序进度</Text>
                  <Text className="text-sm font-semibold text-primary">
                    {activeProcesses}/{processes.length} 已启动
                    {completedProcesses > 0 ? `（已完成 ${completedProcesses}）` : ''}
                  </Text>
                </View>
                <View className="w-full" style={{ height: '6px', backgroundColor: 'rgba(148, 163, 184, 0.2)', borderRadius: '3px', overflow: 'hidden' }}>
                  <View 
                    style={{ 
                      width: `${processes.length > 0 ? (activeProcesses / processes.length) * 100 : 0}%`, 
                      height: '100%', 
                      backgroundColor: activeProcesses === processes.length ? '#16A37B' : '#2F6BFF',
                      borderRadius: '3px',
                      transition: 'width 0.3s ease'
                    }} 
                  />
                </View>
              </View>
            )}

            {processes.length === 0 ? (
              <View className="flex items-center justify-center py-4">
                <Text className="text-base text-on-surface-variant">暂无工序信息</Text>
              </View>
            ) : (
              <View className="flex flex-col" style={{ gap: '0' }}>
                {processes.map((process, index) => (
                  <ProcessTimelineItem 
                    key={process.id} 
                    process={process} 
                    isLast={index === processes.length - 1}
                    onAction={handleProcessAction}
                  />
                ))}
              </View>
            )}

            {/* 跟踪码详情区域 */}
            {order.tracking_no && (
              <View className="mt-4 p-3" style={{ backgroundColor: 'rgba(47, 107, 255, 0.03)', borderRadius: '8px' }}>
                <View className="flex items-center mb-2" style={{ gap: '6px' }}>
                  <Package size={14} color="#2F6BFF" />
                  <Text className="text-sm font-medium text-on-surface">物料跟踪信息</Text>
                </View>
                <View className="flex items-center" style={{ gap: '12px' }}>
                  <Text className="text-base font-mono text-primary" style={{ fontFamily: 'monospace' }}>
                    {order.tracking_no}
                  </Text>
                  <View 
                    className="flex items-center" 
                    style={{ 
                      backgroundColor: materialInfo.bgColor, 
                      borderRadius: '4px', 
                      padding: '2px 8px',
                      gap: '4px'
                    }}
                  >
                    <View style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: materialInfo.color }} />
                    <Text style={{ fontSize: '14px', color: materialInfo.color }}>
                      {materialInfo.label}
                    </Text>
                  </View>
                </View>
                {order.arrival_date && (
                  <Text className="text-base text-on-surface-variant mt-1 block">
                    到料时间：{order.arrival_date}
                  </Text>
                )}
              </View>
            )}
          </View>
        )}
      </View>
    </View>
  )
}

// 工序时间线节点组件
interface ProcessTimelineItemProps {
  process: Process
  isLast: boolean
  onAction: (e: any, process: Process, action: string) => void
}

function ProcessTimelineItem({ process, isLast, onAction }: ProcessTimelineItemProps) {
  const config = PROCESS_STATUS_CONFIG[process.status] || PROCESS_STATUS_CONFIG.pending
  const IconComponent = config.icon

  const formatTime = (timeStr?: string) => {
    if (!timeStr) return ''
    const date = new Date(timeStr)
    return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }

  // 计算工序耗时
  const calculateDuration = () => {
    if (!process.start_time) return null
    
    const start = new Date(process.start_time).getTime()
    const end = process.end_time ? new Date(process.end_time).getTime() : Date.now()
    const durationMs = end - start
    
    if (durationMs < 0) return null
    
    const hours = Math.floor(durationMs / (1000 * 60 * 60))
    const minutes = Math.floor((durationMs % (1000 * 60 * 60)) / (1000 * 60))
    
    if (hours > 0) {
      return `${hours}h ${minutes}m`
    }
    return `${minutes}m`
  }

  const duration = calculateDuration()
  const isRunning = process.status === 'in_progress' && process.start_time && !process.end_time

  return (
    <View className="flex" style={{ minHeight: '72px' }}>
      {/* 左侧时间线 */}
      <View className="flex flex-col items-center" style={{ width: '32px', flexShrink: 0 }}>
        {/* 状态图标 */}
        <View 
          className="flex items-center justify-center" 
          style={{ 
            width: '24px', 
            height: '24px', 
            borderRadius: '50%', 
            backgroundColor: config.bgColor,
            flexShrink: 0
          }}
        >
          <IconComponent size={14} color={config.color} />
        </View>
        {/* 连接线 */}
        {!isLast && (
          <View 
            className="flex-1" 
            style={{ 
              width: '2px', 
              backgroundColor: process.status === 'completed' ? '#16A37B' : 'rgba(148, 163, 184, 0.3)',
              marginTop: '4px',
              marginBottom: '4px'
            }} 
          />
        )}
      </View>

      {/* 右侧内容 */}
      <View className="flex-1 pb-4" style={{ minWidth: 0, paddingLeft: '8px' }}>
        <View className="flex items-center mb-1" style={{ gap: '8px' }}>
          <Text className="text-base font-medium text-on-surface">
            {process.process_name}
          </Text>
          <Text style={{ fontSize: '14px', color: config.color, fontWeight: 500 }}>
            {config.label}
          </Text>
        </View>

        {/* 操作人和设备 */}
        {(process.operator_name || process.machine_id) && (
          <Text className="text-base text-on-surface-variant block mb-1">
            {[process.operator_name, process.machine_id ? `设备-${process.machine_id}` : ''].filter(Boolean).join(' · ')}
          </Text>
        )}

        {/* 产出信息 */}
        {process.output_quantity > 0 && (
          <Text className="text-base text-on-surface-variant block mb-1">
            产出: {process.output_quantity}
            {process.exception_quantity ? ` / 不良: ${process.exception_quantity}` : ''}
          </Text>
        )}

        {/* 时间 - 手机端友好的紧凑显示 */}
        {(process.start_time || process.end_time) && (
          <View className="flex items-center mt-1 flex-wrap" style={{ gap: '4px' }}>
            <View
              style={{
                backgroundColor: process.end_time ? 'rgba(22, 163, 123, 0.08)' : 'rgba(47, 107, 255, 0.08)',
                borderRadius: '4px',
                padding: '2px 6px'
              }}
            >
              <Text
                style={{
                  fontSize: '14px',
                  color: process.end_time ? '#16A37B' : '#2F6BFF',
                  fontWeight: 500
                }}
              >
                {process.end_time ? formatTime(process.end_time) : formatTime(process.start_time)}
              </Text>
            </View>
            <Text style={{ fontSize: '14px', color: '#94A3B8' }}>
              {process.end_time ? '完成' : '开始'}
            </Text>
            {/* 耗时统计 */}
            {duration && (
              <View
                style={{
                  backgroundColor: isRunning ? 'rgba(245, 158, 11, 0.08)' : 'rgba(148, 163, 184, 0.08)',
                  borderRadius: '4px',
                  padding: '2px 6px'
                }}
              >
                <Text
                  style={{
                    fontSize: '14px',
                    color: isRunning ? '#F59E0B' : '#64748B',
                    fontWeight: 500
                  }}
                >
                  {isRunning ? '进行中 ' : ''}{duration}
                </Text>
              </View>
            )}
          </View>
        )}

        {/* 异常备注 */}
        {process.exception_note && (
          <View className="flex items-center mt-1" style={{ gap: '4px' }}>
            <TriangleAlert size={12} color="#EF4444" />
            <Text className="text-sm text-error">{process.exception_note}</Text>
          </View>
        )}

        {/* 操作按钮 */}
        {(process.status === 'pending' || process.status === 'producing') && (
          <View className="flex items-center mt-2" style={{ gap: '8px' }}>
            {process.status === 'pending' && (
              <Button 
                size="sm" 
                variant="outline" 
                onClick={(e) => onAction(e, process, 'start')}
                className="text-sm h-6 px-2"
              >
                <Play size={12} color="#8B5CF6" className="mr-1" />
                开始
              </Button>
            )}
            {process.status === 'producing' && (
              <>
                <Button 
                  size="sm" 
                  variant="outline" 
                  onClick={(e) => onAction(e, process, 'output')}
                  className="text-sm h-6 px-2"
                >
                  <FileText size={12} color="#2F6BFF" className="mr-1" />
                  记录产出
                </Button>
                <Button 
                  size="sm" 
                  variant="default" 
                  onClick={(e) => onAction(e, process, 'complete')}
                  className="text-sm h-6 px-2"
                >
                  <CircleCheck size={12} color="#16A37B" className="mr-1" />
                  完成
                </Button>
              </>
            )}
            <Button 
              size="sm" 
              variant="destructive" 
              onClick={(e) => onAction(e, process, 'exception')}
              className="text-sm h-6 px-2"
            >
              <TriangleAlert size={12} color="#EF4444" className="mr-1" />
              异常
            </Button>
          </View>
        )}
      </View>
    </View>
  )
}
