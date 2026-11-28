import { WebLayout } from '@/web/layout'
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { useState, useEffect } from 'react';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Search, Pencil, DollarSign, Trash2 } from 'lucide-react-taro';
import './index.css';

interface PartCost {
  id: number;
  part_id: string;
  material_cost: number;
  post_cost: number;
  outsource_cost: number;
  scrap_recover: number;
  labor_cost: number;
  operation_cost: number;
  transport_cost: number;
  total_cost: number;
  utilization: number;
  parts?: { part_id: string; part_name: string };
}

export function WebPartCostsContent() {
  const [costs, setCosts] = useState<PartCost[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showDialog, setShowDialog] = useState(false);
  const [editingCost, setEditingCost] = useState<PartCost | null>(null);
  const [formData, setFormData] = useState({
    part_id: '',
    material_cost: 0,
    post_cost: 0,
    outsource_cost: 0,
    scrap_recover: 0,
    labor_cost: 0,
    operation_cost: 0,
    transport_cost: 0,
    utilization: 0,
  });

  useEffect(() => {
    loadCosts();
  }, []);

  const loadCosts = async () => {
    try {
      setLoading(true);
      const res = await Network.request({ url: '/api/part-costs' });
      if (res.data.code === 200) {
        setCosts(res.data.data || []);
      }
    } catch (error) {
      console.error('加载成本数据失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    try {
      await Network.request({
        url: '/api/part-costs',
        method: 'POST',
        data: formData,
      });
      Taro.showToast({ title: '保存成功', icon: 'success' });
      setShowDialog(false);
      setEditingCost(null);
      loadCosts();
    } catch (error) {
      console.error('提交失败:', error);
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  const filteredCosts = costs.filter(cost =>
    cost.parts?.part_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    cost.part_id?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <View className="min-h-screen bg-gray-50">
      <View className="bg-white shadow-sm border-b border-gray-200">
        <View className="max-w-7xl mx-auto px-4 py-4">
          <View className="flex items-center justify-between">
            <View>
              <Text className="text-xl font-semibold text-gray-900">成本归集</Text>
              <Text className="text-sm text-gray-500 mt-1">管理零件成本数据</Text>
            </View>
            <Button
              onClick={() => {
                setEditingCost(null);
                setFormData({
                  part_id: '',
                  material_cost: 0,
                  post_cost: 0,
                  outsource_cost: 0,
                  scrap_recover: 0,
                  labor_cost: 0,
                  operation_cost: 0,
                  transport_cost: 0,
                  utilization: 0,
                });
                setShowDialog(true);
              }}
            >
              <Text>新增成本</Text>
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
                placeholder="搜索零件名称或ID..."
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
        ) : filteredCosts.length === 0 ? (
          <Card>
            <CardContent className="p-8">
              <View className="flex flex-col items-center justify-center">
                <DollarSign size={48} color="#9CA3AF" className="mb-2" />
                <Text className="text-gray-500">暂无成本数据</Text>
              </View>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ScrollView scrollY className="h-[600px]">
                <View className="divide-y divide-gray-200">
                  {filteredCosts.map((cost) => (
                    <View key={cost.id} className="p-4 hover:bg-gray-50">
                      <View className="flex items-center justify-between">
                        <View className="flex-1">
                          <View className="flex items-center gap-2 mb-2">
                            <Text className="text-base font-medium text-gray-900">
                              {cost.parts?.part_name || cost.part_id}
                            </Text>
                            <Text className="text-sm text-gray-500">总成本: ¥{cost.total_cost}</Text>
                          </View>
                          <View className="grid grid-cols-4 gap-2 text-sm text-gray-500">
                            <Text>材料: ¥{cost.material_cost}</Text>
                            <Text>后处理: ¥{cost.post_cost}</Text>
                            <Text>外发: ¥{cost.outsource_cost}</Text>
                            <Text>废渣回收: -¥{cost.scrap_recover}</Text>
                            <Text>人工: ¥{cost.labor_cost}</Text>
                            <Text>运营: ¥{cost.operation_cost}</Text>
                            <Text>运输: ¥{cost.transport_cost}</Text>
                            <Text>利用率: {cost.utilization}%</Text>
                          </View>
                        </View>
                        <View className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingCost(cost);
                              setFormData({
                                part_id: cost.part_id,
                                material_cost: cost.material_cost,
                                post_cost: cost.post_cost,
                                outsource_cost: cost.outsource_cost,
                                scrap_recover: cost.scrap_recover,
                                labor_cost: cost.labor_cost,
                                operation_cost: cost.operation_cost,
                                transport_cost: cost.transport_cost,
                                utilization: cost.utilization,
                              });
                              setShowDialog(true);
                            }}
                          >
                            <Pencil size={14} color="#2F6BFF" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              Taro.showModal({
                                title: '删除成本记录',
                                content: `确认删除 ${cost.parts?.part_name || cost.part_id} 的成本归集？`,
                                success: async (result) => {
                                  if (!result.confirm) return;
                                  try {
                                    await Network.request({
                                      url: `/api/part-costs/${cost.part_id}`,
                                      method: 'DELETE',
                                    });
                                    Taro.showToast({ title: '已删除', icon: 'success' });
                                    loadCosts();
                                  } catch (error) {
                                    console.error('[成本归集] 删除失败:', error);
                                    Taro.showToast({ title: '删除失败', icon: 'none' });
                                  }
                                },
                              });
                            }}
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
                <Text>{editingCost ? '编辑成本' : '新增成本'}</Text>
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
                <Text className="text-sm text-gray-700 mb-1">材料成本</Text>
                <Input
                  type="number"
                  value={String(formData.material_cost)}
                  onInput={(e) => setFormData({ ...formData, material_cost: Number(e.detail.value) })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">后处理成本</Text>
                <Input
                  type="number"
                  value={String(formData.post_cost)}
                  onInput={(e) => setFormData({ ...formData, post_cost: Number(e.detail.value) })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">外发成本</Text>
                <Input
                  type="number"
                  value={String(formData.outsource_cost)}
                  onInput={(e) => setFormData({ ...formData, outsource_cost: Number(e.detail.value) })}
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">废渣回收</Text>
                <Input
                  type="number"
                  value={String(formData.scrap_recover)}
                  onInput={(e) => setFormData({ ...formData, scrap_recover: Number(e.detail.value) })}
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
export default function WebPartCosts() {
  return (
    <WebLayout>
      <WebPartCostsContent />
    </WebLayout>
  )
}
