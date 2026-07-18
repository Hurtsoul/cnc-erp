import { View, Text, Picker } from '@tarojs/components';
import { useState, useEffect, useCallback } from 'react';
import Taro from '@tarojs/taro';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, Package, Calendar, Hash, Trash2, Upload, Download, Wrench, Check, Clock, Play, ChevronDown, ChevronUp, Search, Pencil, FileDown, TrendingUp, ShoppingCart, CircleAlert, FileText, Timer, CalendarClock } from 'lucide-react-taro';
import { Network } from '@/network';
import { formatDate } from '@/utils/time';

interface Order {
  id: number;
  order_no: string;
  customer_name: string;
  product_name: string;
  part_number: string;
  quantity: number;
  completed_quantity: number;
  priority: number;
  deadline: string;
  arrival_date: string;
  status: string;
  created_at: string;
  description?: string;
}

interface OrderOverview {
  today: {
    orderCount: number;
    quantity: number;
    completed: number;
    completionRate: number;
  };
  yesterday: {
    orderCount: number;
    quantity: number;
    completed: number;
    completionRate: number;
  };
  total: {
    orderCount: number;
    quantity: number;
    completed: number;
    completionRate: number;
  };
}

interface PendingTasks {
  pending: number;
  producing: number;
  completed: number;
}

interface TrendData {
  date: string;
  orderCount: number;
  quantity: number;
  completed: number;
}

interface DeadlineOrder {
  id: number;
  order_no: string;
  customer_name: string;
  product_name: string;
  quantity: number;
  completed_quantity: number;
  priority: number;
  status: string;
  deadline: string;
  created_at: string;
}

interface DeadlineOverview {
  overdue: {
    count: number;
    orders: DeadlineOrder[];
  };
  todayDue: {
    count: number;
    orders: DeadlineOrder[];
  };
  upcoming7Days: {
    count: number;
    orders: DeadlineOrder[];
  };
}

interface Process {
  id: number;
  order_id: number;
  process_name: string;
  sequence: number;
  status: string;
  machine_id?: number;
  employee_id?: number;
  output_quantity: number;
  cavity_count: number;
  start_time?: string;
  end_time?: string;
  notes?: string;
  machine?: { id: number; name: string; status: string };
  employee?: { id: number; name: string; employee_no: string };
}

interface ProductionRecord {
  id: number;
  machine_id: number;
  machineNo: string;
  employee_id: number;
  employeeName: string;
  employeeNo: string;
  part_number: string;
  process_name: string;
  output_quantity: number;
  start_time: string;
  end_time: string;
  status: string;
  created_at: string;
}

