import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { ChevronRight } from 'lucide-react-taro'

/** 主干链路：订单 → 排程 → 工艺 → 外发 → 包装 → 出货 → 开票 → 对账 → 留痕 */
export const CHAIN_STAGES: Array<{ key: string; label: string; path: string }> = [
  { key: 'orders', label: '订单', path: '/pages/web-orders/index' },
  { key: 'schedule', label: '排程', path: '/pages/web-schedule/index' },
  { key: 'process', label: '工艺', path: '/pages/web-process/index' },
  { key: 'outsource', label: '外发', path: '/pages/web-outsource/index' },
  { key: 'delivery', label: '包装发货', path: '/pages/web-deliveries/index' },
  { key: 'shipment', label: '出货', path: '/pages/web-shipments/index' },
  { key: 'invoice', label: '开票回款', path: '/pages/web-invoices/index' },
  { key: 'stock', label: '客户在库对账', path: '/pages/web-customer-stock/index' },
  { key: 'audit', label: '操作留痕', path: '/pages/web-audit-logs/index' },
]

interface ProcessLinkBarProps {
  activePath?: string
}

/** 页面顶部主干链路导航条：一眼看到上下游，随时跳转，避免环节断链 */
export function ProcessLinkBar({ activePath }: ProcessLinkBarProps) {
  return (
    <View
      style={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        gap: '2px',
        flexWrap: 'wrap',
        padding: '8px 20px',
        backgroundColor: '#FFFFFF',
        borderBottom: '1px solid #E6EAF2',
      }}
    >
      <Text style={{ fontSize: '11px', color: '#9AA7BC', marginRight: '6px' }}>生产链路</Text>
      {CHAIN_STAGES.map((stage, index) => {
        const isActive = activePath === stage.path
        return (
          <View key={stage.key} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
            <View
              onClick={() => {
                if (isActive) return
                Taro.redirectTo({ url: stage.path })
              }}
              style={{
                padding: '3px 9px',
                borderRadius: '999px',
                cursor: isActive ? 'default' : 'pointer',
                backgroundColor: isActive ? '#E8F0FF' : 'transparent',
                border: isActive ? '1px solid #C9DBFF' : '1px solid transparent',
              }}
            >
              <Text
                style={{
                  fontSize: '12px',
                  color: isActive ? '#2F6BFF' : '#637089',
                  fontWeight: isActive ? 600 : 400,
                }}
              >
                {stage.label}
              </Text>
            </View>
            {index < CHAIN_STAGES.length - 1 ? <ChevronRight size={12} color="#C7D0DE" /> : null}
          </View>
        )
      })}
    </View>
  )
}
