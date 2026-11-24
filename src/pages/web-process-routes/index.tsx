import { WebLayout } from '@/web/layout'
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { useState, useEffect } from 'react';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, Pencil, Trash2, Route } from 'lucide-react-taro';
import './index.css';

interface ProcessRoute {
  id: number;
  part_id: string;
  process_name: string;
  process_type: string;
  sequence_order: number;
  is_required: boolean;
  estimated_hours: number;
  supplier_id?: number;
  remark?: string;
  parts?: { part_id: string; part_name: string };
  suppliers?: { id: number; name: string };
}

export function WebProcessRoutesContent() {
  const [routes, setRoutes] = useState<ProcessRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showDialog, setShowDialog] = useState(false);
  const [editingRoute, setEditingRoute] = useState<ProcessRoute | null>(null);
  const [formData, setFormData] = useState({
    part_id: '',
    process_name: '',
    process_type: 'internal',
    sequence_order: 0,
    is_required: true,
    estimated_hours: 0,
    supplier_id: null as number | null,
    remark: '',
  });

  useEffect(() => {
    loadRoutes();
  }, []);

  const loadRoutes = async () => {
    try {
      setLoading(true);
      const res = await Network.request({ url: '/api/process-routes' });
      if (res.data.code === 200) {
        setRoutes(res.data.data || []);
      }
    } catch (error) {
      console.error('加载工艺路线失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    try {
      if (editingRoute) {
        await Network.request({
          url: `/api/process-routes/${editingRoute.id}`,
          method: 'PUT',
          data: formData,
        });
        Taro.showToast({ title: '更新成功', icon: 'success' });
      } else {
        await Network.request({
          url: '/api/process-routes',
          method: 'POST',
          data: formData,
        });
        Taro.showToast({ title: '创建成功', icon: 'success' });
      }
      setShowDialog(false);
      setEditingRoute(null);
      loadRoutes();
    } catch (error) {
      console.error('提交失败:', error);
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await Network.request({
        url: `/api/process-routes/${id}`,
        method: 'DELETE',
      });
      Taro.showToast({ title: '删除成功', icon: 'success' });
      loadRoutes();
    } catch (error) {
      console.error('删除失败:', error);
      Taro.showToast({ title: '删除失败', icon: 'none' });
    }
  };

  const filteredRoutes = routes.filter(route =>
    route.process_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    route.parts?.part_name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <View className="min-h-screen bg-gray-50">
      <View className="bg-white shadow-sm border-b border-gray-200">
        <View className="max-w-7xl mx-auto px-4 py-4">
          <View className="flex items-center justify-between">
            <View>
              <Text className="text-xl font-semibold text-gray-900">工艺路线管理</Text>
              <Text className="text-sm text-gray-500 mt-1">管理零件的加工工艺路线</Text>
            </View>
            <Button
              onClick={() => {
                setEditingRoute(null);
                setFormData({
                  part_id: '',
                  process_name: '',
                  process_type: 'internal',
                  sequence_order: 0,
                  is_required: true,
                  estimated_hours: 0,
                  supplier_id: null,
                  remark: '',
                });
                setShowDialog(true);
              }}
            >
              <Plus size={14} color="#FFFFFF" />
              <Text className="ml-2">新增工艺</Text>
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
                placeholder="搜索工艺名称或零件名称..."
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
        ) : filteredRoutes.length === 0 ? (
          <Card>
            <CardContent className="p-8">
              <View className="flex flex-col items-center justify-center">
                <Route size={48} color="#9CA3AF" className="mb-2" />
                <Text className="text-gray-500">暂无工艺路线数据</Text>
              </View>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ScrollView scrollY className="h-[600px]">
                <View className="divide-y divide-gray-200">
                  {filteredRoutes.map((route) => (
                    <View key={route.id} className="p-4 hover:bg-gray-50">
                      <View className="flex items-center justify-between">
                        <View className="flex-1">
                          <View className="flex items-center gap-2 mb-2">
                            <Text className="text-base font-medium text-gray-900">
                              {route.process_name}
                            </Text>
                            <Badge variant={route.process_type === 'outsource' ? 'secondary' : 'default'}>
                              <Text>{route.process_type === 'outsource' ? '外发' : '内部'}</Text>
                            </Badge>
                            {route.is_required && (
                              <Badge variant="outline">
                                <Text>必选</Text>
                              </Badge>
                            )}
                          </View>
                          <View className="flex items-center gap-4 text-sm text-gray-500">
                            <Text>零件: {route.parts?.part_name || route.part_id}</Text>
                            <Text>顺序: {route.sequence_order}</Text>
                            <Text>预计工时: {route.estimated_hours}h</Text>
                            {route.suppliers && (
                              <Text>供应商: {route.suppliers.name}</Text>
                            )}
                          </View>
                        </View>
                        <View className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingRoute(route);
                              setFormData({
                                part_id: route.part_id,
                                process_name: route.process_name,
                                process_type: route.process_type,
                                sequence_order: route.sequence_order,
                                is_required: route.is_required,
                                estimated_hours: route.estimated_hours,
                                supplier_id: route.supplier_id || null,
                                remark: route.remark || '',
                              });
                              setShowDialog(true);
                            }}
                          >
                            <Pencil size={14} color="#2F6BFF" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDelete(route.id)}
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
                <Text>{editingRoute ? '编辑工艺' : '新增工艺'}</Text>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <View>
                <Text className="text-sm text-gray-700 mb-1">零件ID</Text>
                <Input
                  value={formData.part_id}
                  onInput={(e) => setFormData({ ...formData, part_id: e.detail.value })}
                  placeholder="输入零件ID"
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">工艺名称</Text>
                <Input
                  value={formData.process_name}
                  onInput={(e) => setFormData({ ...formData, process_name: e.detail.value })}
                  placeholder="输入工艺名称"
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">工艺类型</Text>
                <View className="flex gap-2">
                  <Button
                    variant={formData.process_type === 'internal' ? 'default' : 'outline'}
                    onClick={() => setFormData({ ...formData, process_type: 'internal' })}
                  >
                    <Text>内部</Text>
                  </Button>
                  <Button
                    variant={formData.process_type === 'outsource' ? 'default' : 'outline'}
                    onClick={() => setFormData({ ...formData, process_type: 'outsource' })}
                  >
                    <Text>外发</Text>
                  </Button>
                </View>
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">顺序</Text>
                <Input
                  type="number"
                  value={String(formData.sequence_order)}
                  onInput={(e) => setFormData({ ...formData, sequence_order: Number(e.detail.value) })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">预计工时(小时)</Text>
                <Input
                  type="number"
                  value={String(formData.estimated_hours)}
                  onInput={(e) => setFormData({ ...formData, estimated_hours: Number(e.detail.value) })}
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
export default function WebProcessRoutes() {
  return (
    <WebLayout>
      <WebProcessRoutesContent />
    </WebLayout>
  )
}