const OrdersPage = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDialog, setShowDialog] = useState(false);
  const [showProductionDialog, setShowProductionDialog] = useState(false);
  const [showProcessDialog, setShowProcessDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [currentOrder, setCurrentOrder] = useState<Order | null>(null);
  const [productionRecords, setProductionRecords] = useState<ProductionRecord[]>([]);
  const [processes, setProcesses] = useState<Process[]>([]);
  const [canManage, setCanManage] = useState(false); // 管理员或已授权用户
  
  // 概览数据
  const [overview, setOverview] = useState<OrderOverview | null>(null);
  const [pendingTasks, setPendingTasks] = useState<PendingTasks | null>(null);
  const [trendData, setTrendData] = useState<TrendData[]>([]);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [deadlineOverview, setDeadlineOverview] = useState<DeadlineOverview | null>(null);
  const [showOverview, setShowOverview] = useState(true);
  
  // 文本导入状态
  const [showTextImportDialog, setShowTextImportDialog] = useState(false);
  const [importText, setImportText] = useState('');
  
  // ===== 搜索筛选状态 - 正确方式：state 立即更新，不防抖本地显示 =====
  const [searchKeyword, setSearchKeyword] = useState('');
  const [filterPartNumber, setFilterPartNumber] = useState('');
  const [filterCustomerName, setFilterCustomerName] = useState('');
  const [filterPriority, setFilterPriority] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  
  // ===== 表单状态 - 直接 state，立即更新 =====
  const [formData, setFormData] = useState({
    order_no: '',
    customer_name: '',
    product_name: '',
    part_number: '',
    quantity: 100,
    priority: 3,
    deadline: '',
  });
  
  const [editFormData, setEditFormData] = useState({
    order_no: '',
    customer_name: '',
    product_name: '',
    part_number: '',
    quantity: 100,
    priority: 3,
    deadline: '',
    description: '',
  });
  
  // 新增工序名称 - 直接 state
  const [newProcessName, setNewProcessName] = useState('');
  
  // ===== 表单字段更新函数 - 立即更新，不防抖 =====
  const updateFormField = useCallback((key: string, value: string | number) => {
    setFormData(prev => ({ ...prev, [key]: value }));
  }, []);
  
  const updateEditFormField = useCallback((key: string, value: string | number) => {
    setEditFormData(prev => ({ ...prev, [key]: value }));
  }, []);

  // 初始化权限
  useEffect(() => {
    const initAuth = async () => {
      let userInfo = Taro.getStorageSync('userInfo');
      console.log('[订单页面] 本地用户信息:', userInfo);
      
      // 如果没有用户信息，跳转登录
      if (!userInfo?.id) {
        console.log('[订单页面] 无用户信息，跳转登录');
        Taro.redirectTo({ url: '/pages/login/index' });
        return;
      }
      
      try {
        const res = await Network.request({
          url: `/api/auth/check-manage-permission?employee_id=${userInfo.id}`
        });
        console.log('[订单页面] 权限刷新结果:', res.data);
        if (res.data?.data) {
          const { canManage: canManageRes, role, can_manage } = res.data.data;
          userInfo = { 
            ...userInfo, 
            role: role || 'employee',
            can_manage: can_manage || canManageRes || false
          };
          Taro.setStorageSync('userInfo', userInfo);
        }
      } catch (error) {
        console.error('[订单页面] 获取权限失败:', error);
      }
      
      // 管理员或有管理权限的用户都可以操作
      const hasManagePermission = userInfo?.role === 'admin' || userInfo?.can_manage === true;
      console.log('[订单页面] 最终权限判断:', { role: userInfo?.role, can_manage: userInfo?.can_manage, hasManagePermission });
      setCanManage(hasManagePermission);
      fetchOverview();
      fetchOrders();
    };
    
    initAuth();
  }, []);

  // 获取订单概览数据
  const fetchOverview = async () => {
    try {
      const res = await Network.request({
        url: '/api/orders/overview',
        method: 'GET',
      });
      console.log('订单概览数据:', res.data);
      if (res.data?.data) {
        setOverview(res.data.data.overview);
        setPendingTasks(res.data.data.pendingTasks);
        setTrendData(res.data.data.trend);
        setRecentOrders(res.data.data.recentOrders);
        setDeadlineOverview(res.data.data.deadlineOverview);
      }
    } catch (error) {
      console.error('获取概览数据失败:', error);
    }
  };

  const fetchOrders = async () => {
    try {
      setLoading(true);
      const res = await Network.request({
        url: '/api/orders',
        method: 'GET',
      });
      console.log('订单列表:', res.data);
      if (res.data?.data) {
        // 过滤掉已完成的订单，只显示进行中的订单
        const activeOrders = res.data.data.filter((order: Order) => order.status !== 'completed');
        setOrders(activeOrders);
      }
    } catch (error) {
      console.error('获取订单失败:', error);
    } finally {
      setLoading(false);
    }
  };

  // 搜索筛选订单
  const handleSearch = async () => {
    try {
      setLoading(true);
      
      // 构建查询参数
      const params = new URLSearchParams();
      if (searchKeyword) params.append('keyword', searchKeyword);
      if (filterPartNumber) params.append('part_number', filterPartNumber);
      if (filterCustomerName) params.append('customer_name', filterCustomerName);
      if (filterPriority) params.append('priority', filterPriority.toString());
      params.append('status', 'pending,in_progress');
      
      const res = await Network.request({
        url: `/api/orders/search?${params.toString()}`,
        method: 'GET',
      });
      console.log('搜索结果:', res.data);
      if (res.data?.data) {
        setOrders(res.data.data);
      } else if (Array.isArray(res.data)) {
        setOrders(res.data);
      }
    } catch (error) {
      console.error('搜索订单失败:', error);
      Taro.showToast({ title: '搜索失败', icon: 'none' });
    } finally {
      setLoading(false);
    }
  };

  // 清除筛选
  const handleClearFilters = () => {
    setSearchKeyword('');
    setFilterPartNumber('');
    setFilterCustomerName('');
    setFilterPriority(null);
    setShowFilters(false);
    fetchOrders();
  };

  // 导出订单
  const handleExportOrders = async () => {
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB;
    
    if (isH5) {
      // H5端直接使用window.open下载
      // 域名有效性检查：必须是真正的域名格式，不能是 AppID
      const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
      const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
      window.open(`${baseUrl}/api/orders/export`, '_blank');
      return;
    }
    
    try {
      Taro.showLoading({ title: '导出中...' });
      
      const res = await Network.downloadFile({
        url: '/api/orders/export',
      });
      
      Taro.hideLoading();
      
      if (res.statusCode === 200 && res.tempFilePath) {
        await Taro.openDocument({
          filePath: res.tempFilePath,
          fileType: 'xlsx',
          showMenu: true,
        });
        Taro.showToast({ title: '导出成功', icon: 'success' });
      } else {
        Taro.showToast({ title: '导出失败', icon: 'none' });
      }
    } catch (error) {
      Taro.hideLoading();
      console.error('导出订单失败:', error);
      Taro.showToast({ title: '导出失败', icon: 'none' });
    }
  };

  // 编辑订单
  const handleEditOrder = (order: Order) => {
    setCurrentOrder(order);
    setEditFormData({
      order_no: order.order_no,
      customer_name: order.customer_name,
      product_name: order.product_name || '',
      part_number: order.part_number || '',
      quantity: order.quantity,
      priority: order.priority,
      deadline: order.deadline ? order.deadline.split('T')[0] : '',
      description: order.description || '',
    });
    setShowEditDialog(true);
  };

  const handleUpdateOrder = async () => {
    if (!currentOrder) return;
    if (!editFormData.order_no || !editFormData.customer_name || !editFormData.part_number) {
      Taro.showToast({ title: '请填写订单号、客户名称和料号', icon: 'none' });
      return;
    }
    
    const userInfo = Taro.getStorageSync('userInfo');
    console.log('[订单编辑] userInfo:', userInfo);
    console.log('[订单编辑] editFormData:', editFormData);
    
    try {
      const requestData = {
        ...editFormData,
        operator_id: userInfo?.id,
      };
      console.log('[订单编辑] 请求数据:', requestData);
      
      const res = await Network.request({
        url: `/api/orders/${currentOrder.id}`,
        method: 'PUT',
        data: requestData,
      });
      
      console.log('[订单编辑] 响应:', res.data);
      
      if (res.data?.code === 200) {
        Taro.showToast({ title: '修改成功', icon: 'success' });
        setShowEditDialog(false);
        setCurrentOrder(null);
        fetchOrders();
      } else {
        Taro.showToast({ title: res.data?.msg || '修改失败', icon: 'none' });
      }
    } catch (error) {
      console.error('修改订单失败:', error);
      const errorMsg = error instanceof Error ? error.message : '修改失败';
      Taro.showToast({ title: errorMsg, icon: 'none' });
    }
  };

  const handleCreateOrder = async () => {
    if (!formData.order_no || !formData.customer_name || !formData.part_number) {
      Taro.showToast({ title: '请填写订单号、客户名称和料号', icon: 'none' });
      return;
    }

    try {
      // 到货日期自动使用当前系统时间
      const now = new Date();
      const arrivalDate = now.toISOString().split('T')[0];
      
      const res = await Network.request({
        url: '/api/orders',
        method: 'POST',
        data: {
          order_no: formData.order_no,
          customer_name: formData.customer_name,
          product_name: formData.product_name,
          part_number: formData.part_number,
          quantity: formData.quantity,
          priority: formData.priority,
          deadline: formData.deadline,
          arrival_date: arrivalDate,
        },
      });
      console.log('创建订单:', res.data);
      
      // 检查 HTTP 状态码
      if (res.statusCode === 400) {
        const errorMsg = (res.data as any)?.message || '创建失败';
        Taro.showToast({ title: errorMsg, icon: 'none', duration: 3000 });
        return;
      }
      
      if (res.statusCode !== 200) {
        Taro.showToast({ title: '创建失败，请稍后重试', icon: 'none' });
        return;
      }
      
      if ((res.data as any)?.code === 200) {
        Taro.showToast({ title: '创建成功', icon: 'success' });
        setShowDialog(false);
        resetForm();
        fetchOrders();
      }
    } catch (error: any) {
      console.error('创建订单失败:', error);
      const errorMsg = error?.message || '创建失败';
      Taro.showToast({ title: errorMsg, icon: 'none', duration: 3000 });
    }
  };

  const handleViewProduction = async (order: Order) => {
    setCurrentOrder(order);
    try {
      const res = await Network.request({
        url: `/api/orders/${order.id}/production-records`,
        method: 'GET',
      });
      console.log('生产记录:', res.data);
      const data = res.data?.data || [];
      setProductionRecords(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('获取生产记录失败:', error);
      setProductionRecords([]);
    }
    setShowProductionDialog(true);
  };

  // 工序管理
  const handleManageProcesses = async (order: Order) => {
    setCurrentOrder(order);
    await fetchProcesses(order.id);
    setShowProcessDialog(true);
  };

  const fetchProcesses = async (orderId: number) => {
    try {
      const res = await Network.request({
        url: `/api/processes/order/${orderId}`,
        method: 'GET',
      });
      console.log('工序列表:', res.data);
      if (res.data) {
        // 兼容两种返回格式：直接数组或 { code, msg, data }
        const processesData = Array.isArray(res.data) ? res.data : (res.data as any).data || [];
        setProcesses(processesData as Process[]);
      }
    } catch (error) {
      console.error('获取工序失败:', error);
      setProcesses([]);
    }
  };

  const handleAddProcess = async () => {
    if (!newProcessName.trim() || !currentOrder) {
      Taro.showToast({ title: '请输入工序名称', icon: 'none' });
      return;
    }
    try {
      await Network.request({
        url: `/api/processes/order/${currentOrder.id}`,
        method: 'POST',
        data: { process_name: newProcessName.trim() },
      });
      Taro.showToast({ title: '添加成功', icon: 'success' });
      setNewProcessName('');
      fetchProcesses(currentOrder.id);
    } catch (error) {
      Taro.showToast({ title: '添加失败', icon: 'none' });
    }
  };

  const handleDeleteProcess = async (processId: number) => {
    const result = await Taro.showModal({
      title: '确认删除',
      content: '确定要删除这个工序吗？',
    });
    if (result.confirm && currentOrder) {
      try {
        await Network.request({
          url: `/api/processes/${processId}`,
          method: 'DELETE',
        });
        Taro.showToast({ title: '删除成功', icon: 'success' });
        fetchProcesses(currentOrder.id);
      } catch (error) {
        Taro.showToast({ title: '删除失败', icon: 'none' });
      }
    }
  };

  const handleCompleteProcess = async (processId: number, outputQuantity: number) => {
    try {
      await Network.request({
        url: `/api/processes/${processId}/complete`,
        method: 'POST',
        data: { outputQuantity },
      });
      Taro.showToast({ title: '工序已完成', icon: 'success' });
      if (currentOrder) {
        fetchProcesses(currentOrder.id);
        fetchOrders(); // 刷新订单列表以更新进度
      }
    } catch (error) {
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  const getProcessStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return { text: '待生产', variant: 'secondary' as const, icon: Clock };
      case 'producing':
        return { text: '生产中', variant: 'default' as const, icon: Play };
      case 'completed':
        return { text: '已完成', variant: 'outline' as const, icon: Check };
      default:
        return { text: status, variant: 'secondary' as const, icon: Clock };
    }
  };

  const handleDeleteOrder = async (orderId: number) => {
    const result = await Taro.showModal({
      title: '确认删除',
      content: '确定要删除这个订单吗？',
    });
    if (result.confirm) {
      try {
        await Network.request({
          url: `/api/orders/${orderId}`,
          method: 'DELETE',
        });
        Taro.showToast({ title: '删除成功', icon: 'success' });
        fetchOrders();
      } catch (error) {
        Taro.showToast({ title: '删除失败', icon: 'none' });
      }
    }
  };

  const resetForm = () => {
    setFormData({
      order_no: '',
      customer_name: '',
      product_name: '',
      part_number: '',
      quantity: 100,
      priority: 3,
      deadline: '',
    });
    setCurrentOrder(null);
  };

  // 完成订单
  const handleCompleteOrder = async (orderId: number) => {
    const result = await Taro.showModal({
      title: '确认完成',
      content: '确定要将此订单标记为完成吗？完成后订单将自动隐藏。',
    });
    if (result.confirm) {
      try {
        await Network.request({
          url: `/api/orders/${orderId}/status`,
          method: 'PATCH',
          data: { status: 'completed' },
        });
        Taro.showToast({ title: '订单已完成', icon: 'success' });
        fetchOrders();
      } catch (error) {
        console.error('完成订单失败:', error);
        Taro.showToast({ title: '操作失败', icon: 'none' });
      }
    }
  };

  const getPriorityBadge = (priority: number) => {
    if (priority >= 4) return { variant: 'destructive' as const, text: '紧急' };
    if (priority === 3) return { variant: 'default' as const, text: '高' };
    if (priority === 2) return { variant: 'secondary' as const, text: '中' };
    return { variant: 'outline' as const, text: '低' };
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending': return { variant: 'secondary' as const, text: '待开始' };
      case 'approved': return { variant: 'default' as const, text: '已审批' };
      case 'producing': return { variant: 'default' as const, text: '生产中' };
      case 'in_progress': return { variant: 'default' as const, text: '进行中' };
      case 'completed': return { variant: 'outline' as const, text: '已完成' };
      case 'paused': return { variant: 'secondary' as const, text: '已暂停' };
      case 'cancelled': return { variant: 'destructive' as const, text: '已取消' };
      default: return { variant: 'outline' as const, text: status };
    }
  };

  // 导入订单
  const handleImportOrders = async () => {
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB;
    
    if (isH5) {
      // H5端使用隐藏的file input
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.xlsx,.xls';
      input.onchange = async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        
        Taro.showLoading({ title: '导入中...' });
        
        try {
          const uploadFormData = new FormData();
          uploadFormData.append('file', file);
          
          // 域名有效性检查：必须是真正的域名格式，不能是 AppID
          const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
          const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
          const response = await fetch(`${baseUrl}/api/orders/import`, {
            method: 'POST',
            body: uploadFormData,
          });
          
          const data = await response.json();
          Taro.hideLoading();
          
          if (data.code === 200) {
            const result = data.data;
            Taro.showModal({
              title: '导入成功',
              content: `新增: ${result.created} 条\n更新: ${result.updated} 条\n跳过: ${result.skipped} 条`,
              showCancel: false,
            });
            fetchOrders();
          } else {
            Taro.showToast({ title: data.msg || '导入失败', icon: 'none' });
          }
        } catch (error) {
          Taro.hideLoading();
          console.error('导入订单失败:', error);
          Taro.showToast({ title: '导入失败', icon: 'none' });
        }
      };
      input.click();
      return;
    }
    
    try {
      // 选择文件 - 优先使用 chooseFile（PC 端），回退到 chooseMessageFile（移动端）
      let filePath = '';
      let fileName = '';
      
      // 尝试使用 wx.chooseFile（PC 端微信支持）
      const wx = (Taro as any).wx;
      let chooseSuccess = false;
      
      if (wx && typeof wx.chooseFile === 'function') {
        try {
          console.log('尝试使用 wx.chooseFile...');
          const res = await new Promise<any>((resolve, reject) => {
            wx.chooseFile({
              count: 1,
              type: 'file',
              extension: ['.xlsx', '.xls'],
              success: resolve,
              fail: reject,
            });
          });
          
          console.log('wx.chooseFile 结果:', res);
          
          if (res.tempFiles && res.tempFiles.length > 0) {
            filePath = res.tempFiles[0].path;
            fileName = res.tempFiles[0].name;
            chooseSuccess = true;
          }
        } catch (e) {
          console.log('wx.chooseFile 不可用，尝试 chooseMessageFile');
        }
      }
      
      // 如果 chooseFile 失败，使用 chooseMessageFile
      if (!chooseSuccess) {
        try {
          console.log('尝试使用 chooseMessageFile...');
          const res = await Taro.chooseMessageFile({
            count: 1,
            type: 'file',
          });
          
          console.log('chooseMessageFile 结果:', res);
          
          if (res.tempFiles && res.tempFiles.length > 0) {
            filePath = res.tempFiles[0].path;
            fileName = res.tempFiles[0].name;
            chooseSuccess = true;
          }
        } catch (chooseError: any) {
          console.error('chooseMessageFile 失败:', chooseError);
          
          const errMsg = chooseError?.errMsg || chooseError?.message || '';
          
          // 用户主动取消，不显示错误
          if (errMsg.includes('cancel') || errMsg.includes('取消')) {
            return;
          }
          
          // 选择文件失败，提供清晰的操作指引
          Taro.showModal({
            title: '导入失败',
            content: '无法选择文件。请按以下步骤操作：\n\n1. 在微信中找到包含 Excel 文件的聊天记录\n2. 长按该文件，选择"转发"\n3. 转发给"文件传输助手"\n4. 重新点击导入按钮\n5. 在弹出的聊天列表中选择"文件传输助手"\n6. 选择 Excel 文件',
            showCancel: false,
            confirmText: '我知道了',
          });
          return;
        }
      }
      
      if (!chooseSuccess) {
        Taro.showToast({ title: '无法选择文件', icon: 'none' });
        return;
      }
      
      console.log('选择的文件:', fileName, '路径:', filePath);
      
      // 验证文件类型
      const ext = fileName.split('.').pop()?.toLowerCase();
      if (ext !== 'xlsx' && ext !== 'xls') {
        Taro.showToast({ title: '仅支持 .xlsx 或 .xls 格式', icon: 'none' });
        return;
      }
      
      if (!filePath) {
        Taro.showToast({ title: '文件路径无效', icon: 'none' });
        return;
      }
      
      Taro.showLoading({ title: '导入中...' });
      
      // 上传文件
      const uploadRes = await Network.uploadFile({
        url: '/api/orders/import',
        filePath: filePath,
        name: 'file',
      });
      
      Taro.hideLoading();
      
      console.log('导入结果:', uploadRes);
      console.log('导入结果 statusCode:', uploadRes.statusCode);
      console.log('导入结果 data:', uploadRes.data);
      
      // 处理响应
      let data;
      if (uploadRes.statusCode === 200) {
        try {
          data = typeof uploadRes.data === 'string' ? JSON.parse(uploadRes.data) : uploadRes.data;
        } catch (e) {
          console.error('解析响应失败:', e);
          Taro.showToast({ title: '解析响应失败', icon: 'none' });
          return;
        }
      } else {
        Taro.showToast({ title: `上传失败: ${uploadRes.statusCode}`, icon: 'none' });
        return;
      }
      
      if (data.code === 200) {
        const result = data.data;
        Taro.showModal({
          title: '导入成功',
          content: `新增: ${result.created} 条\n更新: ${result.updated} 条\n跳过: ${result.skipped || 0} 条`,
          showCancel: false,
        });
        fetchOrders();
      } else {
        Taro.showToast({ title: data.msg || '导入失败', icon: 'none' });
      }
    } catch (error) {
      Taro.hideLoading();
      console.error('导入订单失败:', error);
      Taro.showToast({ title: `导入失败: ${error.errMsg || error.message || '未知错误'}`, icon: 'none', duration: 3000 });
    }
  };

  // 文本导入订单
  const handleTextImport = async () => {
    if (!importText.trim()) {
      Taro.showToast({ title: '请输入订单信息', icon: 'none' });
      return;
    }

    Taro.showLoading({ title: '导入中...' });

    try {
      const response = await Network.request({
        url: '/api/orders/import-text',
        method: 'POST',
        data: { text: importText },
      });

      Taro.hideLoading();

      console.log('文本导入结果:', response);

      const data = response.data;
      if (data.code === 200) {
        const result = data.data;
        Taro.showModal({
          title: '导入成功',
          content: `新增: ${result.created} 条\n更新: ${result.updated} 条\n跳过: ${result.skipped} 条`,
          showCancel: false,
        });
        setImportText('');
        setShowTextImportDialog(false);
        fetchOrders();
      } else {
        Taro.showToast({ title: data.msg || '导入失败', icon: 'none' });
      }
    } catch (error) {
      Taro.hideLoading();
      console.error('文本导入失败:', error);
      Taro.showToast({ title: '导入失败', icon: 'none' });
    }
  };

  // 下载导入模板
  const handleDownloadTemplate = async () => {
    const isH5 = Taro.getEnv() === Taro.ENV_TYPE.WEB;
    
    if (isH5) {
      // H5端直接使用window.open下载
      // 域名有效性检查：必须是真正的域名格式，不能是 AppID
      const isValidDomain = PROJECT_DOMAIN && /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost/.test(PROJECT_DOMAIN)
      const baseUrl = isValidDomain ? PROJECT_DOMAIN : window.location.origin
      window.open(`${baseUrl}/api/orders/template`, '_blank');
      return;
    }
    
    try {
      Taro.showLoading({ title: '下载中...' });
      
      // 使用 Network.downloadFile 下载模板
      const res = await Network.downloadFile({
        url: '/api/orders/template',
      });
      
      Taro.hideLoading();
      
      if (res.statusCode === 200 && res.tempFilePath) {
        // 打开文档
        await Taro.openDocument({
          filePath: res.tempFilePath,
          fileType: 'xlsx',
          showMenu: true,
        });
      } else {
        Taro.showToast({ title: '下载失败', icon: 'none' });
      }
    } catch (error) {
      Taro.hideLoading();
      console.error('下载模板失败:', error);
      Taro.showToast({ title: '下载失败', icon: 'none' });
    }
  };

  return (
    <View className="min-h-full bg-gray-50 p-4 pb-20">
      {/* 标题和操作按钮 */}
      <View className="flex items-center justify-between mb-4">
        <Text className="text-xl font-bold text-gray-800">订单管理</Text>
        {canManage && (
          <View className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleExportOrders}>
              <FileDown size={16} color="#4B5563" />
              <Text className="ml-1 text-gray-700">导出</Text>
            </Button>
            <Button size="sm" variant="outline" onClick={handleDownloadTemplate}>
              <Download size={16} color="#4B5563" />
              <Text className="ml-1 text-gray-700">模板</Text>
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowTextImportDialog(true)}>
              <FileText size={16} color="#4B5563" />
              <Text className="ml-1 text-gray-700">文本导入</Text>
            </Button>
            <Button size="sm" variant="outline" onClick={handleImportOrders}>
              <Upload size={16} color="#4B5563" />
              <Text className="ml-1 text-gray-700">导入</Text>
            </Button>
            <Button size="sm" onClick={() => setShowDialog(true)}>
              <Plus size={16} color="#fff" />
              <Text className="ml-1 text-white">新建</Text>
            </Button>
          </View>
        )}
      </View>

      {/* 概览模块 */}
      {showOverview && overview && (
        <View className="mb-4 space-y-4">
          {/* 核心数据总览卡片 */}
          <View className="flex gap-2">
            {/* 今日 */}
            <Card className="flex-1">
              <CardContent className="p-3">
                <View className="flex items-center gap-2 mb-2">
                  <Calendar size={16} color="#3B82F6" />
                  <Text className="text-xs text-gray-500">今日</Text>
                </View>
                <Text className="block text-lg font-bold text-blue-600">{overview.today.orderCount}</Text>
                <Text className="block text-xs text-gray-400">生产批次</Text>
                <View className="flex items-center gap-1 mt-1">
                  <ShoppingCart size={12} color="#6B7280" />
                  <Text className="text-xs text-gray-600">{overview.today.quantity}件产量</Text>
                </View>
              </CardContent>
            </Card>
            {/* 昨日 */}
            <Card className="flex-1">
              <CardContent className="p-3">
                <View className="flex items-center gap-2 mb-2">
                  <Clock size={16} color="#6B7280" />
                  <Text className="text-xs text-gray-500">昨日</Text>
                </View>
                <Text className="block text-lg font-bold text-gray-700">{overview.yesterday.orderCount}</Text>
                <Text className="block text-xs text-gray-400">生产批次</Text>
                <View className="flex items-center gap-1 mt-1">
                  <ShoppingCart size={12} color="#6B7280" />
                  <Text className="text-xs text-gray-600">{overview.yesterday.quantity}件产量</Text>
                </View>
              </CardContent>
            </Card>
            {/* 总计 */}
            <Card className="flex-1">
              <CardContent className="p-3">
                <View className="flex items-center gap-2 mb-2">
                  <TrendingUp size={16} color="#10B981" />
                  <Text className="text-xs text-gray-500">总计</Text>
                </View>
                <Text className="block text-lg font-bold text-green-600">{overview.total.orderCount}</Text>
                <Text className="block text-xs text-gray-400">生产批次</Text>
                <View className="flex items-center gap-1 mt-1">
                  <ShoppingCart size={12} color="#6B7280" />
                  <Text className="text-xs text-gray-600">{overview.total.quantity}件产量</Text>
                </View>
              </CardContent>
            </Card>
          </View>

          {/* 待处理任务 */}
          {pendingTasks && (
            <Card>
              <CardContent className="p-3">
                <View className="flex items-center justify-between mb-2">
                  <View className="flex items-center gap-2">
                    <CircleAlert size={16} color="#F59E0B" />
                    <Text className="text-sm font-semibold text-gray-700">待处理任务</Text>
                  </View>
                </View>
                <View className="flex gap-4">
                  <View className="flex items-center gap-2">
                    <Badge variant="secondary" className="bg-orange-100 text-orange-700">待处理</Badge>
                    <Text className="font-semibold text-orange-600">{pendingTasks.pending}</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <Badge variant="default">生产中</Badge>
                    <Text className="font-semibold text-blue-600">{pendingTasks.producing}</Text>
                  </View>
                  <View className="flex items-center gap-2">
                    <Badge variant="secondary" className="bg-green-100 text-green-700">已完成</Badge>
                    <Text className="font-semibold text-green-600">{pendingTasks.completed}</Text>
                  </View>
                </View>
              </CardContent>
            </Card>
          )}

          {/* 交期概览 */}
          {deadlineOverview && (deadlineOverview.overdue.count > 0 || deadlineOverview.todayDue.count > 0 || deadlineOverview.upcoming7Days.count > 0) && (
            <Card>
              <CardContent className="p-3">
                <View className="flex items-center justify-between mb-2">
                  <View className="flex items-center gap-2">
                    <CalendarClock size={16} color="#EF4444" />
                    <Text className="text-sm font-semibold text-gray-700">交期提醒</Text>
                  </View>
                </View>
                
                {/* 交期状态统计 */}
                <View className="flex gap-3 mb-3">
                  {deadlineOverview.overdue.count > 0 && (
                    <View className="flex items-center gap-1">
                      <Badge variant="secondary" className="bg-red-100 text-red-700">已过期</Badge>
                      <Text className="font-semibold text-red-600">{deadlineOverview.overdue.count}</Text>
                    </View>
                  )}
                  {deadlineOverview.todayDue.count > 0 && (
                    <View className="flex items-center gap-1">
                      <Badge variant="secondary" className="bg-orange-100 text-orange-700">今日到期</Badge>
                      <Text className="font-semibold text-orange-600">{deadlineOverview.todayDue.count}</Text>
                    </View>
                  )}
                  {deadlineOverview.upcoming7Days.count > 0 && (
                    <View className="flex items-center gap-1">
                      <Badge variant="secondary" className="bg-yellow-100 text-yellow-700">7天内到期</Badge>
                      <Text className="font-semibold text-yellow-600">{deadlineOverview.upcoming7Days.count}</Text>
                    </View>
                  )}
                </View>
                
                {/* 已过期订单列表（优先展示） */}
                {deadlineOverview.overdue.count > 0 && (
                  <View className="space-y-2">
                    <Text className="text-xs text-red-600 font-semibold flex items-center gap-1">
                      <CircleAlert size={12} color="#EF4444" />
                      已过期订单（需紧急处理）
                    </Text>
                    {deadlineOverview.overdue.orders.slice(0, 5).map(order => {
                      const statusBadge = getStatusBadge(order.status);
                      return (
                        <View key={order.id} className="bg-red-50 rounded p-2 border border-red-200">
                          <View className="flex justify-between items-start">
                            <View className="flex-1">
                              <Text className="text-sm font-medium text-gray-800">{order.order_no}</Text>
                              <Text className="text-xs text-gray-500">{order.customer_name} - {order.product_name?.substring(0, 20)}</Text>
                            </View>
                            <View className="flex items-center gap-2">
                              <Text className="text-xs text-gray-500">{order.quantity}件</Text>
                              <Badge variant={statusBadge.variant} className="text-xs">{statusBadge.text}</Badge>
                            </View>
                          </View>
                          <View className="flex items-center gap-1 mt-1">
                            <Clock size={12} color="#EF4444" />
                            <Text className="text-xs text-red-600">交期: {formatDate(order.deadline)}</Text>
                            <Text className="text-xs text-red-500 font-semibold">
                              (逾期{Math.ceil((new Date().getTime() - new Date(order.deadline).getTime()) / (24 * 60 * 60 * 1000))}天)
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
                
                {/* 今日到期订单 */}
                {deadlineOverview.todayDue.count > 0 && (
                  <View className="space-y-2 mt-2">
                    <Text className="text-xs text-orange-600 font-semibold flex items-center gap-1">
                      <Timer size={12} color="#F59E0B" />
                      今日到期订单
                    </Text>
                    {deadlineOverview.todayDue.orders.slice(0, 3).map(order => {
                      const statusBadge = getStatusBadge(order.status);
                      return (
                        <View key={order.id} className="bg-orange-50 rounded p-2 border border-orange-200">
                          <View className="flex justify-between items-start">
                            <View className="flex-1">
                              <Text className="text-sm font-medium text-gray-800">{order.order_no}</Text>
                              <Text className="text-xs text-gray-500">{order.customer_name}</Text>
                            </View>
                            <View className="flex items-center gap-2">
                              <Text className="text-xs text-gray-500">{order.quantity}件</Text>
                              <Badge variant={statusBadge.variant} className="text-xs">{statusBadge.text}</Badge>
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
                
                {/* 7天内到期订单 */}
                {deadlineOverview.upcoming7Days.count > 0 && (
                  <View className="space-y-2 mt-2">
                    <Text className="text-xs text-yellow-600 font-semibold flex items-center gap-1">
                      <Calendar size={12} color="#EAB308" />
                      近7天到期订单
                    </Text>
                    {deadlineOverview.upcoming7Days.orders.slice(0, 3).map(order => {
                      const statusBadge = getStatusBadge(order.status);
                      return (
                        <View key={order.id} className="bg-yellow-50 rounded p-2 border border-yellow-200">
                          <View className="flex justify-between items-start">
                            <View className="flex-1">
                              <Text className="text-sm font-medium text-gray-800">{order.order_no}</Text>
                              <Text className="text-xs text-gray-500">{order.customer_name}</Text>
                            </View>
                            <View className="flex items-center gap-2">
                              <Text className="text-xs text-gray-500">{order.quantity}件</Text>
                              <Badge variant={statusBadge.variant} className="text-xs">{statusBadge.text}</Badge>
                            </View>
                          </View>
                          <Text className="text-xs text-yellow-600 mt-1">交期: {formatDate(order.deadline)}</Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </CardContent>
            </Card>
          )}

          {/* 7天趋势图 */}
          {trendData.length > 0 && (
            <Card>
              <CardContent className="p-3">
                <View className="flex items-center justify-between mb-2">
                  <View className="flex items-center gap-2">
                    <TrendingUp size={16} color="#3B82F6" />
                    <Text className="text-sm font-semibold text-gray-700">近7天生产趋势</Text>
                  </View>
                </View>
                {/* 简化的趋势图 - 用柱状图展示，使用像素高度确保小程序兼容 */}
                <View className="flex flex-row items-end gap-1 mt-2" style={{ height: '440rpx' }}>
                  {trendData.map((item, index) => {
                    const maxQuantity = Math.max(...trendData.map(d => d.quantity), 1);
                    // 柱子最大高度 280rpx，最小 16rpx
                    const barHeightRpx = Math.max(Math.round((item.quantity / maxQuantity) * 280), 16);
                    // 避免UTC时区偏移，手动解析日期
                    const dateParts = item.date.split('-');
                    const dayLabel = dateParts.length === 3 ? parseInt(dateParts[2], 10).toString() : item.date;
                    const isToday = index === trendData.length - 1;
                    return (
                      <View key={item.date} className="flex-1 flex flex-col items-center justify-end">
                        <Text className="text-xs text-gray-500 mb-1">{item.quantity > 0 ? item.quantity : ''}</Text>
                        <View
                          className={`rounded-t w-full ${isToday ? 'bg-blue-500' : 'bg-blue-200'}`}
                          style={{ height: `${barHeightRpx}rpx` }}
                        />
                        <Text className="text-xs text-gray-400 mt-1">{dayLabel}</Text>
                      </View>
                    );
                  })}
                </View>
                <View className="flex justify-between mt-1">
                  <Text className="text-xs text-gray-400">生产量(件)</Text>
                  <Text className="text-xs text-blue-600">今日: {trendData[trendData.length - 1]?.quantity || 0}件</Text>
                </View>
              </CardContent>
            </Card>
          )}

          {/* 最近订单 */}
          {recentOrders.length > 0 && (
            <Card>
              <CardContent className="p-3">
                <View className="flex items-center justify-between mb-2">
                  <View className="flex items-center gap-2">
                    <FileText size={16} color="#6B7280" />
                    <Text className="text-sm font-semibold text-gray-700">最近订单</Text>
                  </View>
                  <Text className="text-xs text-gray-400">最新10条</Text>
                </View>
                <View className="space-y-2">
                  {recentOrders.slice(0, 5).map((order) => {
                    const statusBadge = getStatusBadge(order.status);
                    return (
                      <View key={order.id} className="flex items-center justify-between py-2 border-b border-gray-100 last:border-0">
                        <View className="flex-1">
                          <Text className="text-sm font-medium text-gray-700">{order.order_no}</Text>
                          <Text className="text-xs text-gray-400">{order.customer_name}</Text>
                        </View>
                        <View className="flex items-center gap-2">
                          <Text className="text-xs text-gray-500">{order.quantity}件</Text>
                          <Badge variant={statusBadge.variant} className="text-xs">{statusBadge.text}</Badge>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </CardContent>
            </Card>
          )}
        </View>
      )}

      {/* 展开/收起概览按钮 */}
      <View className="mb-4">
        <Button
          size="sm"
          variant="ghost"
          className="w-full"
          onClick={() => setShowOverview(!showOverview)}
        >
          {showOverview ? (
            <ChevronUp size={16} color="#6B7280" />
          ) : (
            <ChevronDown size={16} color="#6B7280" />
          )}
          <Text className="text-gray-500 ml-1">{showOverview ? '收起概览' : '展开概览'}</Text>
        </Button>
      </View>

      {/* 搜索筛选区域 */}
      <Card className="mb-4">
        <CardContent className="p-3">
          {/* 搜索框 */}
          <View className="flex gap-2 mb-2">
            <View className="flex-1 bg-gray-100 rounded-lg px-3 py-2">
              <Input
                className="w-full bg-transparent"
                placeholder="搜索订单号/料号/客户/产品..."
                value={searchKeyword}
                onInput={(e) => setSearchKeyword(e.detail.value)}
              />
            </View>
            <Button size="sm" onClick={handleSearch}>
              <Search size={16} color="#fff" />
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowFilters(!showFilters)}>
              <Text className="text-xs">{showFilters ? '收起' : '筛选'}</Text>
            </Button>
          </View>
          
          {/* 筛选条件 */}
          {showFilters && (
            <View className="space-y-2 pt-2 border-t border-gray-100">
              <View className="flex gap-2">
                <View className="flex-1">
                  <Text className="text-xs text-gray-500 mb-1">料号</Text>
                  <View className="bg-gray-100 rounded-lg px-3 py-2">
                    <Input
                      className="w-full bg-transparent text-sm"
                      placeholder="输入料号..."
                      value={filterPartNumber}
                      onInput={(e) => setFilterPartNumber(e.detail.value)}
                    />
                  </View>
                </View>
                <View className="flex-1">
                  <Text className="text-xs text-gray-500 mb-1">客户名称</Text>
                  <View className="bg-gray-100 rounded-lg px-3 py-2">
                    <Input
                      className="w-full bg-transparent text-sm"
                      placeholder="输入客户..."
                      value={filterCustomerName}
                      onInput={(e) => setFilterCustomerName(e.detail.value)}
                    />
                  </View>
                </View>
              </View>
              
              <View className="flex gap-2 items-center">
                <Text className="text-xs text-gray-500">优先级:</Text>
                <View className="flex gap-1">
                  {[1, 2, 3, 4].map(p => (
                    <Button
                      key={p}
                      size="sm"
                      variant={filterPriority === p ? 'default' : 'outline'}
                      className="px-2 py-1"
                      onClick={() => setFilterPriority(filterPriority === p ? null : p)}
                    >
                      <Text className="text-xs">{['低', '中', '高', '紧急'][p-1]}</Text>
                    </Button>
                  ))}
                </View>
                <Button size="sm" variant="secondary" onClick={handleClearFilters}>
                  <Text className="text-xs">清除</Text>
                </Button>
              </View>
            </View>
          )}
        </CardContent>
      </Card>

      {loading ? (
        <View className="text-center py-8">
          <Text className="text-gray-500">加载中...</Text>
        </View>
      ) : orders.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <View className="text-center">
              <Package size={48} color="#9CA3AF" />
              <Text className="block mt-2 text-gray-500">暂无订单</Text>
            </View>
          </CardContent>
        </Card>
      ) : (
        <View className="space-y-3">
          {orders.map((order) => {
            const priorityBadge = getPriorityBadge(order.priority);
            const statusBadge = getStatusBadge(order.status);
            const progress = order.quantity > 0 ? Math.round((order.completed_quantity / order.quantity) * 100) : 0;

            return (
              <Card key={order.id} className="overflow-hidden">
                <CardContent className="p-4">
                  <View className="flex items-start justify-between mb-2">
                    <View className="flex-1">
                      <View className="flex items-center gap-2">
                        <Text className="font-semibold text-gray-800">{order.order_no}</Text>
                        <Badge variant={statusBadge.variant}>{statusBadge.text}</Badge>
                        <Badge variant={priorityBadge.variant}>{priorityBadge.text}</Badge>
                      </View>
                      <Text className="text-sm text-gray-500 mt-1">{order.customer_name}</Text>
                    </View>
                  </View>

                  <View className="mt-3 space-y-2">
                    <View className="flex items-center gap-2 text-sm">
                      <Hash size={14} color="#6B7280" />
                      <Text className="text-gray-600">产品:</Text>
                      <Text className="text-gray-800">{order.product_name || '-'}</Text>
                    </View>
                    <View className="flex items-center gap-2 text-sm">
                      <Package size={14} color="#6B7280" />
                      <Text className="text-gray-600">料号:</Text>
                      <Text className="text-gray-800 font-mono">{order.part_number || '-'}</Text>
                    </View>
                    <View className="flex items-center gap-2 text-sm">
                      <Text className="text-gray-600">数量:</Text>
                      <Text className="text-gray-800 font-semibold">{order.completed_quantity || 0} / {order.quantity}</Text>
                      <View className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden">
                        <View 
                          className="h-full bg-blue-500 rounded-full" 
                          style={{ width: `${progress}%` }}
                        />
                      </View>
                      <Text className="text-blue-600 text-xs">{progress}%</Text>
                    </View>
                    <View className="flex items-center gap-2 text-sm">
                      <Calendar size={14} color="#6B7280" />
                      <Text className="text-gray-600">入库时间:</Text>
                      <Text className="text-gray-800 font-medium">{formatDate(order.created_at)}</Text>
                    </View>
                    <View className="flex items-center gap-2 text-sm">
                      <Calendar size={14} color="#EF4444" />
                      <Text className="text-gray-600">交货日期:</Text>
                      <Text className="text-red-600 font-semibold">{formatDate(order.deadline)}</Text>
                    </View>
                  </View>

                  <View className="flex gap-2 mt-3 pt-3 border-t border-gray-100">
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => handleManageProcesses(order)}>
                      <Wrench size={14} color="#3B82F6" />
                      <Text className="text-blue-600 ml-1">工序</Text>
                    </Button>
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => handleViewProduction(order)}>
                      <Text className="text-blue-600">生产记录</Text>
                    </Button>
                    {canManage && (
                      <Button size="sm" variant="outline" onClick={() => handleEditOrder(order)}>
                        <Pencil size={14} color="#4B5563" />
                      </Button>
                    )}
                    {canManage && (
                      <Button size="sm" variant="secondary" onClick={() => handleCompleteOrder(order.id)}>
                        <Text className="text-emerald-600">完成</Text>
                      </Button>
                    )}
                    {canManage && (
                      <Button size="sm" variant="outline" onClick={() => handleDeleteOrder(order.id)}>
                        <Trash2 size={14} color="#EF4444" />
                      </Button>
                    )}
                  </View>
                </CardContent>
              </Card>
            );
          })}
        </View>
      )}

      {/* 新建订单对话框 */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建订单</DialogTitle>
          </DialogHeader>
          <View className="space-y-4 py-4">
            <View>
              <Text className="text-sm text-gray-600 mb-1">订单号 *</Text>
              <Input
                placeholder="如: ORD-2026001"
                value={formData.order_no}
                onInput={(e) => updateFormField('order_no', e.detail.value)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">客户名称 *</Text>
              <Input
                placeholder="客户名称"
                value={formData.customer_name}
                onInput={(e) => updateFormField('customer_name', e.detail.value)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">产品名称</Text>
              <Input
                placeholder="产品名称（选填）"
                value={formData.product_name}
                onInput={(e) => updateFormField('product_name', e.detail.value)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">料号 *</Text>
              <Input
                placeholder="如: M2026-001"
                value={formData.part_number}
                onInput={(e) => updateFormField('part_number', e.detail.value)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">数量</Text>
              <Input
                type="number"
                placeholder="数量"
                value={String(formData.quantity)}
                onInput={(e) => updateFormField('quantity', parseInt(e.detail.value) || 0)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">优先级</Text>
              <Picker mode="selector" range={['1-最低', '2-较低', '3-普通', '4-较高', '5-最高']} value={formData.priority - 1} onChange={(e) => { updateFormField('priority', Number(e.detail.value) + 1); }}>
                <View className="flex flex-row items-center justify-between bg-gray-100 rounded-lg px-3 py-2">
                  <Text className="text-gray-800">
                    {['1-最低', '2-较低', '3-普通', '4-较高', '5-最高'][formData.priority - 1]}
                  </Text>
                  <ChevronDown size={16} color="#9CA3AF" />
                </View>
              </Picker>
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">交货日期</Text>
              <Picker mode="date" value={formData.deadline || new Date().toISOString().split('T')[0]} onChange={(e) => { updateFormField('deadline', e.detail.value); }}>
                <View className="flex flex-row items-center justify-between bg-gray-100 rounded-lg px-3 py-2">
                  <Text className={formData.deadline ? 'text-gray-800' : 'text-gray-400'}>
                    {formData.deadline || '选择交货日期'}
                  </Text>
                  <ChevronDown size={16} color="#9CA3AF" />
                </View>
              </Picker>
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>取消</Button>
            <Button onClick={handleCreateOrder}>创建</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑订单对话框 */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑订单</DialogTitle>
          </DialogHeader>
          <View className="space-y-4 py-4">
            <View>
              <Text className="text-sm text-gray-600 mb-1">订单号 *</Text>
              <Input
                placeholder="如: ORD-2026001"
                value={editFormData.order_no}
                onInput={(e) => updateEditFormField('order_no', e.detail.value)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">客户名称 *</Text>
              <Input
                placeholder="客户名称"
                value={editFormData.customer_name}
                onInput={(e) => updateEditFormField('customer_name', e.detail.value)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">产品名称</Text>
              <Input
                placeholder="产品名称（选填）"
                value={editFormData.product_name}
                onInput={(e) => updateEditFormField('product_name', e.detail.value)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">料号 *</Text>
              <Input
                placeholder="如: M2026-001"
                value={editFormData.part_number}
                onInput={(e) => updateEditFormField('part_number', e.detail.value)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">数量</Text>
              <Input
                type="number"
                placeholder="数量"
                value={String(editFormData.quantity)}
                onInput={(e) => updateEditFormField('quantity', parseInt(e.detail.value) || 0)}
              />
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">优先级</Text>
              <Picker mode="selector" range={['1-最低', '2-较低', '3-普通', '4-较高', '5-最高']} value={editFormData.priority - 1} onChange={(e) => { updateEditFormField('priority', Number(e.detail.value) + 1); }}>
                <View className="flex flex-row items-center justify-between bg-gray-100 rounded-lg px-3 py-2">
                  <Text className="text-gray-800">
                    {['1-最低', '2-较低', '3-普通', '4-较高', '5-最高'][editFormData.priority - 1]}
                  </Text>
                  <ChevronDown size={16} color="#9CA3AF" />
                </View>
              </Picker>
            </View>
            <View>
              <Text className="text-sm text-gray-600 mb-1">交货日期</Text>
              <Picker mode="date" value={editFormData.deadline || new Date().toISOString().split('T')[0]} onChange={(e) => { updateEditFormField('deadline', e.detail.value); }}>
                <View className="flex flex-row items-center justify-between bg-gray-100 rounded-lg px-3 py-2">
                  <Text className={editFormData.deadline ? 'text-gray-800' : 'text-gray-400'}>
                    {editFormData.deadline || '选择交货日期'}
                  </Text>
                  <ChevronDown size={16} color="#9CA3AF" />
                </View>
              </Picker>
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEditDialog(false)}>取消</Button>
            <Button onClick={handleUpdateOrder}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 生产记录对话框 */}
      <Dialog open={showProductionDialog} onOpenChange={setShowProductionDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>生产记录 - {currentOrder?.order_no}</DialogTitle>
          </DialogHeader>
          <View className="py-4">
            <View className="mb-4 p-3 bg-blue-50 rounded-lg">
              <Text className="text-sm text-gray-600">订单进度</Text>
              <Text className="text-lg font-semibold text-blue-600">
                {currentOrder?.completed_quantity || 0} / {currentOrder?.quantity}
              </Text>
            </View>
            {productionRecords.length === 0 ? (
              <View className="text-center py-8">
                <Text className="text-gray-500">暂无生产记录</Text>
              </View>
            ) : (
              <View className="space-y-2 max-h-64 overflow-y-auto">
                {productionRecords.map((record, index) => (
                  <View key={record.id || index} className="p-3 bg-gray-50 rounded-lg">
                    <View className="flex justify-between items-center">
                      <View>
                        <Text className="font-medium text-gray-800">{record.machineNo}</Text>
                        <Text className="text-xs text-gray-500">{record.process_name || '-'}</Text>
                      </View>
                      <Text className="text-lg font-semibold text-green-600">+{record.output_quantity}</Text>
                    </View>
                    <View className="flex justify-between mt-2 text-xs text-gray-500">
                      <Text>操作: {record.employeeName || '-'}</Text>
                      <Text>{record.start_time ? record.start_time.substring(0, 16).replace('T', ' ') : '-'}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
          <DialogFooter>
            <Button onClick={() => setShowProductionDialog(false)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 工序管理对话框 */}
      <Dialog open={showProcessDialog} onOpenChange={setShowProcessDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>工序管理 - {currentOrder?.order_no}</DialogTitle>
          </DialogHeader>
          <View className="py-4">
            {/* 订单信息概览 */}
            <View className="mb-4 p-3 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-lg">
              <View className="flex justify-between items-center">
                <View>
                  <Text className="text-sm text-gray-600">料号: {currentOrder?.part_number}</Text>
                  <Text className="text-sm text-gray-600">客户: {currentOrder?.customer_name}</Text>
                </View>
                <View className="text-right">
                  <Text className="text-lg font-bold text-blue-600">
                    {currentOrder?.completed_quantity || 0} / {currentOrder?.quantity}
                  </Text>
                  <Text className="text-xs text-gray-500">完成进度</Text>
                </View>
              </View>
            </View>

            {/* 添加工序 */}
            {canManage && (
              <View className="flex gap-2 mb-4">
                <View className="flex-1">
                  <Input
                    placeholder="输入工序名称，如：车削、铣削、钻孔..."
                    value={newProcessName}
                    onInput={(e) => setNewProcessName(e.detail.value)}
                  />
                </View>
                <Button size="sm" onClick={handleAddProcess}>
                  <Plus size={16} color="#fff" />
                  <Text className="text-white ml-1">添加</Text>
                </Button>
              </View>
            )}

            {/* 工序列表 */}
            {(!processes || processes.length === 0) ? (
              <View className="text-center py-8 bg-gray-50 rounded-lg">
                <Wrench size={40} color="#9CA3AF" />
                <Text className="block mt-2 text-gray-500">暂无工序</Text>
                <Text className="text-xs text-gray-400 mt-1">点击上方添加工序</Text>
              </View>
            ) : (
              <View className="space-y-2 max-h-80 overflow-y-auto">
                {processes && processes.map((process) => {
                  const statusInfo = getProcessStatusBadge(process.status);
                  const StatusIcon = statusInfo.icon;
                  return (
                    <View key={process.id} className="p-3 bg-white border border-gray-200 rounded-lg shadow-sm">
                      <View className="flex items-center justify-between">
                        <View className="flex items-center gap-2">
                          <View className="w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center">
                            <Text className="text-xs font-semibold text-gray-600">{process.sequence}</Text>
                          </View>
                          <Text className="font-medium text-gray-800">{process.process_name}</Text>
                          <Badge variant={statusInfo.variant}>
                            <StatusIcon size={12} color={statusInfo.variant === 'default' ? '#10B981' : '#6B7280'} />
                            <Text className="ml-1">{statusInfo.text}</Text>
                          </Badge>
                        </View>
                        {canManage && process.status !== 'completed' && (
                          <View className="flex gap-1">
                            {process.status === 'producing' && (
                              <Button 
                                size="sm" 
                                variant="secondary"
                                onClick={async () => {
                                  const result = await Taro.showModal({
                                    title: '完成工序',
                                    content: `确定完成工序「${process.process_name}」吗？产出数量将自动记录。`,
                                  });
                                  if (result.confirm) {
                                    handleCompleteProcess(process.id, process.output_quantity || 0);
                                  }
                                }}
                              >
                                <Check size={14} color="#10B981" />
                              </Button>
                            )}
                            <Button 
                              size="sm" 
                              variant="outline"
                              onClick={() => handleDeleteProcess(process.id)}
                            >
                              <Trash2 size={14} color="#EF4444" />
                            </Button>
                          </View>
                        )}
                      </View>
                      
                      {/* 工序详情 */}
                      <View className="mt-2 pt-2 border-t border-gray-100">
                        <View className="flex flex-wrap gap-4 text-xs text-gray-500">
                          {process.machine && (
                            <View className="flex items-center gap-1">
                              <Text>机台:</Text>
                              <Text className="text-gray-700 font-medium">{process.machine.name}</Text>
                            </View>
                          )}
                          {process.employee && (
                            <View className="flex items-center gap-1">
                              <Text>操作:</Text>
                              <Text className="text-gray-700 font-medium">{process.employee.name}</Text>
                            </View>
                          )}
                          {process.output_quantity > 0 && (
                            <View className="flex items-center gap-1">
                              <Text>产量:</Text>
                              <Text className="text-emerald-600 font-semibold">{process.output_quantity}</Text>
                            </View>
                          )}
                          {process.cavity_count > 1 && (
                            <View className="flex items-center gap-1">
                              <Text>腔数:</Text>
                              <Text className="text-gray-700">{process.cavity_count}</Text>
                            </View>
                          )}
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
          <DialogFooter>
            <Button onClick={() => setShowProcessDialog(false)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 文本导入订单对话框 */}
      <Dialog open={showTextImportDialog} onOpenChange={setShowTextImportDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>文本导入订单</DialogTitle>
          </DialogHeader>
          <View className="space-y-4 py-4">
            <View className="p-3 bg-blue-50 rounded-lg">
              <Text className="block text-sm text-gray-600 mb-2">请按以下格式输入订单信息（每条订单一行，字段用逗号分隔）：</Text>
              <Text className="block text-xs text-gray-500 mb-1">订单号,客户名称,产品名称,料号,数量,优先级,截止日期</Text>
              <Text className="block text-xs text-gray-500 mb-2">示例：</Text>
              <Text className="block text-xs text-gray-600 font-mono">
                ORD-001,ABC公司,零件A,PN-001,100,高,2026-08-01
              </Text>
            </View>
            <View>
              <Text className="block text-sm text-gray-600 mb-2">订单信息（每行一条）：</Text>
              <View className="bg-gray-50 rounded-lg p-2">
                <Textarea
                  placeholder="ORD-001,ABC公司,零件A,PN-001,100,高,2026-08-01&#10;ORD-002,XYZ公司,零件B,PN-002,200,中,2026-08-15"
                  value={importText}
                  onInput={(e) => setImportText(e.detail.value)}
                  style={{ width: '100%', minHeight: '200px', backgroundColor: 'transparent' }}
                />
              </View>
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowTextImportDialog(false)}>
              <Text>取消</Text>
            </Button>
            <Button onClick={handleTextImport}>
              <Text>导入</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
};

export default OrdersPage;