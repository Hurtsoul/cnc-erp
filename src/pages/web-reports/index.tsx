import { WebLayout } from '@/web/layout'
import { useState, useRef } from 'react'
import { useDidShow } from '@tarojs/taro'
import { useLiveSync } from '@/hooks/use-live-sync'
import { View, Text } from '@tarojs/components'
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

export function WebReportsContent() {
  // 多端近实时同步：其他端（小程序/同事）改动后自动静默刷新
  const silentRef = useRef(false)
  useLiveSync(['orders', 'order_processes', 'attendance_records'], () => { void fetchProduction(); void fetchAttendance(); void fetchMaterial(); void fetchEquipment(); }, { silentRef })

  const [activeTab, setActiveTab] = useState('production')
  const [loading, setLoading] = useState(false)

  const [prodDate, setProdDate] = useState(todayStr)
  const [prodShift, setProdShift] = useState('all')
  const [prodData, setProdData] = useState<Record<string, any>[]>([])
  const [prodSummary, setProdSummary] = useState({ totalOutput: 0, activeMachines: 0, totalMachines: 0, employeeCount: 0, recordCount: 0, startupRate: 0 })

  const [attTeam, setAttTeam] = useState('全部班组')
  const [attStart, setAttStart] = useState(weekAgoStr)
  const [attEnd, setAttEnd] = useState(todayStr)
  const [attData, setAttData] = useState<Record<string, any>[]>([])
  const [attSummary, setAttSummary] = useState({ expectedDays: 0, actualDays: 0, attendanceRate: 0, actualEmployees: 0, currentWorkingEmployees: 0, currentTotalHours: 0, lateCount: 0, overtimeHours: 0 })

  const [matDate, setMatDate] = useState(todayStr)
  const [matData, setMatData] = useState<Record<string, any>[]>([])
  const [matSummary, setMatSummary] = useState({ totalRecords: 0, totalOutput: 0, uniqueOrders: 0, uniqueParts: 0 })

  const [eqDate, setEqDate] = useState(todayStr)
  const [eqMachine, setEqMachine] = useState('')
  const [eqData, setEqData] = useState<Record<string, any>[]>([])
  const [eqSummary, setEqSummary] = useState({ totalEquipment: 0, runningEquipment: 0, setupEquipment: 0, stoppedEquipment: 0, runningRate: 0, totalRecords: 0 })

  const fetchProduction = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/reports/production', method: 'POST', data: { date: prodDate, shift: prodShift, dimension: 'order' } })
      // 接口结构：{ stats, trendData, employeeOutput, partNumberStats, machineOperations, ganttData }
      const payload = res.data?.data ?? res.data ?? {}
      const machineOps: Record<string, any>[] = Array.isArray(payload.machineOperations) ? payload.machineOperations : []
      const summary: Record<string, any> = payload.stats || {}
      setProdSummary({
        totalOutput: summary.totalOutput ?? 0,
        activeMachines: summary.activeMachines ?? 0,
        totalMachines: summary.totalMachines ?? 0,
        employeeCount: summary.employeeCount ?? 0,
        recordCount: summary.recordCount ?? machineOps.length,
        startupRate: summary.startupRate ?? 0,
      })
      setProdData(
        machineOps.map((m) => ({
          machine_no: m.machineNo || m.machineName || '-',
          order_no: m.orderNo || m.order_no || '-',
          process_name: m.processName || m.process_name || '-',
          operator_name: m.employeeName || m.operatorName || '-',
          status_text: m.status === 'active' || m.status === '运行中' ? '运行中' : (m.status || '-'),
          start_time: m.startTime || '-',
          end_time: m.endTime || '-',
          hours: m.hours ?? '-',
        })),
      )
    } catch (err) { console.error('[生产日报] 失败:', err) }
    finally { setLoading(false) }
  }

  const fetchAttendance = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({
        url: '/api/reports/attendance',
        method: 'POST',
        data: { team: attTeam, startDate: attStart, endDate: attEnd },
      })
      // 接口结构：{ summary: {...}, employees: [{ name, employeeNo, team, shift, expectedDays, actualDays, attendanceRate, totalHours, lateCount }] }
      const payload = res.data?.data ?? res.data ?? {}
      const list: Record<string, any>[] = Array.isArray(payload.employees) ? payload.employees : []
      const s: Record<string, any> = payload.summary || {}
      setAttSummary({
        expectedDays: s.expectedDays ?? 0,
        actualDays: s.actualDays ?? 0,
        attendanceRate: s.attendanceRate ?? (s.expectedDays ? Math.round(((s.actualDays || 0) / s.expectedDays) * 100) : 0),
        actualEmployees: s.actualEmployees ?? list.length,
        currentWorkingEmployees: s.currentWorkingEmployees ?? 0,
        currentTotalHours: s.currentTotalHours ?? 0,
        lateCount: s.lateCount ?? 0,
        overtimeHours: s.overtimeHours ?? 0,
      })
      setAttData(
        list.map((e) => ({
          employee_name: e.name ?? e.employeeName ?? '-',
          employee_no: e.employeeNo ?? e.employee_no ?? '-',
          team_text: e.team ? (String(e.team).includes('组') ? e.team : `${e.team}组`) : '-',
          shift_text: e.shift === 'night' ? '夜班' : '白班',
          expected_days: e.expectedDays ?? 0,
          actual_days: e.actualDays ?? 0,
          attendance_rate: `${e.attendanceRate ?? 0}%`,
          late_count: e.lateCount ?? 0,
          total_hours: e.totalHours ?? 0,
        })),
      )
    } catch (err) { console.error('[考勤报表] 失败:', err) }
    finally { setLoading(false) }
  }

  const fetchMaterial = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/reports/material', method: 'POST', data: { date: matDate } })
      // 接口结构：{ records: [{ orderNo, partNumber, processName, outputQuantity, plannedQuantity, cavityCount, machineNo, operatorName, startTime, status }], summary }
      const payload = res.data?.data ?? res.data ?? {}
      const list: Record<string, any>[] = Array.isArray(payload.records) ? payload.records : []
      const s: Record<string, any> = payload.summary || {}
      setMatSummary({
        totalRecords: s.totalRecords ?? list.length,
        totalOutput: s.totalOutput ?? 0,
        uniqueOrders: s.uniqueOrders ?? 0,
        uniqueParts: s.uniqueParts ?? 0,
      })
      setMatData(
        list.map((m) => {
          const output = (m.outputQuantity || 0) * (m.cavityCount || 1)
          const statusMap: Record<string, string> = { active: '运行中', setup: '调机中', stopped: '停机', completed: '已完成', idle: '待机' }
          const rawStatus = String(m.status ?? '')
          return {
            order_no: m.orderNo ?? '-',
            part_number: m.partNumber || '-',
            process_name: m.processName || '-',
            machine_no: m.machineNo ?? '-',
            operator_name: m.operatorName ?? '-',
            output,
            progress: m.plannedQuantity > 0 ? `${Math.round((output / m.plannedQuantity) * 100)}%` : '-',
            start_time: m.startTime ?? '-',
            status: statusMap[rawStatus] || rawStatus || '-',
          }
        }),
      )
    } catch (err) { console.error('[物料台账] 失败:', err) }
    finally { setLoading(false) }
  }

  const fetchEquipment = async () => {
    if (!silentRef.current) setLoading(true)
    try {
      const res = await Network.request({ url: '/api/reports/equipment', method: 'POST', data: { date: eqDate, machineId: eqMachine } })
      // 接口结构：{ summary: {...}, records: [{ machineNo, machineName, operatorName, teamName, shiftName, partNumber, outputQuantity, workHours, status, startTime, endTime }] }
      const payload = res.data?.data ?? res.data ?? {}
      const list: Record<string, any>[] = Array.isArray(payload.records) ? payload.records : []
      const s: Record<string, any> = payload.summary || {}
      setEqSummary({
        totalEquipment: s.totalEquipment ?? 0,
        runningEquipment: s.runningEquipment ?? 0,
        setupEquipment: s.setupEquipment ?? 0,
        stoppedEquipment: s.stoppedEquipment ?? 0,
        runningRate: s.runningRate ?? 0,
        totalRecords: s.totalRecords ?? list.length,
      })
      setEqData(
        list.map((r) => ({
          machine_no: r.machineNo ?? '-',
          machine_name: r.machineName ?? '-',
          operator_name: r.operatorName ?? '-',
          team_text: r.teamName ?? r.team ?? '-',
          shift_text: r.shiftName ?? (r.shift === 'night' ? '夜班' : '白班'),
          part_number: r.partNumber || '-',
          process_name: r.processName || '-',
          output: r.outputQuantity ?? 0,
          work_hours: r.workHours ?? 0,
          status: r.status ?? r.machineStatus ?? '-',
          start_time: r.startTime ?? '-',
          end_time: r.endTime ?? '-',
        })),
      )
    } catch (err) { console.error('[设备报表] 失败:', err) }
    finally { setLoading(false) }
  }

  // 首次进入（PC 端直接打开/刷新）立即加载默认 tab 数据
  useDidShow(() => {
    void fetchProduction()
  })

  const handleTabChange = (tab: string) => {
    setActiveTab(tab)
    if (tab === 'production') fetchProduction()
    else if (tab === 'attendance') fetchAttendance()
    else if (tab === 'material') fetchMaterial()
    else if (tab === 'equipment') fetchEquipment()
  }

  const handleExport = (type: string) => {
    if (typeof window === 'undefined') return
    const query = (params: Record<string, string>) =>
      Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
        .join('&')
    const urlMap: Record<string, string> = {
      production: `/api/reports/export/production?${query({ date: prodDate, shift: prodShift })}`,
      attendance: `/api/reports/export/attendance?${query({ team: attTeam, startDate: attStart, endDate: attEnd })}`,
      material: `/api/reports/export/material?${query({ date: matDate })}`,
      equipment: `/api/reports/export/equipment?${query({ date: eqDate, machineId: eqMachine })}`,
    }
    const url = urlMap[type]
    if (url) window.open(url, '_blank')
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
    <>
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
            <View style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '12px', marginBottom: '16px' }}>
              {[
                { label: '总产出', value: prodSummary.totalOutput },
                { label: '开机设备', value: `${prodSummary.activeMachines}/${prodSummary.totalMachines}` },
                { label: '设备利用率', value: `${prodSummary.startupRate}%` },
                { label: '在岗人数', value: prodSummary.employeeCount },
                { label: '作业记录', value: prodSummary.recordCount },
              ].map((m) => (
                <Card key={m.label}>
                  <CardContent style={{ padding: '14px 16px' }}>
                    <Text style={{ fontSize: '12px', color: '#637089' }}>{m.label}</Text>
                    <Text style={{ display: 'block', fontSize: '20px', fontWeight: 700, color: '#152033', marginTop: '4px' }}>{m.value}</Text>
                  </CardContent>
                </Card>
              ))}
            </View>
            {renderTable([
              { key: 'machine_no', label: '机台', width: '120px' },
              { key: 'order_no', label: '订单号', width: '150px' },
              { key: 'process_name', label: '工序', width: '100px' },
              { key: 'operator_name', label: '操作人', width: '90px' },
              { key: 'status_text', label: '状态', width: '80px' },
              { key: 'start_time', label: '开始时间', width: '150px' },
              { key: 'end_time', label: '结束时间', width: '150px' },
              { key: 'hours', label: '工时', width: '70px' },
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
                      <SelectItem value="全部班组">全部班组</SelectItem>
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
            <View style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '12px', marginBottom: '16px' }}>
              {[
                { label: '应出勤人天', value: attSummary.expectedDays },
                { label: '实际出勤人天', value: attSummary.actualDays },
                { label: '出勤率', value: `${attSummary.attendanceRate}%` },
                { label: '出勤人数', value: attSummary.actualEmployees },
                { label: '在岗人数', value: attSummary.currentWorkingEmployees },
                { label: '累计工时', value: `${attSummary.currentTotalHours}h` },
              ].map((m) => (
                <Card key={m.label}>
                  <CardContent style={{ padding: '14px 16px' }}>
                    <Text style={{ fontSize: '12px', color: '#637089' }}>{m.label}</Text>
                    <Text style={{ display: 'block', fontSize: '20px', fontWeight: 700, color: '#152033', marginTop: '4px' }}>{m.value}</Text>
                  </CardContent>
                </Card>
              ))}
            </View>
            {renderTable([
              { key: 'employee_name', label: '姓名', width: '80px' },
              { key: 'employee_no', label: '工号', width: '70px' },
              { key: 'team_text', label: '班组', width: '60px' },
              { key: 'shift_text', label: '班次', width: '60px' },
              { key: 'expected_days', label: '应出勤', width: '70px' },
              { key: 'actual_days', label: '实际出勤', width: '70px' },
              { key: 'attendance_rate', label: '出勤率', width: '60px' },
              { key: 'late_count', label: '迟到', width: '50px' },
              { key: 'total_hours', label: '工时', width: '1fr' },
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
            <View style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '16px' }}>
              {[
                { label: '作业记录', value: matSummary.totalRecords },
                { label: '总产出', value: matSummary.totalOutput },
                { label: '涉及订单', value: matSummary.uniqueOrders },
                { label: '涉及料号', value: matSummary.uniqueParts },
              ].map((m) => (
                <Card key={m.label}>
                  <CardContent style={{ padding: '14px 16px' }}>
                    <Text style={{ fontSize: '12px', color: '#637089' }}>{m.label}</Text>
                    <Text style={{ display: 'block', fontSize: '20px', fontWeight: 700, color: '#152033', marginTop: '4px' }}>{m.value}</Text>
                  </CardContent>
                </Card>
              ))}
            </View>
            {renderTable([
              { key: 'order_no', label: '订单号', width: '150px' },
              { key: 'part_number', label: '料号', width: '110px' },
              { key: 'process_name', label: '工序', width: '90px' },
              { key: 'machine_no', label: '机台', width: '90px' },
              { key: 'operator_name', label: '操作人', width: '80px' },
              { key: 'output', label: '产出', width: '60px' },
              { key: 'progress', label: '订单进度', width: '80px' },
              { key: 'start_time', label: '开始时间', width: '150px' },
              { key: 'status', label: '状态', width: '1fr' },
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
            <View style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '12px', marginBottom: '16px' }}>
              {[
                { label: '设备总数', value: eqSummary.totalEquipment },
                { label: '运行中', value: eqSummary.runningEquipment },
                { label: '待机/调机', value: eqSummary.setupEquipment },
                { label: '开机率', value: `${eqSummary.runningRate}%` },
                { label: '作业记录', value: eqSummary.totalRecords },
              ].map((m) => (
                <Card key={m.label}>
                  <CardContent style={{ padding: '14px 16px' }}>
                    <Text style={{ fontSize: '12px', color: '#637089' }}>{m.label}</Text>
                    <Text style={{ display: 'block', fontSize: '20px', fontWeight: 700, color: '#152033', marginTop: '4px' }}>{m.value}</Text>
                  </CardContent>
                </Card>
              ))}
            </View>
            {renderTable([
              { key: 'machine_no', label: '机台号', width: '90px' },
              { key: 'machine_name', label: '机台名', width: '120px' },
              { key: 'operator_name', label: '操作人', width: '80px' },
              { key: 'team_text', label: '班组', width: '70px' },
              { key: 'shift_text', label: '班次', width: '60px' },
              { key: 'part_number', label: '料号', width: '100px' },
              { key: 'output', label: '产出', width: '60px' },
              { key: 'work_hours', label: '工时', width: '60px' },
              { key: 'status', label: '状态', width: '80px' },
              { key: 'start_time', label: '开始时间', width: '150px' },
              { key: 'end_time', label: '结束时间', width: '1fr' },
            ], eqData)}
          </TabsContent>
        </Tabs>
      </View>
    </>
  )
}

// 默认导出：带 WebLayout 的完整页面
export default function WebReportsPage() {
  return (
    <WebLayout>
      <WebReportsContent />
    </WebLayout>
  )
}
