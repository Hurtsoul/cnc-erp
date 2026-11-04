import { View, Text } from '@tarojs/components';
import { useState, useEffect, useCallback } from 'react';
import Taro from '@tarojs/taro';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Network } from '@/network';
import { getTodayBeijing } from '@/utils/time';

interface NotificationSettings {
  id?: number;
  admin_email?: string;
  admin_name?: string;
  send_time?: string;
  is_active?: boolean;
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_pass?: string;
  smtp_pass_configured?: boolean;
  smtp_secure?: boolean;
  webhook_url?: string;
  report_type?: 'daily' | 'weekly';
  daily_content?: string[];
  weekly_content?: string[];
  // 设备运行报表邮件配置
  equipment_report_email?: string;
  equipment_report_time?: string;
  equipment_report_active?: boolean;
  equipment_report_days?: number;
}

interface NotifySettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * 通知设置对话框：自洽封装日报/周报的发送方式、内容选项、SMTP/企业微信机器人/设备报表邮件配置。
 */
export default function NotifySettingsDialog({ open, onOpenChange }: NotifySettingsDialogProps) {
  const [notifySettings, setNotifySettings] = useState<NotificationSettings | null>(null);
  const [savingNotify, setSavingNotify] = useState(false);

  const updateNotifyField = useCallback((key: string, value: string | number | boolean) => {
    if (!notifySettings) return;
    setNotifySettings(prev => prev ? { ...prev, [key]: value } : prev);
  }, [notifySettings]);

  // 获取通知设置
  const fetchNotificationSettings = async () => {
    try {
      const res = await Network.request({
        url: '/api/notification/settings'
      });
      if (res.data?.data) {
        setNotifySettings(res.data.data);
      }
    } catch (error) {
      console.error('获取通知设置失败:', error);
    }
  };

  // 打开时加载设置
  useEffect(() => {
    if (open) {
      fetchNotificationSettings();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 保存通知设置
  const saveNotificationSettings = async () => {
    if (!notifySettings) return;
    setSavingNotify(true);
    try {
      await Network.request({
        url: '/api/notification/settings',
        method: 'POST',
        data: notifySettings
      });
      Taro.showToast({ title: '保存成功', icon: 'success' });
      onOpenChange(false);
    } catch (error) {
      console.error('保存通知设置失败:', error);
      Taro.showToast({ title: '保存失败', icon: 'error' });
    } finally {
      setSavingNotify(false);
    }
  };

  // 手动发送日报（发送前自动保存配置）
  const sendDailyReport = async () => {
    try {
      if (notifySettings?.smtp_host || notifySettings?.smtp_user) {
        Taro.showToast({ title: '先保存配置...', icon: 'loading' });
        setSavingNotify(true);
        await Network.request({
          url: '/api/notification/settings',
          method: 'POST',
          data: notifySettings
        });
        setSavingNotify(false);
      }
      const res = await Network.request({
        url: '/api/notification/send-report',
        method: 'POST'
      });
      if (res.data?.success) {
        Taro.showToast({ title: '发送成功', icon: 'success' });
      } else {
        Taro.showToast({ title: res.data?.msg || '发送失败', icon: 'none' });
      }
    } catch (error) {
      console.error('发送日报失败:', error);
      Taro.showToast({ title: '发送失败', icon: 'error' });
    }
  };

  // 手动发送设备运行报表（发送前自动保存配置）
  const sendEquipmentReport = async () => {
    try {
      if (notifySettings?.smtp_host || notifySettings?.smtp_user) {
        Taro.showToast({ title: '先保存配置...', icon: 'loading' });
        setSavingNotify(true);
        await Network.request({
          url: '/api/notification/settings',
          method: 'POST',
          data: notifySettings
        });
        setSavingNotify(false);
      }
      Taro.showToast({ title: '正在发送...', icon: 'loading' });
      const res = await Network.request({
        url: '/api/notification/send-equipment-report',
        method: 'POST',
        data: { date: getTodayBeijing().split(' ')[0] }
      });
      if (res.data?.success) {
        Taro.showToast({ title: '设备报表发送成功', icon: 'success' });
      } else {
        Taro.showToast({ title: res.data?.msg || '发送失败', icon: 'none' });
      }
    } catch (error) {
      console.error('发送设备报表失败:', error);
      Taro.showToast({ title: '发送失败', icon: 'error' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>通知设置</DialogTitle>
          <DialogDescription>
            配置日报/周报的发送方式和内容
          </DialogDescription>
        </DialogHeader>
        {notifySettings && (
        <View className="space-y-4">
          {/* 报告类型选择 */}
          <View>
            <Label className="text-sm mb-2">报告类型</Label>
            <View className="flex flex-row gap-2">
              <Button
                size="sm"
                variant={notifySettings.report_type === 'daily' ? 'default' : 'outline'}
                onClick={() => setNotifySettings({ ...notifySettings, report_type: 'daily' })}
              >
                <Text className="text-xs">日报</Text>
              </Button>
              <Button
                size="sm"
                variant={notifySettings.report_type === 'weekly' ? 'default' : 'outline'}
                onClick={() => setNotifySettings({ ...notifySettings, report_type: 'weekly' })}
              >
                <Text className="text-xs">周报</Text>
              </Button>
            </View>
          </View>

          {/* 日报内容选项 */}
          {notifySettings.report_type === 'daily' && (
            <View>
              <Label className="text-sm mb-2">日报内容（可多选）</Label>
              <View className="space-y-2">
                {[
                  { key: 'production', label: '生产日报', desc: '订单产量、出勤工时、异常处理' },
                  { key: 'material', label: '物料日报', desc: '原料领用、消耗、库存、损耗' },
                  { key: 'equipment', label: '设备日报', desc: '设备运行、停机、故障维修' },
                  { key: 'attendance', label: '人员考勤日报', desc: '出勤、请假、迟到、加班' }
                ].map(item => (
                  <View key={item.key} className="flex items-start p-2 bg-gray-50 rounded-lg">
                    <Checkbox
                      checked={notifySettings.daily_content?.includes(item.key) ?? true}
                      onCheckedChange={(checked) => {
                        const current = notifySettings.daily_content || ['production', 'material', 'equipment', 'attendance'];
                        const updated = checked
                          ? [...current, item.key]
                          : current.filter(k => k !== item.key);
                        setNotifySettings({ ...notifySettings, daily_content: updated });
                      }}
                    />
                    <View className="ml-2 flex-1">
                      <Text className="text-sm font-medium">{item.label}</Text>
                      <Text className="text-xs text-gray-500">{item.desc}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* 周报内容选项 */}
          {notifySettings.report_type === 'weekly' && (
            <View>
              <Label className="text-sm mb-2">周报内容（可多选）</Label>
              <View className="space-y-2">
                {[
                  { key: 'production_summary', label: '生产汇总', desc: '周产量、达成率、产能对比' },
                  { key: 'material_stock', label: '物料&库存', desc: '消耗、损耗率、库存、待采购' },
                  { key: 'equipment_oee', label: '设备&稼动', desc: '稼动率、OEE、故障统计' },
                  { key: 'personnel_perf', label: '人员&绩效', desc: '出勤、异动、绩效数据' }
                ].map(item => (
                  <View key={item.key} className="flex items-start p-2 bg-gray-50 rounded-lg">
                    <Checkbox
                      checked={notifySettings.weekly_content?.includes(item.key) ?? true}
                      onCheckedChange={(checked) => {
                        const current = notifySettings.weekly_content || ['production_summary', 'material_stock', 'equipment_oee', 'personnel_perf'];
                        const updated = checked
                          ? [...current, item.key]
                          : current.filter(k => k !== item.key);
                        setNotifySettings({ ...notifySettings, weekly_content: updated });
                      }}
                    />
                    <View className="ml-2 flex-1">
                      <Text className="text-sm font-medium">{item.label}</Text>
                      <Text className="text-xs text-gray-500">{item.desc}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* SMTP邮件服务器配置 */}
          <View className="bg-purple-50 rounded-lg p-3 border border-purple-200">
            <View className="flex flex-row items-center mb-2">
              <Text className="text-sm font-bold text-purple-700">SMTP邮件服务器</Text>
              <Text className="text-xs text-purple-500 ml-2">必填</Text>
            </View>
            <Text className="text-xs text-gray-500 mb-2">
              配置SMTP服务才能发送邮件（QQ邮箱用smtp.qq.com，163用smtp.163.com）
            </Text>
            <View className="space-y-2">
              <View>
                <Label className="text-xs mb-1">服务器地址</Label>
                <Input
                  placeholder="smtp.qq.com"
                  value={notifySettings?.smtp_host || ''}
                  onInput={(e) => updateNotifyField('smtp_host', e.detail.value)}
                />
              </View>
              <View className="flex flex-row gap-2">
                <View className="flex-1">
                  <Label className="text-xs mb-1">端口</Label>
                  <Input
                    type="number"
                    placeholder="465"
                    value={notifySettings?.smtp_port?.toString() || '465'}
                    onInput={(e) => updateNotifyField('smtp_port', parseInt(e.detail.value) || 465)}
                  />
                </View>
                <View className="flex-1">
                  <Label className="text-xs mb-1">加密</Label>
                  <View className="flex flex-row gap-1 mt-1">
                    <Button
                      size="sm"
                      variant={notifySettings?.smtp_secure ? 'default' : 'outline'}
                      onClick={() => updateNotifyField('smtp_secure', true)}
                    >
                      <Text className="text-xs">SSL</Text>
                    </Button>
                    <Button
                      size="sm"
                      variant={!notifySettings?.smtp_secure ? 'default' : 'outline'}
                      onClick={() => updateNotifyField('smtp_secure', false)}
                    >
                      <Text className="text-xs">TLS</Text>
                    </Button>
                  </View>
                </View>
              </View>
              <View>
                <Label className="text-xs mb-1">发件邮箱</Label>
                <Input
                  placeholder="your@qq.com"
                  value={notifySettings?.smtp_user || ''}
                  onInput={(e) => updateNotifyField('smtp_user', e.detail.value)}
                />
              </View>
              <View>
                <Label className="text-xs mb-1">授权码/密码</Label>
                <Input
                  password
                  placeholder={notifySettings?.smtp_pass_configured ? '已配置，留空则不修改' : '授权码'}
                  value={notifySettings?.smtp_pass || ''}
                  onInput={(e) => updateNotifyField('smtp_pass', e.detail.value)}
                />
                <Text className="block text-xs text-gray-400 mt-1">QQ/163邮箱需使用授权码而非密码</Text>
              </View>
            </View>
          </View>

          {/* 企业微信机器人配置 */}
          <View className="bg-green-50 rounded-lg p-3 border border-green-200">
            <View className="flex flex-row items-center mb-2">
              <Text className="text-sm font-bold text-green-700">企业微信机器人</Text>
            </View>
            <Text className="text-xs text-gray-500 mb-2">
              在企业微信群添加机器人获取Webhook地址
            </Text>
            <View>
              <Label className="text-xs mb-1">Webhook地址</Label>
              <Input
                placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxx"
                value={notifySettings?.webhook_url || ''}
                onInput={(e) => updateNotifyField('webhook_url', e.detail.value)}
              />
            </View>
          </View>

          {/* 设备运行报表邮件配置 */}
          <View className="bg-orange-50 rounded-lg p-3 border border-orange-200">
            <View className="flex flex-row items-center mb-2">
              <Text className="text-sm font-bold text-orange-700">设备运行报表邮件</Text>
            </View>
            <Text className="text-xs text-gray-500 mb-2">
              每天自动发送设备运行报表Excel到指定邮箱
            </Text>
            <View className="space-y-2">
              <View>
                <Label className="text-xs mb-1">接收邮箱</Label>
                <Input
                  placeholder="example@email.com"
                  value={notifySettings?.equipment_report_email || ''}
                  onInput={(e) => updateNotifyField('equipment_report_email', e.detail.value)}
                />
              </View>
              <View>
                <Label className="text-xs mb-1">趋势天数</Label>
                <Input
                  type="number"
                  placeholder="30"
                  value={notifySettings?.equipment_report_days ? String(notifySettings.equipment_report_days) : '30'}
                  onInput={(e) => {
                    const v = e.detail.value;
                    const days = parseInt(v, 10);
                    updateNotifyField('equipment_report_days', Number.isFinite(days) && days > 0 ? days : 30);
                  }}
                />
                <Text className="block text-xs text-gray-400 mt-1">报表趋势表最近天数范围1~90，默认30</Text>
              </View>
              <View>
                <Label className="text-xs mb-1">发送时间</Label>
                <Input
                  placeholder="18:00"
                  value={notifySettings?.equipment_report_time || ''}
                  onInput={(e) => updateNotifyField('equipment_report_time', e.detail.value)}
                />
                <Text className="text-xs text-gray-400 mt-1">格式：HH:MM，默认18:00；延后一天发送前一天数据</Text>
              </View>
              <View className="flex items-center pt-2">
                <Switch
                  checked={notifySettings?.equipment_report_active ?? false}
                  onCheckedChange={(checked) => updateNotifyField('equipment_report_active', checked)}
                />
                <Text className="ml-2 text-xs">启用设备报表邮件发送</Text>
              </View>
            </View>
          </View>

          {/* 发送设置 */}
          <View className="bg-blue-50 rounded-lg p-3 border border-blue-200">
            <Label className="text-sm mb-1">发送时间</Label>
            <Input
              placeholder={notifySettings?.report_type === 'daily' ? '18:00' : '周一 09:00'}
              value={notifySettings?.send_time || ''}
              onInput={(e) => updateNotifyField('send_time', e.detail.value)}
            />
            <Text className="text-xs text-gray-400 mt-1">
              {notifySettings.report_type === 'daily' ? '格式：HH:MM，默认18:00' : '格式：周X HH:MM，默认周一09:00'}
            </Text>
          </View>

          {/* 启用开关 */}
          <View className="flex items-center p-2 bg-gray-50 rounded-lg">
            <Switch
              checked={notifySettings.is_active ?? true}
              onCheckedChange={(checked) => setNotifySettings({ ...notifySettings, is_active: checked })}
            />
            <Text className="ml-2 text-sm">启用自动发送</Text>
          </View>
        </View>
        )}
        <DialogFooter className="flex flex-row gap-2 mt-2">
          <Button variant="outline" size="sm" onClick={sendDailyReport}>
            <Text className="text-xs">发送日报</Text>
          </Button>
          <Button variant="outline" size="sm" className="bg-orange-100 border-orange-300" onClick={sendEquipmentReport}>
            <Text className="text-xs text-orange-700">发送设备报表</Text>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            <Text className="text-xs">取消</Text>
          </Button>
          <Button size="sm" onClick={saveNotificationSettings} disabled={savingNotify}>
            <Text className="text-xs">{savingNotify ? '保存中...' : '保存'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}