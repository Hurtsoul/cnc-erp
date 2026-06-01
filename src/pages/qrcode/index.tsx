import { View, Text, Image } from '@tarojs/components';
import { useState, useEffect } from 'react';
import Taro from '@tarojs/taro';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { QrCode, Download, Printer, Monitor, ScanLine } from 'lucide-react-taro';

interface MachineQrcode {
  machineId: number;
  machineNo: string;
  machineName: string;
  qrcodeContent: string;
  qrcodeDataUrl: string;
}

const QrcodePage = () => {
  const [qrcodes, setQrcodes] = useState<MachineQrcode[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // 检测是否在小程序环境
  const isMiniApp = Taro.getEnv() === Taro.ENV_TYPE.WEAPP || Taro.getEnv() === Taro.ENV_TYPE.TT;

  useEffect(() => {
    loadAllQrcodes();
  }, []);

  const loadAllQrcodes = async () => {
    setIsLoading(true);
    try {
      const res = await Network.request({
        url: '/api/qrcode/all',
        method: 'GET'
      });
      
      console.log('加载二维码响应:', res.data);
      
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

  // 下载单个二维码
  const handleDownloadQrcode = (qrcode: MachineQrcode) => {
    // 在小程序中，保存到相册
    if (isMiniApp) {
      // 从 Data URL 提取 base64 数据
      const base64Data = qrcode.qrcodeDataUrl.split(',')[1];
      const filePath = `${Taro.env.USER_DATA_PATH}/${qrcode.machineNo}.png`;
      
      // 写入文件
      Taro.getFileSystemManager().writeFile({
        filePath,
        data: base64Data,
        encoding: 'base64',
        success: () => {
          // 保存到相册
          Taro.saveImageToPhotosAlbum({
            filePath,
            success: () => {
              Taro.showToast({
                title: '已保存到相册',
                icon: 'success'
              });
            },
            fail: (err) => {
              console.error('保存到相册失败:', err);
              Taro.showToast({
                title: '保存失败',
                icon: 'none'
              });
            }
          });
        },
        fail: (err) => {
          console.error('写入文件失败:', err);
          Taro.showToast({
            title: '保存失败',
            icon: 'none'
          });
        }
      });
    } else {
      // H5 环境：创建下载链接
      const link = document.createElement('a');
      link.href = qrcode.qrcodeDataUrl;
      link.download = `${qrcode.machineNo}-${qrcode.machineName}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      Taro.showToast({
        title: '下载成功',
        icon: 'success'
      });
    }
  };

  // 打印提示
  const handlePrintTip = () => {
    Taro.showModal({
      title: '使用说明',
      content: '【新版二维码 - 扫码直达】\n1. 下载并打印二维码贴在对应机台上\n2. 使用微信/抖音扫描机台二维码\n3. 自动打开小程序并弹出上机确认\n4. 确认后即可开始操作\n\n【旧版使用方式】\n• 在小程序内点击"扫码上机"按钮\n• 扫描机台上的二维码\n\n【注意事项】\n• 建议尺寸：5cm x 5cm\n• 材质建议选择防水贴纸',
      showCancel: false,
      confirmText: '知道了'
    });
  };

  // 跳转到打卡页面进行扫码
  const handleGoToScan = () => {
    Taro.switchTab({
      url: '/pages/index/index'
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
            共 {qrcodes.length} 台设备。新版二维码支持微信/抖音扫码直达，自动打开小程序并上机。
          </Text>
          
          {/* 扫码上机按钮 */}
          {isMiniApp && (
            <Button 
              className="w-full mb-3 bg-green-600"
              onClick={handleGoToScan}
            >
              <ScanLine size={18} color="#FFFFFF" />
              <Text className="ml-2 text-white font-bold">扫码上机</Text>
            </Button>
          )}
          
          <View className="flex gap-2">
            <Button 
              size="sm" 
              variant="outline"
              onClick={handlePrintTip}
            >
              <Printer size={16} color="#6B7280" />
              <Text className="ml-1">打印提示</Text>
            </Button>
          </View>
        </CardContent>
      </Card>

      {/* 二维码网格 */}
      <View className="grid grid-cols-2 gap-3">
        {qrcodes.map((qrcode) => (
          <Card key={qrcode.machineId} className="overflow-hidden">
            <CardContent className="p-3">
              {/* 二维码图片 */}
              <View className="flex justify-center mb-3">
                <Image 
                  src={qrcode.qrcodeDataUrl}
                  className="w-32 h-32"
                  mode="aspectFit"
                />
              </View>
              
              {/* 机台信息 */}
              <View className="text-center mb-3">
                <View className="flex items-center justify-center gap-1 mb-1">
                  <Monitor size={14} color="#1E40AF" />
                  <Text className="text-sm font-bold text-blue-800">{qrcode.machineNo}</Text>
                </View>
                <Text className="text-xs text-gray-500 block">{qrcode.machineName}</Text>
                <Text className="text-xs text-gray-400 block mt-1" numberOfLines={1}>
                  {qrcode.qrcodeContent}
                </Text>
              </View>
              
              {/* 下载按钮 */}
              <Button 
                size="sm" 
                className="w-full"
                onClick={() => handleDownloadQrcode(qrcode)}
              >
                <Download size={14} color="#FFFFFF" />
                <Text className="ml-1 text-white">下载</Text>
              </Button>
            </CardContent>
          </Card>
        ))}
      </View>
      
      {/* 底部提示 */}
      <View className="fixed bottom-16 left-4 right-4 p-3 bg-green-50 border border-green-200 rounded-lg">
        <Text className="text-xs text-green-800 text-center block">
          ✅ 新版二维码：微信/抖音扫描可直接打开小程序并自动上机
        </Text>
      </View>
    </View>
  );
};

export default QrcodePage;
