import { useCallback, useEffect, useState } from 'react'
import { View, Text } from '@tarojs/components'
import { Network } from '@/network'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import Taro from '@tarojs/taro'
import { OrderStatusManager } from '@/web/order-status/order-status-manager'
import { Package, Truck, FileText, Wallet, RefreshCw } from 'lucide-react-taro'

/** 闭环工序链（与订单状态机一一对应） */
const FLOW_STEPS: { key: string; label: string }[] = [
  { key: 'pending', label: '待排产' },
  { key: 'producing', label: '生产中' },
  { key: 'to_outsource', label: '待外发' },
  { key: 'partial_stock', label: '部分入库' },
  { key: 'outsourced', label: '外发中' },
  { key: 'to_pack', label: '待包装' },
  { key: 'shipped', label: '已发货' },
  { key: 'invoiced', label: '已开票' },
  { key: 'paid', label: '已回款' },
]

interface OrderFlowPanelProps {
  orderId: number
  orderNo: string
  currentStatus: string
  partId?: string
  quantity?: number
  totalAmount?: number
  onChanged?: () => void
}

interface FlowRecord {
  id: number
  status?: string
  created_at?: string
  [key: string]: any
}

const STATUS_LABEL: Record<string, string> = {
  pending: '待处理',
  sent: '已发出',
  processing: '处理中',
  done: '已完成',
  returned: '已返回',
  shipped: '已发货',
  delivered: '已送达',
  issued: '已开票',
  received: '已收款',
  paid: '已回款',
}

