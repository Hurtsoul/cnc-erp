import { View, Text } from '@tarojs/components';
import { useState, useEffect, useCallback } from 'react';
import Taro from '@tarojs/taro';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { ChevronDown, LifeBuoy, MessageSquarePlus, Inbox } from 'lucide-react-taro';
import { Network } from '@/network';
import { withPageBoundary } from '@/components/common/with-page-boundary';
import {
  HELP_GROUPS,
  FEEDBACK_TYPES,
  FEEDBACK_TYPE_LABEL,
  type FeedbackTypeValue,
} from './help-content';

interface FeedbackRecord {
  id: number;
  type: string;
  content: string;
  contact: string | null;
  status: string;
  reply: string | null;
  created_at: string;
}

const MAX_CONTENT = 500;

const STATUS_META: Record<string, { label: string; className: string }> = {
  pending: { label: '待处理', className: 'bg-amber-100 text-amber-700' },
  processing: { label: '处理中', className: 'bg-blue-100 text-blue-700' },
  resolved: { label: '已回复', className: 'bg-green-100 text-green-700' },
  closed: { label: '已关闭', className: 'bg-gray-200 text-gray-600' },
};

function formatFeedbackTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const p = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const HelpFeedbackPage = () => {
  const [tab, setTab] = useState<'help' | 'feedback'>('help');
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const [feedbackType, setFeedbackType] = useState<FeedbackTypeValue>('suggestion');
  const [content, setContent] = useState('');
  const [contact, setContact] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState<FeedbackRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const toggleItem = (key: string) => {
    setOpenMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const loadHistory = useCallback(async () => {
    const userInfo = Taro.getStorageSync('userInfo');
    if (!userInfo?.id) return;
    setLoadingHistory(true);
    try {
      const res = await Network.request({
        url: `/api/feedback?employee_id=${userInfo.id}`,
      });
      const list = Array.isArray(res.data) ? res.data : res.data?.data;
      setHistory(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error('[帮助与反馈] 获取历史失败:', err);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'feedback') {
      loadHistory();
    }
  }, [tab, loadHistory]);

  const handleSubmit = async () => {
    const trimmed = content.trim();
    if (!trimmed) {
      Taro.showToast({ title: '请填写反馈内容', icon: 'none' });
      return;
    }
    if (trimmed.length > MAX_CONTENT) {
      Taro.showToast({ title: `内容不超过${MAX_CONTENT}字`, icon: 'none' });
      return;
    }
    const userInfo = Taro.getStorageSync('userInfo');
    if (!userInfo?.id) {
      Taro.showToast({ title: '登录已过期，请重新登录', icon: 'none' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await Network.request({
        url: '/api/feedback',
        method: 'POST',
        data: {
          employee_id: userInfo.id,
          type: feedbackType,
          content: trimmed,
          contact: contact.trim() || null,
        },
      });
      console.log('[帮助与反馈] 提交响应:', res.data);
      Taro.showToast({ title: '提交成功，感谢反馈', icon: 'success' });
      setContent('');
      setContact('');
      setFeedbackType('suggestion');
      loadHistory();
    } catch (err) {
      console.error('[帮助与反馈] 提交失败:', err);
      Taro.showToast({ title: '提交失败，请稍后重试', icon: 'none' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="min-h-screen bg-gray-50">
      {/* 顶部 Tabs */}
      <View className="bg-white px-4 pt-4 pb-3 sticky top-0 z-10 border-b border-gray-100">
        <View className="flex bg-gray-100 rounded-lg p-1">
          <View
            onClick={() => setTab('help')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-md text-sm font-medium transition-colors ${
              tab === 'help' ? 'bg-white text-blue-800 shadow-sm' : 'text-gray-500'
            }`}
          >
            <LifeBuoy size={16} color={tab === 'help' ? '#1E40AF' : '#6B7280'} />
            <Text className="block">使用帮助</Text>
          </View>
          <View
            onClick={() => setTab('feedback')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-md text-sm font-medium transition-colors ${
              tab === 'feedback' ? 'bg-white text-blue-800 shadow-sm' : 'text-gray-500'
            }`}
          >
            <MessageSquarePlus size={16} color={tab === 'feedback' ? '#1E40AF' : '#6B7280'} />
            <Text className="block">意见反馈</Text>
          </View>
        </View>
      </View>

      {tab === 'help' ? (
        <View className="px-4 py-4 pb-10 space-y-3">
          {HELP_GROUPS.map((group) => (
            <Card key={group.id} className="overflow-hidden">
              <CardContent className="p-0">
                <View className="px-4 pt-3 pb-2">
                  <Text className="block text-sm font-semibold text-blue-800">{group.title}</Text>
                </View>
                <View className="divide-y divide-gray-100">
                  {group.items.map((item, idx) => {
                    const key = `${group.id}-${idx}`;
                    const open = !!openMap[key];
                    return (
                      <View key={key}>
                        <View
                          onClick={() => toggleItem(key)}
                          className="flex items-center justify-between px-4 py-3"
                        >
                          <Text className="block flex-1 text-sm text-gray-800 pr-3">
                            {item.question}
                          </Text>
                          <ChevronDown
                            size={18}
                            color="#9CA3AF"
                            className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
                          />
                        </View>
                        {open && (
                          <View className="px-4 pb-4">
                            <View className="space-y-3">
                              {item.steps.map((step, sIdx) => (
                                <View key={sIdx} className="flex gap-3">
                                  <View className="flex-shrink-0 w-5 h-5 rounded-full bg-blue-50 flex items-center justify-center mt-1">
                                    <Text className="block text-xs font-semibold text-blue-700">
                                      {sIdx + 1}
                                    </Text>
                                  </View>
                                  <View className="flex-1">
                                    <Text className="block text-sm text-gray-800">{step.title}</Text>
                                    {step.desc && (
                                      <Text className="block text-xs text-gray-500 mt-1 leading-relaxed">
                                        {step.desc}
                                      </Text>
                                    )}
                                  </View>
                                </View>
                              ))}
                            </View>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              </CardContent>
            </Card>
          ))}
          <View className="h-6" />
        </View>
      ) : (
        <View className="px-4 py-4 pb-10 space-y-4">
          {/* 反馈表单 */}
          <Card>
            <CardContent className="p-4 space-y-4">
              {/* 类型选择 */}
              <View>
                <Text className="block text-sm font-medium text-gray-800 mb-2">反馈类型</Text>
                <View className="flex flex-wrap gap-2">
                  {FEEDBACK_TYPES.map((item) => {
                    const active = feedbackType === item.value;
                    return (
                      <View
                        key={item.value}
                        onClick={() => setFeedbackType(item.value)}
                        className={`px-4 py-2 rounded-full text-sm border transition-colors ${
                          active
                            ? 'bg-blue-800 border-blue-800 text-white'
                            : 'bg-white border-gray-200 text-gray-600'
                        }`}
                      >
                        <Text className="block">{item.label}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>

              {/* 反馈内容 */}
              <View>
                <Text className="block text-sm font-medium text-gray-800 mb-2">
                  问题描述 <Text className="text-red-500">*</Text>
                </Text>
                <View className="bg-gray-50 rounded-xl p-3">
                  <Textarea
                    style={{ width: '100%', minHeight: '120px', backgroundColor: 'transparent' }}
                    placeholder="请描述你遇到的问题或建议，便于我们改进…"
                    maxlength={MAX_CONTENT}
                    value={content}
                    onInput={(e) => setContent(e.detail.value)}
                  />
                </View>
                <View className="flex justify-end mt-1">
                  <Text className="block text-xs text-gray-400">
                    {content.length}/{MAX_CONTENT}
                  </Text>
                </View>
              </View>

              {/* 联系方式 */}
              <View>
                <Text className="block text-sm font-medium text-gray-800 mb-2">
                  联系方式 <Text className="text-gray-400 font-normal">（选填）</Text>
                </Text>
                <View className="bg-gray-50 rounded-xl px-3 py-3">
                  <Input
                    className="w-full bg-transparent text-sm"
                    style={{ width: '100%' }}
                    placeholder="手机号 / 微信，方便我们联系你"
                    maxlength={50}
                    value={contact}
                    onInput={(e) => setContact(e.detail.value)}
                  />
                </View>
              </View>

              <Button
                className="w-full bg-blue-800 text-white"
                disabled={submitting}
                onClick={handleSubmit}
              >
                <Text className="block">{submitting ? '提交中…' : '提交反馈'}</Text>
              </Button>
            </CardContent>
          </Card>

          {/* 我的反馈历史 */}
          <View>
            <Text className="block text-sm font-semibold text-gray-800 mb-2">我的反馈</Text>
            {loadingHistory ? (
              <View className="space-y-3">
                <Skeleton className="h-20 w-full rounded-xl" />
                <Skeleton className="h-20 w-full rounded-xl" />
              </View>
            ) : history.length === 0 ? (
              <View className="flex flex-col items-center justify-center py-10">
                <Inbox size={40} color="#D1D5DB" />
                <Text className="block text-sm text-gray-400 mt-2">暂无反馈记录</Text>
              </View>
            ) : (
              <View className="space-y-3">
                {history.map((record) => {
                  const meta = STATUS_META[record.status] || STATUS_META.pending;
                  return (
                    <Card key={record.id}>
                      <CardContent className="p-4">
                        <View className="flex items-center justify-between mb-2">
                          <View className="flex items-center gap-2">
                            <Badge className="bg-gray-100 text-gray-600">
                              {FEEDBACK_TYPE_LABEL[record.type] || '其他'}
                            </Badge>
                            <Badge className={meta.className}>{meta.label}</Badge>
                          </View>
                          <Text className="block text-xs text-gray-400">
                            {formatFeedbackTime(record.created_at)}
                          </Text>
                        </View>
                        <Text className="block text-sm text-gray-800 leading-relaxed">
                          {record.content}
                        </Text>
                        {record.contact && (
                          <Text className="block text-xs text-gray-400 mt-2">
                            联系方式：{record.contact}
                          </Text>
                        )}
                        {record.reply && (
                          <View className="mt-3 bg-green-50 rounded-lg p-3">
                            <Text className="block text-xs font-medium text-green-700 mb-1">
                              回复
                            </Text>
                            <Text className="block text-sm text-gray-700 leading-relaxed">
                              {record.reply}
                            </Text>
                          </View>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
              </View>
            )}
          </View>
          <View className="h-6" />
        </View>
      )}
    </View>
  );
};

export default withPageBoundary(HelpFeedbackPage, '帮助与反馈页面渲染出错');
