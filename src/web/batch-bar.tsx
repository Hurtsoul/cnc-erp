import type { ReactNode } from 'react'
import { View, Text } from '@tarojs/components'
import { Button } from '@/components/ui/button'
import { X } from 'lucide-react-taro'

interface BatchBarProps {
  selectedCount: number
  total: number
  busy?: boolean
  onSelectAll: () => void
  onExit: () => void
  children?: ReactNode
}

/**
 * Web 后台通用批量操作条：进入批量模式后固定在页面底部，
 * 左侧展示已选数量，中间放各页面自己的批量修改控件，右侧退出。
 */
export function BatchBar({ selectedCount, total, busy, onSelectAll, onExit, children }: BatchBarProps) {
  const allSelected = total > 0 && selectedCount === total
  return (
    <View
      style={{
        position: 'fixed',
        left: 220,
        right: 0,
        bottom: 0,
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '8px',
        padding: '10px 20px',
        backgroundColor: '#FFFFFF',
        borderTop: '1px solid #E6EAF2',
        boxShadow: '0 -4px 16px rgba(15, 36, 68, 0.06)',
        zIndex: 100,
        opacity: busy ? 0.9 : 1,
      }}
    >
      <Text style={{ fontSize: '13px', fontWeight: 600, color: '#1B2437' }}>
        已选 {selectedCount} / {total}
      </Text>
      <Button variant="outline" size="sm" onClick={onSelectAll} style={{ height: '28px' }}>
        <Text style={{ fontSize: '12px' }}>{allSelected ? '清空选择' : '全选'}</Text>
      </Button>
      {children}
      <View style={{ flex: 1 }} />
      <Button variant="outline" size="sm" onClick={onExit} style={{ height: '28px', padding: '0 8px' }}>
        <X size={12} color="#637089" />
      </Button>
    </View>
  )
}