export function OrderFlowPanel({ orderId, orderNo, currentStatus, partId, quantity, totalAmount, onChanged }: OrderFlowPanelProps) {
  const [outsources, setOutsources] = useState<FlowRecord[]>([])
  const [deliveries, setDeliveries] = useState<FlowRecord[]>([])
  const [invoices, setInvoices] = useState<FlowRecord[]>([])
  const [cost, setCost] = useState<any>(null)
  const [loading, setLoading] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [outsourceRes, deliveryRes, invoiceRes] = await Promise.all([
        Network.request({ url: `/api/outsource-orders?order_id=${orderId}`, method: 'GET' }),
        Network.request({ url: `/api/deliveries?order_id=${orderId}`, method: 'GET' }),
        Network.request({ url: `/api/invoices?order_id=${orderId}`, method: 'GET' }),
      ])
      setOutsources((outsourceRes.data?.data || []) as FlowRecord[])
      setDeliveries((deliveryRes.data?.data || []) as FlowRecord[])
      setInvoices((invoiceRes.data?.data || []) as FlowRecord[])

      if (partId) {
        const costRes = await Network.request({ url: `/api/part-costs/${partId}`, method: 'GET' })
        setCost(costRes.data?.data || null)
      } else {
        setCost(null)
      }
    } catch (err) {
      console.error('[订单闭环] 加载失败:', err)
    } finally {
      setLoading(false)
    }
  }, [orderId, partId])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleStatusChange = () => {
    loadAll()
    onChanged?.()
  }

  /** 由订单直接生成下游单据，避免同一批数据反复手工录入 */
  const quickCreate = async (kind: 'outsource' | 'delivery' | 'invoice') => {
    try {
      if (kind === 'outsource') {
        if (!partId) {
          Taro.showToast({ title: '该订单未绑定零件号', icon: 'none' })
          return
        }
        await Network.request({
          url: '/api/outsource-orders',
          method: 'POST',
          data: {
            order_id: orderId,
            part_id: partId,
            status: 'pending',
            quantity: quantity ?? 0,
            remark: `由订单 ${orderNo} 自动生成`,
          },
        })
      } else if (kind === 'delivery') {
        await Network.request({
          url: '/api/deliveries',
          method: 'POST',
          data: {
            order_id: orderId,
            delivery_no: `DN-${orderNo}`,
            status: 'to_pack',
            remark: `由订单 ${orderNo} 自动生成`,
          },
        })
      } else {
        await Network.request({
          url: '/api/invoices',
          method: 'POST',
          data: {
            order_id: orderId,
            invoice_no: `INV-${orderNo}`,
            invoice_amount: totalAmount ?? 0,
            status: 'unpaid',
            remark: `由订单 ${orderNo} 自动生成`,
          },
        })
      }
      Taro.showToast({ title: '已生成单据', icon: 'success' })
      loadAll()
      onChanged?.()
    } catch (err) {
      console.error('[订单闭环] 自动生成失败:', err)
      Taro.showToast({ title: '生成失败，请重试', icon: 'none' })
    }
  }

  const gotoPage = (path: string) => {
    Taro.navigateTo({ url: path })
  }

  const currentIndex = FLOW_STEPS.findIndex((step) => step.key === currentStatus)

  const renderRecordList = (records: FlowRecord[], emptyText: string, renderLine: (r: FlowRecord) => string) => {
    if (records.length === 0) {
      return <Text style={{ fontSize: '12px', color: '#8A93A6' }}>{emptyText}</Text>
    }
    return (
      <View style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {records.map((record) => (
          <View
            key={record.id}
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 10px',
              borderRadius: '8px',
              backgroundColor: '#F6F8FB',
              border: '1px solid #E6EAF2',
            }}
          >
            <Text style={{ fontSize: '12px', color: '#152033' }}>{renderLine(record)}</Text>
            <Badge variant="outline">
              <Text style={{ fontSize: '11px', color: '#637089' }}>
                {STATUS_LABEL[record.status || ''] || record.status || '-'}
              </Text>
            </Badge>
          </View>
        ))}
      </View>
    )
  }

  return (
    <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* 流程进度 */}
      <View
        style={{
          padding: '16px',
          borderRadius: '12px',
          backgroundColor: '#FFFFFF',
          border: '1px solid #E6EAF2',
        }}
      >
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
          <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>闭环流程进度</Text>
          <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }} onClick={loadAll}>
            <RefreshCw size={14} color="#637089" />
            <Text style={{ fontSize: '12px', color: '#637089' }}>{loading ? '刷新中' : '刷新'}</Text>
          </View>
        </View>
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
          {FLOW_STEPS.map((step, index) => {
            const done = currentIndex >= 0 && index <= currentIndex
            const active = index === currentIndex
            return (
              <View
                key={step.key}
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  backgroundColor: active ? '#152033' : done ? '#E8F5F0' : '#F2F4F8',
                }}
              >
                <Text style={{ fontSize: '12px', color: active ? '#FFFFFF' : done ? '#16A37B' : '#8A93A6' }}>
                  {step.label}
                </Text>
              </View>
            )
          })}
        </View>
        {currentIndex < 0 ? (
          <Text style={{ fontSize: '12px', color: '#EF4444', marginTop: '10px' }}>
            当前状态为异常状态（{STATUS_LABEL[currentStatus] || currentStatus}），可用下方按钮恢复或重新推进
          </Text>
        ) : null}
      </View>

      {/* 状态推进与留痕 */}
      <View
        style={{
          padding: '16px',
          borderRadius: '12px',
          backgroundColor: '#FFFFFF',
          border: '1px solid #E6EAF2',
        }}
      >
        <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>状态推进与操作留痕</Text>
        <View style={{ height: '12px' }} />
        <OrderStatusManager
          orderId={orderId}
          orderNo={orderNo}
          currentStatus={currentStatus}
          onStatusChange={handleStatusChange}
        />
      </View>

      {/* 外发 */}
      <View style={{ padding: '16px', borderRadius: '12px', backgroundColor: '#FFFFFF', border: '1px solid #E6EAF2' }}>
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
          <Package size={16} color="#8B5CF6" />
          <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>外发加工</Text>
          <Text style={{ fontSize: '12px', color: '#8A93A6' }}>共 {outsources.length} 单</Text>
          <View style={{ marginLeft: 'auto', display: 'flex', flexDirection: 'row', gap: '6px' }}>
            {outsources.length === 0 ? (
              <Button size="sm" onClick={() => quickCreate('outsource')}>
                <Text style={{ fontSize: '12px' }}>一键生成外发单</Text>
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => gotoPage('/pages/web-outsource/index')}>
              <Text style={{ fontSize: '12px' }}>去登记</Text>
            </Button>
          </View>
        </View>
        {renderRecordList(
          outsources,
          '暂无外发记录，可在「外发管理」中为订单创建外发单（支持并行多单）',
          (record) =>
            `${record.process_name || record.process_routes?.process_name || '工序'} · ${
              record.supplier_name || record.suppliers?.name || '供应商待定'
            } · 数量 ${record.quantity ?? '-'}`
        )}
      </View>

      {/* 包装发货 */}
      <View style={{ padding: '16px', borderRadius: '12px', backgroundColor: '#FFFFFF', border: '1px solid #E6EAF2' }}>
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
          <Truck size={16} color="#F97316" />
          <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>包装发货</Text>
          <Text style={{ fontSize: '12px', color: '#8A93A6' }}>共 {deliveries.length} 单</Text>
          <View style={{ marginLeft: 'auto', display: 'flex', flexDirection: 'row', gap: '6px' }}>
            {deliveries.length === 0 ? (
              <Button size="sm" onClick={() => quickCreate('delivery')}>
                <Text style={{ fontSize: '12px' }}>一键生成发货单</Text>
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => gotoPage('/pages/web-deliveries/index')}>
              <Text style={{ fontSize: '12px' }}>去登记</Text>
            </Button>
          </View>
        </View>
        {renderRecordList(
          deliveries,
          '暂无发货记录，可在「包装发货」中登记',
          (record) => `${record.delivery_no || '发货单'} · ${record.tracking_no || '物流单号待填'}`
        )}
      </View>

      {/* 开票回款 */}
      <View style={{ padding: '16px', borderRadius: '12px', backgroundColor: '#FFFFFF', border: '1px solid #E6EAF2' }}>
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
          <FileText size={16} color="#0EA5E9" />
          <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>开票与回款</Text>
          <Text style={{ fontSize: '12px', color: '#8A93A6' }}>共 {invoices.length} 张</Text>
          <View style={{ marginLeft: 'auto', display: 'flex', flexDirection: 'row', gap: '6px' }}>
            {invoices.length === 0 ? (
              <Button size="sm" onClick={() => quickCreate('invoice')}>
                <Text style={{ fontSize: '12px' }}>一键生成开票单</Text>
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => gotoPage('/pages/web-invoices/index')}>
              <Text style={{ fontSize: '12px' }}>去登记</Text>
            </Button>
          </View>
        </View>
        {renderRecordList(
          invoices,
          '暂无开票记录，可在「开票回款」中登记',
          (record) => `${record.invoice_no || '发票'} · 金额 ¥${record.amount ?? 0}`
        )}
      </View>

      {/* 成本归集 */}
      <View style={{ padding: '16px', borderRadius: '12px', backgroundColor: '#FFFFFF', border: '1px solid #E6EAF2' }}>
        <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
          <Wallet size={16} color="#16A37B" />
          <Text style={{ fontSize: '14px', fontWeight: 600, color: '#152033' }}>成本归集</Text>
          <Text style={{ fontSize: '12px', color: '#8A93A6' }}>{partId ? `零件 ${partId}` : '未绑定零件号'}</Text>
          <View style={{ marginLeft: 'auto' }}>
            <Button size="sm" variant="outline" onClick={() => gotoPage('/pages/web-part-costs/index')}>
              <Text style={{ fontSize: '12px' }}>去录入</Text>
            </Button>
          </View>
        </View>
        {!partId ? (
          <Text style={{ fontSize: '12px', color: '#8A93A6' }}>订单未填写零件号，无法关联成本台账</Text>
        ) : !cost ? (
          <Text style={{ fontSize: '12px', color: '#8A93A6' }}>暂无成本记录，可在「成本归集」中录入</Text>
        ) : (
          <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: '10px' }}>
            {[
              ['材料', cost.material_cost],
              ['加工', cost.post_cost],
              ['外发', cost.outsource_cost],
              ['人工', cost.labor_cost],
              ['运营', cost.operation_cost],
              ['运输', cost.transport_cost],
              ['报废回收', cost.scrap_recover],
              ['合计', cost.total_cost],
            ].map(([label, value]) => (
              <View key={String(label)} style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#F6F8FB' }}>
                <Text style={{ fontSize: '11px', color: '#8A93A6' }}>{label}</Text>
                <Text style={{ fontSize: '13px', fontWeight: 600, color: '#152033' }}> ¥{Number(value ?? 0).toFixed(2)}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  )
}
