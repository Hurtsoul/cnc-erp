import { View, Text, Image } from '@tarojs/components';
import { ensurePrivacyAuthorized } from '@/utils/privacy'
import { useState, useEffect } from 'react';
import Taro, { usePullDownRefresh } from '@tarojs/taro';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { QrCode, Download, Printer, Monitor, Copy } from 'lucide-react-taro';
import { withPageBoundary } from '@/components/common/with-page-boundary';

interface MachineQrcode {
  machineId: number;
  machineNo: string;
  machineName: string;
  qrcodeDataUrl: string;
  weappQrcodeUrl: string | null;
  sceneParam: string;
}

const QrcodePage = () => {
  const [qrcodes, setQrcodes] = useState<MachineQrcode[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // 加载失败的二维码机台ID集合（兜底展示，避免页面报错）
  const [failedIds, setFailedIds] = useState<Set<number>>(new Set());

  // 构建下载完整 URL（相对路径在 H5 走当前域，小程序由 Network 补 PROJECT_DOMAIN）
  const getDownloadUrl = (machineId: number) => `/api/qrcode/download/${machineId}`;

  // H5：触发浏览器下载
  const downloadOnH5 = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // 保存二维码：小程序存相册，H5 浏览器下载
  const handleSaveToAlbum = async (qrcode: MachineQrcode) => {
    const env = Taro.getEnv();
    const isMiniApp = env === Taro.ENV_TYPE.WEAPP || env === Taro.ENV_TYPE.TT;

    // H5 端：直接走浏览器下载
    if (!isMiniApp) {
      try {
        Taro.showLoading({ title: '正在下载...', mask: true });
        downloadOnH5(getDownloadUrl(qrcode.machineId));
        Taro.hideLoading();
        Taro.showToast({ title: '已开始下载', icon: 'success' });
      } catch (err) {
        Taro.hideLoading();
        console.error('H5 下载失败:', err);
        Taro.showToast({ title: '下载失败，请重试', icon: 'none' });
      }
      return;
    }

    // 小程序端：先确保相册授权
    try {
      const authRes = await Taro.getSetting();
      if (authRes.authSetting['scope.writePhotosAlbum'] === false) {
        Taro.showModal({
          title: '需要授权',
          content: '保存图片到相册需要您的授权，请在设置中开启"保存到相册"权限。',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) Taro.openSetting();
          }
        });
        return;
      }
    } catch {
      // getSetting 失败不阻塞，继续尝试下载
    }

    try {
      Taro.showLoading({ title: '正在保存...', mask: true });

      // 小程序：downloadFile 需在 downloadFile 合法域名内；代理接口返回正确的图片 Content-Type
      const downloadRes = await Network.downloadFile({
        url: getDownloadUrl(qrcode.machineId)
      });

      if (downloadRes.statusCode !== 200 || !downloadRes.tempFilePath) {
        throw new Error(`download status ${downloadRes.statusCode}`);
      }

      // 相册写入属隐私接口：先确认用户已同意隐私指引
      const privacyOk = await ensurePrivacyAuthorized('保存图片到相册')
      if (!privacyOk) {
        Taro.hideLoading();
        return;
      }

      await Taro.saveImageToPhotosAlbum({ filePath: downloadRes.tempFilePath });

      Taro.hideLoading();
      Taro.showToast({ title: '已保存到相册', icon: 'success' });
    } catch (err) {
      Taro.hideLoading();
      console.error('保存失败:', err);

      if (err && typeof err === 'object' && 'errMsg' in err) {
        const errMsg = (err.errMsg as string) || '';

        // 隐私授权拒绝
        if (errMsg.includes('auth deny') || errMsg.includes('auth denied') || errMsg.includes('authorize')) {
          Taro.showModal({
            title: '需要授权',
            content: '保存图片到相册需要您的授权，请在设置中开启"保存到相册"权限。',
            confirmText: '去设置',
            success: (res) => {
              if (res.confirm) Taro.openSetting();
            }
          });
          return;
        }

        // 下载失败（多半是域名未配置）
        if (errMsg.includes('downloadFile:fail') || errMsg.includes('download status')) {
          Taro.showModal({
            title: '下载失败',
            content: '无法下载二维码图片，请确认已在小程序后台配置 downloadFile 合法域名，或稍后再试。',
            showCancel: false
          });
          return;
        }
      }

      Taro.showToast({ title: '保存失败，请重试', icon: 'none' });
    }
  };

  // 复制到剪贴板
  const handleCopyToClipboard = async (text: string, machineNo: string) => {
    try {
      await Taro.setClipboardData({ data: text });
      // 延迟显示提示（等待复制完成）
      setTimeout(() => {
        Taro.showModal({
          title: '路径已复制',
          content: `机台: ${machineNo}\n页面路径: ${text}\n\n已配置好微信小程序码，可直接下载打印使用。`,
          showCancel: false
        });
      }, 300);
    } catch (err) {
      console.error('复制失败:', err);
      // 检查是否是用户拒绝授权
      if (err && typeof err === 'object' && 'errMsg' in err) {
        const errMsg = (err.errMsg as string) || '';
        if (errMsg.includes('auth deny') || errMsg.includes('auth denied')) {
          Taro.showModal({
            title: '需要授权',
            content: '复制到剪贴板需要您的授权，请在设置中开启相关权限。',
            confirmText: '去设置',
            success: (res) => {
              if (res.confirm) {
                Taro.openSetting();
              }
            }
          });
          return;
        }
      }
      Taro.showToast({ title: '复制失败', icon: 'none' });
    }
  };

  useEffect(() => {
    loadAllQrcodes();
  }, []);

  // 下拉刷新
  usePullDownRefresh(async () => {
    await loadAllQrcodes();
    Taro.stopPullDownRefresh();
  });

  const loadAllQrcodes = async () => {
    setIsLoading(true);
    try {
      const res = await Network.request({
        url: '/api/qrcode/all',
        method: 'GET'
      });
      
      
      if (res.data?.data) {
        setQrcodes(res.data.data);
      }
    } catch (error) {
      console.error('加载二维码失败:', error);
      Taro.showToast({
        title: '加载失败',
        icon: 'none'
      });
    } finally {
      setIsLoading(false);
    }
  };

  // 打印提示
  const handlePrintTip = () => {
    Taro.showModal({
      title: '使用说明',
      content: '【微信直接扫码】\n1. 下载并打印二维码贴在对应机台上\n2. 用微信直接扫码即可进入小程序\n3. 自动弹出上机确认框\n4. 确认后自动上班并上机\n\n【小程序内扫码】\n小程序内扫码功能已移除，请使用微信直接扫码\n\n【注意事项】\n• 建议尺寸：5cm x 5cm\n• 材质建议选择防水贴纸',
      showCancel: false,
      confirmText: '知道了'
    });
  };

  // 复制小程序码路径
  const handleCopyPath = (sceneParam: string, machineNo: string) => {
    const path = `pages/index/index?${sceneParam}`;
    handleCopyToClipboard(path, machineNo);
  };

  // 长按保存提示
  const handleLongPressTip = (qrcode: MachineQrcode) => {
    Taro.showModal({
      title: '保存二维码',
      content: `机台: ${qrcode.machineNo}\n\n点击"下载"按钮将二维码保存到手机相册，然后可以打印贴在机台上。`,
      confirmText: '立即下载',
      cancelText: '取消',
      success: (res) => {
        if (res.confirm) {
          handleSaveToAlbum(qrcode);
        }
      }
    });
  };

  if (isLoading) {
    return (
      <View className="min-h-full bg-gray-50 p-4 flex items-center justify-center">
        <Text className="text-gray-400">加载中...</Text>
      </View>
    );
  }

  return (
    <View className="min-h-full bg-gray-50 p-4 pb-20">
      {/* 顶部说明 */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <View className="flex items-center gap-2 mb-2">
            <QrCode size={20} color="#1E40AF" />
            <Text className="text-lg font-bold text-blue-800">机台二维码管理</Text>
          </View>
          <Text className="text-sm text-gray-500 block mb-3">
            共 {qrcodes.length} 台设备。微信扫码进入小程序并自动上机。
          </Text>
          
          <View className="flex gap-2">
            <Button 
              size="sm" 
              variant="outline"
              onClick={handlePrintTip}
            >
              <Printer size={16} color="#6B7280" />
              <Text className="ml-1">使用说明</Text>
            </Button>
          </View>
        </CardContent>
      </Card>

      {/* 二维码网格 */}
      <View className="grid grid-cols-2 gap-3">
        {qrcodes.map((qrcode) => (
          <Card key={qrcode.machineId} className="overflow-hidden">
            <CardContent className="p-3">
              {/* 二维码图片 - 长按可保存 */}
              <View 
                className="flex justify-center mb-3"
                onLongPress={() => handleLongPressTip(qrcode)}
              >
                {failedIds.has(qrcode.machineId) ? (
                  <View className="flex justify-center items-center w-32 h-32 bg-gray-50 rounded">
                    <Text className="text-xs text-gray-400 text-center block">二维码生成失败{'\n'}下拉刷新重试</Text>
                  </View>
                ) : (
                  <Image
                    src={qrcode.weappQrcodeUrl || qrcode.qrcodeDataUrl}
                    className="w-32 h-32"
                    mode="aspectFit"
                    onError={() => {
                      console.error('二维码图片加载失败:', qrcode.machineNo);
                      setFailedIds(prev => new Set(prev).add(qrcode.machineId));
                    }}
                  />
                )}
              </View>
              
              {/* 机台信息 */}
              <View className="text-center mb-3">
                <View className="flex items-center justify-center gap-1 mb-1">
                  <Monitor size={14} color="#1E40AF" />
                  <Text className="text-sm font-bold text-blue-800">{qrcode.machineNo}</Text>
                </View>
                <Text className="text-xs text-gray-500 block">{qrcode.machineName}</Text>
                {/* 显示scene参数 */}
                <Text className="text-xs text-green-600 block mt-1">scene: {qrcode.sceneParam}</Text>
              </View>
              
              {/* 按钮组 */}
              <View className="flex gap-2">
                <Button 
                  size="sm" 
                  className="flex-1"
                  onClick={() => handleSaveToAlbum(qrcode)}
                >
                  <Download size={14} color="#FFFFFF" />
                  <Text className="ml-1">下载</Text>
                </Button>
                <Button 
                  size="sm" 
                  variant="outline"
                  className="flex-1"
                  onClick={() => handleCopyPath(qrcode.sceneParam, qrcode.machineNo)}
                >
                  <Copy size={14} color="#6B7280" />
                  <Text className="ml-1">复制</Text>
                </Button>
              </View>
            </CardContent>
          </Card>
        ))}
      </View>

      {/* 空状态 */}
      {qrcodes.length === 0 && !isLoading && (
        <Card>
          <CardContent className="p-8 text-center">
            <QrCode size={48} color="#9CA3AF" />
            <Text className="text-gray-400 block mt-4">暂无二维码数据</Text>
            <Text className="text-gray-300 text-xs block mt-2">请先在机台管理中添加机台</Text>
          </CardContent>
        </Card>
      )}
    </View>
  );
};

export default withPageBoundary(QrcodePage, '机台二维码页面渲染出错');