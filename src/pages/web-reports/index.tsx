import { useState, useRef } from 'react'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
import { WebLayout } from '@/web/layout'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Network } from '@/network'
import { FileDown } from 'lucide-react-taro'

const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const weekAgoStr = () => {
  const d = new Date()
  d.setDate(d.getDate() - 7)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function WebReportsPage() {
  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新
  const silentRef = useRef(false)
  useLiveSync(['orders', 'order_processes', 'attendance_records'], () => { void fetchProduction(); void fetchAttendance(); void fetchMaterial(); void fetchEquipment(); }, { silentRef })

  const [activeTab, setActiveTab] = useState('production')
  const [loading, setLoading] = useState(false)

  const [prodDate, setProdDate] = useState(todayStr)
  const [prodShift, setProdShift] = useState('all')
  const [prodData, setProdData] = useState<Record<string, any>[]>([])

  const [attTeam, setAttTeam] = useState('all')
  const [attStart, setAttStart] = useState(weekAgoStr)
  const [attEnd, setAttEnd] = useState(todayStr)
  const [attData, setAttData] = useState<Record<string, any>[]>([])

  const [matDate, setMatDate] = useState(todayStr)
  const [matData, setMatData] = useState<Record<string, any>[]>([])

  const [eqDate, setEqDate] = useState(todayStr)
  const [eqMachine, setEqMachine] = useState('all')
  const [eqData, setEqData] = useState<Record<string, any>[]>([])

  const fetchProduction = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/reports/production', method: 'POST', data: { date: prodDate, shift: prodShift, dimension: 'order' } })
      setProdData(Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [])
    } catch (err) { console.error('[生产日报] 失败:', err) }
    finally { setLoading(false) }
  }

  const fetchAttendance = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/reports/attendance', method: 'POST', data: { team: attTeam, startDate: attStart, endDate: attEnd } })
      setAttData(Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [])
    } catch (err) { console.error('[考勤报表] 失败:', err) }
    finally { setLoading(false) }
  }

  const fetchMaterial = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/reports/material', method: 'POST', data: { date: matDate } })
      setMatData(Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [])
    } catch (err) { console.error('[物料台账] 失败:', err) }
    finally { setLoading(false) }
  }

  const fetchEquipment = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/reports/equipment', method: 'POST', data: { date: eqDate, machineId: eqMachine === 'all' ? '' : eqMachine } })
      setEqData(Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [])
    } catch (err) { console.error('[设备报表] 失败:', err) }
    finally { setLoading(false) }
  }

  const handleTabChange = (tab: string) => {
    setActiveTab(tab)
    if (tab === 'production') fetchProduction()
    else if (tab === 'attendance') fetchAttendance()
    else if (tab === 'material') fetchMaterial()
    else if (tab === 'equipment') fetchEquipment()
  }

  const handleExport = (type: string) => {
    if (typeof window !== 'undefined') {
      const urlMap: Record<string, string> = {
        production: '/api/reports/export/production',
        attendance: '/api/reports/export/attendance',
        material: '/api/reports/export/material',
        equipment: '/api/reports/export/equipment',
      }
      window.open(urlMap[type] || '', '_blank')
    }
  }

  const renderTable = (columns: { key: string; label: string; width?: string }[], data: Record<string, any>[]) => (
    <Card>
      <CardContent style={{ padding: '0' }}>
        <View style={{ display: 'grid', gridTemplateColumns: columns.map((c) => c.width || '1fr').join(' '), padding: '12px 16px', backgroundColor: '#F6F8FB', borderBottom: '1px solid #E6EAF2', gap: '8px' }}>
          {columns.map((c) => <Text key={c.key} style={{ fontSize: '12px', fontWeight: 600, color: '#637089' }}>{c.label}</Text>)}
        </View>
        {loading ? (
          <View style={{ padding: '40px', textAlign: 'center' }}><Text style={{ fontSize: '13px', color: '#637089' }}>加载中...</Text></View>
        ) : data.length === 0 ? (
          <View style={{ padding: '40px', textAlign: 'center' }}><Text style={{ fontSize: '13px', color: '#637089' }}>暂无数据，请选择条件后查询</Text></View>
        ) : (
          data.map((row, idx) => (
            <View key={idx} style={{ display: 'grid', gridTemplateColumns: columns.map((c) => c.width || '1fr').join(' '), padding: '10px 16px', borderBottom: '1px solid #F0F3F7', gap: '8px', alignItems: 'center' }}>
              {columns.map((c) => <Text key={c.key} style={{ fontSize: '13px', color: '#152033' }} numberOfLines={1}>{row[c.key] != null ? String(row[c.key]) : '-'}</Text>)}
            </View>
          ))
        )}
      </CardContent>
    </Card>
  )

  return (
    <WebLayout title="报表统计">
      <View style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList style={{ marginBottom: '16px' }}>
            <TabsTrigger value="production"><Text style={{ fontSize: '13px' }}>生产日报</Text></TabsTrigger>
            <TabsTrigger value="attendance"><Text style={{ fontSize: '13px' }}>考勤报表</Text></TabsTrigger>
            <TabsTrigger value="material"><Text style={{ fontSize: '13px' }}>物料台账</Text></TabsTrigger>
            <TabsTrigger value="equipment"><Text style={{ fontSize: '13px' }}>设备报表</Text></TabsTrigger>
          </TabsList>

          {/* Production Report */}
          <TabsContent value="production">
            <Card style={{ marginBottom: '16px' }}>
              <CardContent style={{ padding: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                    <Text style={{ fontSize: '13px', color: '#637089' }}>日期</Text>
                    <Input className="bg-transparent" style={{ width: '140px', fontSize: '13px', border: '1px solid #E6EAF2', borderRadius: '8px', padding: '6px 12px' }} value={prodDate} onInput={(e) => setProdDate(e.detail.value)} placeholder="YYYY-MM-DD" />
                  </View>
                  <Select value={prodShift} onValueChange={setProdShift}>
                    <SelectTrigger style={{ width: '100px' }}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部班次</SelectItem>
                      <SelectItem value="day">白班</SelectItem>
                      <SelectItem value="night">夜班</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button onClick={fetchProduction} style={{ height: '36px' }}><Text style={{ color: '#FFFFFF', fontSize: '13px' }}>查询</Text></Button>
                  <View style={{ flex: 1 }} />
                  <Button variant="outline" onClick={() => handleExport('production')} style={{ height: '36px' }}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}><FileDown size={14} color="#637089" /><Text style={{ fontSize: '13px' }}>导出</Text></View>
                  </Button>
                </View>
              </CardContent>
            </Card>
            {renderTable([
              { key: 'order_no', label: '订单号', width: '140px' },
              { key: 'customer_name', label: '客户', width: '100px' },
              { key: 'product_name', label: '产品', width: '100px' },
              { key: 'process_name', label: '工序', width: '80px' },
              { key: 'output_quantity', label: '产出', width: '60px' },
              { key: 'operator_name', label: '操作人', width: '80px' },
              { key: 'machine_name', label: '机台', width: '80px' },
              { key: 'report_date', label: '日期', width: '100px' },
            ], prodData)}
          </TabsContent>

          {/* Attendance Report */}
          <TabsContent value="attendance">
            <Card style={{ marginBottom: '16px' }}>
              <CardContent style={{ padding: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
                  <Select value={attTeam} onValueChange={setAttTeam}>
                    <SelectTrigger style={{ width: '100px' }}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部班组</SelectItem>
                      <SelectItem value="A">A组</SelectItem>
                      <SelectItem value="B">B组</SelectItem>
                      <SelectItem value="C">C组</SelectItem>
                    </SelectContent>
                  </Select>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                    <Text style={{ fontSize: '13px', color: '#637089' }}>从</Text>
                    <Input className="bg-transparent" style={{ width: '130px', fontSize: '13px', border: '1px solid #E6EAF2', borderRadius: '8px', padding: '6px 12px' }} value={attStart} onInput={(e) => setAttStart(e.detail.value)} placeholder="开始日期" />
                    <Text style={{ fontSize: '13px', color: '#637089' }}>至</Text>
                    <Input className="bg-transparent" style={{ width: '130px', fontSize: '13px', border: '1px solid #E6EAF2', borderRadius: '8px', padding: '6px 12px' }} value={attEnd} onInput={(e) => setAttEnd(e.detail.value)} placeholder="结束日期" />
                  </View>
                  <Button onClick={fetchAttendance} style={{ height: '36px' }}><Text style={{ color: '#FFFFFF', fontSize: '13px' }}>查询</Text></Button>
                  <View style={{ flex: 1 }} />
                  <Button variant="outline" onClick={() => handleExport('attendance')} style={{ height: '36px' }}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}><FileDown size={14} color="#637089" /><Text style={{ fontSize: '13px' }}>导出</Text></View>
                  </Button>
                </View>
              </CardContent>
            </Card>
            {renderTable([
              { key: 'employee_name', label: '姓名', width: '80px' },
              { key: 'employee_no', label: '工号', width: '80px' },
              { key: 'team', label: '班组', width: '60px' },
              { key: 'shift', label: '班次', width: '60px' },
              { key: 'work_date', label: '日期', width: '100px' },
              { key: 'clock_in', label: '上班打卡', width: '100px' },
              { key: 'clock_out', label: '下班打卡', width: '100px' },
              { key: 'work_hours', label: '工时', width: '60px' },
            ], attData)}
          </TabsContent>

          {/* Material Report */}
          <TabsContent value="material">
            <Card style={{ marginBottom: '16px' }}>
              <CardContent style={{ padding: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                    <Text style={{ fontSize: '13px', color: '#637089' }}>日期</Text>
                    <Input className="bg-transparent" style={{ width: '140px', fontSize: '13px', border: '1px solid #E6EAF2', borderRadius: '8px', padding: '6px 12px' }} value={matDate} onInput={(e) => setMatDate(e.detail.value)} placeholder="YYYY-MM-DD" />
                  </View>
                  <Button onClick={fetchMaterial} style={{ height: '36px' }}><Text style={{ color: '#FFFFFF', fontSize: '13px' }}>查询</Text></Button>
                  <View style={{ flex: 1 }} />
                  <Button variant="outline" onClick={() => handleExport('material')} style={{ height: '36px' }}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}><FileDown size={14} color="#637089" /><Text style={{ fontSize: '13px' }}>导出</Text></View>
                  </Button>
                </View>
              </CardContent>
            </Card>
            {renderTable([
              { key: 'order_no', label: '订单号', width: '140px' },
              { key: 'part_number', label: '料号', width: '100px' },
              { key: 'material_name', label: '物料名', width: '120px' },
              { key: 'quantity', label: '数量', width: '60px' },
              { key: 'unit', label: '单位', width: '50px' },
              { key: 'status', label: '状态', width: '80px' },
              { key: 'remark', label: '备注', width: '1fr' },
            ], matData)}
          </TabsContent>

          {/* Equipment Report */}
          <TabsContent value="equipment">
            <Card style={{ marginBottom: '16px' }}>
              <CardContent style={{ padding: '16px' }}>
                <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                    <Text style={{ fontSize: '13px', color: '#637089' }}>日期</Text>
                    <Input className="bg-transparent" style={{ width: '140px', fontSize: '13px', border: '1px solid #E6EAF2', borderRadius: '8px', padding: '6px 12px' }} value={eqDate} onInput={(e) => setEqDate(e.detail.value)} placeholder="YYYY-MM-DD" />
                  </View>
                  <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px' }}>
                    <Text style={{ fontSize: '13px', color: '#637089' }}>机台</Text>
                    <Input className="bg-transparent" style={{ width: '100px', fontSize: '13px', border: '1px solid #E6EAF2', borderRadius: '8px', padding: '6px 12px' }} value={eqMachine} onInput={(e) => setEqMachine(e.detail.value)} placeholder="机台ID" />
                  </View>
                  <Button onClick={fetchEquipment} style={{ height: '36px' }}><Text style={{ color: '#FFFFFF', fontSize: '13px' }}>查询</Text></Button>
                  <View style={{ flex: 1 }} />
                  <Button variant="outline" onClick={() => handleExport('equipment')} style={{ height: '36px' }}>
                    <View style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '4px' }}><FileDown size={14} color="#637089" /><Text style={{ fontSize: '13px' }}>导出</Text></View>
                  </Button>
                </View>
              </CardContent>
            </Card>
            {renderTable([
              { key: 'machine_name', label: '机台名', width: '100px' },
              { key: 'machine_no', label: '机台号', width: '80px' },
              { key: 'run_hours', label: '运行时长', width: '80px' },
              { key: 'idle_hours', label: '空闲时长', width: '80px' },
              { key: 'maintenance_hours', label: '维护时长', width: '80px' },
              { key: 'utilization', label: '利用率', width: '60px' },
              { key: 'status', label: '状态', width: '80px' },
              { key: 'remark', label: '备注', width: '1fr' },
            ], eqData)}
          </TabsContent>
        </Tabs>
      </View>
    </WebLayout>
  )
}
