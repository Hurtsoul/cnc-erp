import { WebLayout } from '@/web/layout'
import { View, Text, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import { useState, useEffect } from 'react';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, Trash2, FileText } from 'lucide-react-taro';
import './index.css';

interface Invoice {
  id: number;
  order_id: number;
  invoice_no: string;
  invoice_amount: number;
  invoice_date?: string;
  status: string;
  paid_date?: string;
  assigned_to?: string;
  remark?: string;
  orders?: { id: number; order_no: string };
}

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  unpaid: { label: '未收款', color: 'bg-red-100 text-red-700' },
  paid: { label: '已收款', color: 'bg-green-100 text-green-700' },
};

export function WebInvoicesContent() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showDialog, setShowDialog] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [formData, setFormData] = useState({
    order_id: 0,
    invoice_no: '',
    invoice_amount: 0,
    assigned_to: '',
    remark: '',
  });

  useEffect(() => {
    loadInvoices();
  }, []);

  const loadInvoices = async () => {
    try {
      setLoading(true);
      const res = await Network.request({ url: '/api/invoices' });
      if (res.data.code === 200) {
        setInvoices(res.data.data || []);
      }
    } catch (error) {
      console.error('加载发票失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    try {
      if (editingInvoice) {
        await Network.request({
          url: `/api/invoices/${editingInvoice.id}`,
          method: 'PUT',
          data: formData,
        });
        Taro.showToast({ title: '更新成功', icon: 'success' });
      } else {
        await Network.request({
          url: '/api/invoices',
          method: 'POST',
          data: formData,
        });
        Taro.showToast({ title: '创建成功', icon: 'success' });
      }
      setShowDialog(false);
      setEditingInvoice(null);
      loadInvoices();
    } catch (error) {
      console.error('提交失败:', error);
      Taro.showToast({ title: '操作失败', icon: 'none' });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await Network.request({
        url: `/api/invoices/${id}`,
        method: 'DELETE',
      });
      Taro.showToast({ title: '删除成功', icon: 'success' });
      loadInvoices();
    } catch (error) {
      console.error('删除失败:', error);
      Taro.showToast({ title: '删除失败', icon: 'none' });
    }
  };

  const handleStatusChange = async (id: number, status: string) => {
    try {
      await Network.request({
        url: `/api/invoices/${id}/status`,
        method: 'POST',
        data: { status },
      });
      Taro.showToast({ title: '状态更新成功', icon: 'success' });
      loadInvoices();
    } catch (error) {
      console.error('状态更新失败:', error);
      Taro.showToast({ title: '状态更新失败', icon: 'none' });
    }
  };

  const filteredInvoices = invoices.filter(invoice =>
    invoice.invoice_no?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    invoice.orders?.order_no?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <View className="min-h-screen bg-gray-50">
      <View className="bg-white shadow-sm border-b border-gray-200">
        <View className="max-w-7xl mx-auto px-4 py-4">
          <View className="flex items-center justify-between">
            <View>
              <Text className="text-xl font-semibold text-gray-900">开票回款</Text>
              <Text className="text-sm text-gray-500 mt-1">管理发票和回款</Text>
            </View>
            <Button
              onClick={() => {
                setEditingInvoice(null);
                setFormData({
                  order_id: 0,
                  invoice_no: '',
                  invoice_amount: 0,
                  assigned_to: '',
                  remark: '',
                });
                setShowDialog(true);
              }}
            >
              <Plus size={14} color="#FFFFFF" />
              <Text className="ml-2">新增发票</Text>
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
                placeholder="搜索发票号或订单号..."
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
        ) : filteredInvoices.length === 0 ? (
          <Card>
            <CardContent className="p-8">
              <View className="flex flex-col items-center justify-center">
                <FileText size={48} color="#9CA3AF" className="mb-2" />
                <Text className="text-gray-500">暂无发票数据</Text>
              </View>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ScrollView scrollY className="h-[600px]">
                <View className="divide-y divide-gray-200">
                  {filteredInvoices.map((invoice) => (
                    <View key={invoice.id} className="p-4 hover:bg-gray-50">
                      <View className="flex items-center justify-between">
                        <View className="flex-1">
                          <View className="flex items-center gap-2 mb-2">
                            <Text className="text-base font-medium text-gray-900">
                              {invoice.invoice_no || `发票 #${invoice.id}`}
                            </Text>
                            <Badge className={STATUS_MAP[invoice.status]?.color || 'bg-gray-100 text-gray-700'}>
                              <Text>{STATUS_MAP[invoice.status]?.label || invoice.status}</Text>
                            </Badge>
                          </View>
                          <View className="flex items-center gap-4 text-sm text-gray-500">
                            <Text>订单: {invoice.orders?.order_no || invoice.order_id}</Text>
                            <Text>金额: ¥{invoice.invoice_amount}</Text>
                            {invoice.invoice_date && <Text>开票: {new Date(invoice.invoice_date).toLocaleDateString()}</Text>}
                            {invoice.paid_date && <Text>收款: {new Date(invoice.paid_date).toLocaleDateString()}</Text>}
                          </View>
                        </View>
                        <View className="flex items-center gap-2">
                          {invoice.status === 'unpaid' && (
                            <Button size="sm" onClick={() => handleStatusChange(invoice.id, 'paid')}>
                              <Text>收款</Text>
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDelete(invoice.id)}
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
                <Text>{editingInvoice ? '编辑发票' : '新增发票'}</Text>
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
                <Text className="text-sm text-gray-700 mb-1">发票号</Text>
                <Input
                  value={formData.invoice_no}
                  onInput={(e) => setFormData({ ...formData, invoice_no: e.detail.value })}
                  placeholder="输入发票号"
                />
              </View>
              <View>
                <Text className="text-sm text-gray-700 mb-1">金额</Text>
                <Input
                  type="number"
                  value={String(formData.invoice_amount)}
                  onInput={(e) => setFormData({ ...formData, invoice_amount: Number(e.detail.value) })}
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
export default function WebInvoices() {
  return (
    <WebLayout>
      <WebInvoicesContent />
    </WebLayout>
  )
}
