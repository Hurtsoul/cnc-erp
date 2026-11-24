import { WebLayout } from '@/web/layout'
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { useState, useEffect } from 'react';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, Pencil, Trash2, Package } from 'lucide-react-taro';
import './index.css';

interface OutsourceOrder {
  id: number;
  order_id: number;
  part_id: string;
  supplier_id: number;
  status: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  sent_date?: string;
  returned_date?: string;
  qualified_by?: string;
  qualified_at?: string;
  assigned_to?: string;
  remark?: string;
  orders?: { id: number; order_no: string };
  parts?: { part_id: string; part_name: string };
  suppliers?: { id: number; name: string };
}

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  pending: { label: '待发送', color: 'bg-gray-100 text-gray-700' },
  sent: { label: '已发送', color: 'bg-blue-100 text-blue-700' },
  returned: { label: '已返回', color: 'bg-yellow-100 text-yellow-700' },
  qualified: { label: '已质检', color: 'bg-green-100 text-green-700' },
};

export function WebOutsourceContent() {
  const [orders, setOrders] = useState<OutsourceOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showDialog, setShowDialog] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OutsourceOrder | null>(null);
  const [formData, setFormData] = useState({
    order_id: 0,
    part_id: '',
    supplier_id: 0,
    quantity: 0,
    unit_price: 0,
    assigned_to: '',
    remark: '',
  });

  useEffect(() => {
    loadOrders();
  }, []);

  const loadOrders = async () => {
    try {
      setLoading(true);
      const res = await Network.request({ url: '/api/outsource-orders' });
      if (res.data.code === 200) {
        setOrders(res.data.data || []);
      }
    } catch (error) {
      console.error('加载外发订单失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    try {
      const data = { ...formData, total_price: formData.quantity * formData.unit_price };
      if (editingOrder) {
        await Network.request({
          url: `/api/outsource-orders/${editingOrder.id}`,
          method: 'PUT',
          data,
        });
        Taro.showToast({ title: '更新成功', icon: 'success' });
      } else {
        await Network.request({
          url: '/api/outsource-orders',
          method: 'POST',
          data,
        });
        Taro.showToast({ title: '创建成功', icon: 'success' });
      }
      setShowDialog(false);
      setEditingOrder(null);
      loadOrders();
    } catch (error) {
      console.error('提交失败:', error);
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await Network.request({
        url: `/api/outsource-orders/${id}`,
        method: 'DELETE',
      });
      Taro.showToast({ title: '删除成功', icon: 'success' });
      loadOrders();
    } catch (error) {
      console.error('删除失败:', error);
      Taro.showToast({ title: '删除失败', icon: 'none' });
    }
  };

  const handleStatusChange = async (id: number, status: string) => {
    try {
      await Network.request({
        url: `/api/outsource-orders/${id}/status`,
        method: 'POST',
        data: { status },
      });
      Taro.showToast({ title: '状态更新成功', icon: 'success' });
      loadOrders();
    } catch (error) {
      console.error('状态更新失败:', error);
      Taro.showToast({ title: '状态更新失败', icon: 'none' });
    }
  };

  const filteredOrders = orders.filter(order =>
    order.parts?.part_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    order.suppliers?.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <View className="min-h-screen bg-gray-50">
      <View className="bg-white shadow-sm border-b border-gray-200">
        <View className="max-w-7xl mx-auto px-4 py-4">
          <View className="flex items-center justify-between">
            <View>
              <Text className="text-xl font-semibold text-gray-900">外发管理</Text>
              <Text className="text-sm text-gray-500 mt-1">管理外发加工订单</Text>
            </View>
            <Button
              onClick={() => {
                setEditingOrder(null);
                setFormData({
                  order_id: 0,
                  part_id: '',
                  supplier_id: 0,
                  quantity: 0,
                  unit_price: 0,
                  assigned_to: '',
                  remark: '',
                });
                setShowDialog(true);
              }}
            >
              <Plus size={14} color="#FFFFFF" />
              <Text className="ml-2">新增外发</Text>
            </Button>
          </View>
        </View>
      </View>

      <View className="max-w-7xl mx-auto px-4 py-6">
        <Card className="mb-6">
          <CardContent className="p-4">
            <View className="flex items-center gap-2">
              <Search size={16} color="#637089" />
              <Input
                placeholder="搜索零件名称或供应商..."
                value={searchTerm}
                onInput={(e) => setSearchTerm(e.detail.value)}
                className="flex-1"
              />
            </View>
          </CardContent>
        </Card>

        {loading ? (
          <Card>
            <CardContent className="p-8">
              <Text className="text-gray-500">加载中...</Text>
            </CardContent>
          </Card>
        ) : filteredOrders.length === 0 ? (
          <Card>
            <CardContent className="p-8">
              <View className="flex flex-col items-center justify-center">
                <Package size={48} color="#9CA3AF" className="mb-2" />
                <Text className="text-gray-500">暂无外发订单数据</Text>
              </View>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ScrollView scrollY className="h-[600px]">
                <View className="divide-y divide-gray-200">
                  {filteredOrders.map((order) => (
                    <View key={order.id} className="p-4 hover:bg-gray-50">
                      <View className="flex items-center justify-between">
                        <View className="flex-1">
                          <View className="flex items-center gap-2 mb-2">
                            <Text className="text-base font-medium text-gray-900">
                              {order.parts?.part_name || order.part_id}
                            </Text>
                            <Badge className={STATUS_MAP[order.status]?.color || 'bg-gray-100 text-gray-700'}>
                              <Text>{STATUS_MAP[order.status]?.label || order.status}</Text>
                            </Badge>
                          </View>
                          <View className="flex items-center gap-4 text-sm text-gray-500">
                            <Text>订单: {order.orders?.order_no || order.order_id}</Text>
                            <Text>供应商: {order.suppliers?.name || order.supplier_id}</Text>
                            <Text>数量: {order.quantity}</Text>
                            <Text>总价: ¥{order.total_price}</Text>
                          </View>
                        </View>
                        <View className="flex items-center gap-2">
                          {order.status === 'pending' && (
                            <Button size="sm" onClick={() => handleStatusChange(order.id, 'sent')}>
                              <Text>发送</Text>
                            </Button>
                          )}
                          {order.status === 'sent' && (
                            <Button size="sm" onClick={() => handleStatusChange(order.id, 'returned')}>
                              <Text>返回</Text>
                            </Button>
                          )}
                          {order.status === 'returned' && (
                            <Button size="sm" onClick={() => handleStatusChange(order.id, 'qualified')}>
                              <Text>质检</Text>
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingOrder(order);
                              setFormData({
                                order_id: order.order_id,
                                part_id: order.part_id,
                                supplier_id: order.supplier_id,
                                quantity: order.quantity,
                                unit_price: order.unit_price,
                                assigned_to: order.assigned_to || '',
                                remark: order.remark || '',
                              });
                              setShowDialog(true);
                            }}
                          >
                            <Pencil size={14} color="#2F6BFF" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDelete(order.id)}
                          >
                            <Trash2 size={14} color="#EF4444" />
                          </Button>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              </ScrollView>
            </CardContent>
          </Card>
        )}
      </View>

      {showDialog && (
        <View className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <Card className="w-full max-w-md mx-4">
            <CardHeader>
              <CardTitle>
                <Text>{editingOrder ? '编辑外发' : '新增外发'}</Text>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <View>
                <Text className="text-sm text-gray-700 mb-1">订单ID</Text>
                <Input
                  type="number"
                  value={String(formData.order_id)}
                  onInput={(e) => setFormData({ ...formData, order_id: Number(e.detail.value) })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">零件ID</Text>
                <Input
                  value={formData.part_id}
                  onInput={(e) => setFormData({ ...formData, part_id: e.detail.value })}
                  placeholder="输入零件ID"
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">供应商ID</Text>
                <Input
                  type="number"
                  value={String(formData.supplier_id)}
                  onInput={(e) => setFormData({ ...formData, supplier_id: Number(e.detail.value) })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">数量</Text>
                <Input
                  type="number"
                  value={String(formData.quantity)}
                  onInput={(e) => setFormData({ ...formData, quantity: Number(e.detail.value) })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">单价</Text>
                <Input
                  type="number"
                  value={String(formData.unit_price)}
                  onInput={(e) => setFormData({ ...formData, unit_price: Number(e.detail.value) })}
                />
              </View>
              <View className="flex justify-end gap-2 mt-6">
                <Button variant="outline" onClick={() => setShowDialog(false)}>
                  <Text>取消</Text>
                </Button>
                <Button onClick={handleSubmit}>
                  <Text>保存</Text>
                </Button>
              </View>
            </CardContent>
          </Card>
        </View>
      )}
    </View>
  );
}

// 默认导出：带 WebLayout 的完整页面
export default function WebOutsource() {
  return (
    <WebLayout>
      <WebOutsourceContent />
    </WebLayout>
  )
}
