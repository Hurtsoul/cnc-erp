import { WebLayout } from '@/web/layout'
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { useState, useEffect } from 'react';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, Trash2, Truck } from 'lucide-react-taro';
import './index.css';

interface Delivery {
  id: number;
  order_id: number;
  delivery_no: string;
  status: string;
  pack_date?: string;
  ship_date?: string;
  sign_date?: string;
  sign_name?: string;
  assigned_to?: string;
  remark?: string;
  orders?: { id: number; order_no: string };
}

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  to_pack: { label: '待包装', color: 'bg-gray-100 text-gray-700' },
  packed: { label: '已包装', color: 'bg-blue-100 text-blue-700' },
  shipped: { label: '已发货', color: 'bg-yellow-100 text-yellow-700' },
  signed: { label: '已签收', color: 'bg-green-100 text-green-700' },
};

export function WebDeliveriesContent() {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showDialog, setShowDialog] = useState(false);
  const [editingDelivery, setEditingDelivery] = useState<Delivery | null>(null);
  const [formData, setFormData] = useState({
    order_id: 0,
    delivery_no: '',
    assigned_to: '',
    remark: '',
  });

  useEffect(() => {
    loadDeliveries();
  }, []);

  const loadDeliveries = async () => {
    try {
      setLoading(true);
      const res = await Network.request({ url: '/api/deliveries' });
      if (res.data.code === 200) {
        setDeliveries(res.data.data || []);
      }
    } catch (error) {
      console.error('加载发货单失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    try {
      if (editingDelivery) {
        await Network.request({
          url: `/api/deliveries/${editingDelivery.id}`,
          method: 'PUT',
          data: formData,
        });
        Taro.showToast({ title: '更新成功', icon: 'success' });
      } else {
        await Network.request({
          url: '/api/deliveries',
          method: 'POST',
          data: formData,
        });
        Taro.showToast({ title: '创建成功', icon: 'success' });
      }
      setShowDialog(false);
      setEditingDelivery(null);
      loadDeliveries();
    } catch (error) {
      console.error('提交失败:', error);
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await Network.request({
        url: `/api/deliveries/${id}`,
        method: 'DELETE',
      });
      Taro.showToast({ title: '删除成功', icon: 'success' });
      loadDeliveries();
    } catch (error) {
      console.error('删除失败:', error);
      Taro.showToast({ title: '删除失败', icon: 'none' });
    }
  };

  const handleStatusChange = async (id: number, status: string) => {
    try {
      await Network.request({
        url: `/api/deliveries/${id}/status`,
        method: 'POST',
        data: { status },
      });
      Taro.showToast({ title: '状态更新成功', icon: 'success' });
      loadDeliveries();
    } catch (error) {
      console.error('状态更新失败:', error);
      Taro.showToast({ title: '状态更新失败', icon: 'none' });
    }
  };

  const filteredDeliveries = deliveries.filter(delivery =>
    delivery.delivery_no?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    delivery.orders?.order_no?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <View className="min-h-screen bg-gray-50">
      <View className="bg-white shadow-sm border-b border-gray-200">
        <View className="max-w-7xl mx-auto px-4 py-4">
          <View className="flex items-center justify-between">
            <View>
              <Text className="text-xl font-semibold text-gray-900">包装发货</Text>
              <Text className="text-sm text-gray-500 mt-1">管理订单包装和发货</Text>
            </View>
            <Button
              onClick={() => {
                setEditingDelivery(null);
                setFormData({
                  order_id: 0,
                  delivery_no: '',
                  assigned_to: '',
                  remark: '',
                });
                setShowDialog(true);
              }}
            >
              <Plus size={14} color="#FFFFFF" />
              <Text className="ml-2">新增发货</Text>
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
                placeholder="搜索发货单号或订单号..."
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
        ) : filteredDeliveries.length === 0 ? (
          <Card>
            <CardContent className="p-8">
              <View className="flex flex-col items-center justify-center">
                <Truck size={48} color="#9CA3AF" className="mb-2" />
                <Text className="text-gray-500">暂无发货数据</Text>
              </View>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ScrollView scrollY className="h-[600px]">
                <View className="divide-y divide-gray-200">
                  {filteredDeliveries.map((delivery) => (
                    <View key={delivery.id} className="p-4 hover:bg-gray-50">
                      <View className="flex items-center justify-between">
                        <View className="flex-1">
                          <View className="flex items-center gap-2 mb-2">
                            <Text className="text-base font-medium text-gray-900">
                              {delivery.delivery_no || `发货单 #${delivery.id}`}
                            </Text>
                            <Badge className={STATUS_MAP[delivery.status]?.color || 'bg-gray-100 text-gray-700'}>
                              <Text>{STATUS_MAP[delivery.status]?.label || delivery.status}</Text>
                            </Badge>
                          </View>
                          <View className="flex items-center gap-4 text-sm text-gray-500">
                            <Text>订单: {delivery.orders?.order_no || delivery.order_id}</Text>
                            {delivery.pack_date && <Text>包装: {new Date(delivery.pack_date).toLocaleDateString()}</Text>}
                            {delivery.ship_date && <Text>发货: {new Date(delivery.ship_date).toLocaleDateString()}</Text>}
                            {delivery.sign_name && <Text>签收: {delivery.sign_name}</Text>}
                          </View>
                        </View>
                        <View className="flex items-center gap-2">
                          {delivery.status === 'to_pack' && (
                            <Button size="sm" onClick={() => handleStatusChange(delivery.id, 'packed')}>
                              <Text>包装</Text>
                            </Button>
                          )}
                          {delivery.status === 'packed' && (
                            <Button size="sm" onClick={() => handleStatusChange(delivery.id, 'shipped')}>
                              <Text>发货</Text>
                            </Button>
                          )}
                          {delivery.status === 'shipped' && (
                            <Button size="sm" onClick={() => handleStatusChange(delivery.id, 'signed')}>
                              <Text>签收</Text>
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDelete(delivery.id)}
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
                <Text>{editingDelivery ? '编辑发货' : '新增发货'}</Text>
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
                <Text className="text-sm text-gray-700 mb-1">发货单号</Text>
                <Input
                  value={formData.delivery_no}
                  onInput={(e) => setFormData({ ...formData, delivery_no: e.detail.value })}
                  placeholder="输入发货单号"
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
export default function WebDeliveries() {
  return (
    <WebLayout>
      <WebDeliveriesContent />
    </WebLayout>
  )
}
