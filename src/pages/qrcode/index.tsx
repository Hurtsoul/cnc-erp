import { View, Text, Image } from '@tarojs/components';
import { useState, useEffect } from 'react';
import Taro from '@tarojs/taro';
import { Network } from '@/network';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { QrCode, Download, Printer, Monitor, Copy } from 'lucide-react-taro';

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
    // 使用微信小程序码URL或备用二维码
    const downloadUrl = qrcode.weappQrcodeUrl || qrcode.qrcodeDataUrl;
    
    // 在小程序中，保存到相册
    if (isMiniApp) {
      // 如果是外部URL，需要先下载
      if (qrcode.weappQrcodeUrl) {
        Network.downloadFile({
          url: downloadUrl
        }).then((res) => {
          Taro.saveImageToPhotosAlbum({
            filePath: res.tempFilePath,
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
        }).catch((err) => {
          console.error('下载失败:', err);
          Taro.showToast({
            title: '下载失败',
            icon: 'none'
          });
        });
      } else {
        // 从 Data URL 提取 base64 数据
        const base64Data = qrcode.qrcodeDataUrl.split(',')[1];
        const filePath = `${Taro.env.USER_DATA_PATH}/${qrcode.machineNo}.png`;
        
        Taro.getFileSystemManager().writeFile({
          filePath,
          data: base64Data,
          encoding: 'base64',
          success: () => {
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
      }
    } else {
      // H5 环境：创建下载链接
      const link = document.createElement('a');
      link.href = downloadUrl;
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
      content: '【微信直接扫码】\n1. 下载并打印二维码贴在对应机台上\n2. 用微信直接扫码即可进入小程序\n3. 自动弹出上机确认框\n4. 确认后自动上班并上机\n\n【小程序内扫码】\n小程序内扫码功能已移除，请使用微信直接扫码\n\n【注意事项】\n• 建议尺寸：5cm x 5cm\n• 材质建议选择防水贴纸',
      showCancel: false,
      confirmText: '知道了'
    });
  };

  // 复制小程序码路径
  const handleCopyPath = (sceneParam: string, machineNo: string) => {
    // 页面路径固定为 pages/index/index
    // scene参数使用简化ID（如 machine_id=1 代表 CNC-01）
    const path = `pages/index/index?${sceneParam}`;
    Taro.setClipboardData({
      data: path,
      success: () => {
        Taro.showModal({
          title: '路径已复制',
          content: `机台: ${machineNo}\n页面路径: ${path}\n\n已配置好微信小程序码，可直接下载打印使用。`,
          showCancel: false
        });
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
              {/* 二维码图片 - 优先显示微信小程序码 */}
              <View className="flex justify-center mb-3">
                <Image 
                  src={qrcode.weappQrcodeUrl || qrcode.qrcodeDataUrl}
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
                {/* 显示scene参数 */}
                <Text className="text-xs text-green-600 block mt-1">scene: {qrcode.sceneParam}</Text>
              </View>
              
              {/* 按钮组 */}
              <View className="flex gap-2">
                <Button 
                  size="sm" 
                  className="flex-1"
                  onClick={() => handleDownloadQrcode(qrcode)}
                >
                  <Download size={14} color="#FFFFFF" />
                  <Text className="ml-1 text-white">下载</Text>
                </Button>
                <Button 
                  size="sm" 
                  variant="outline"
                  className="flex-1"
                  onClick={() => handleCopyPath(qrcode.sceneParam, qrcode.machineNo)}
                >
                  <Copy size={14} color="#6B7280" />
                  <Text className="ml-1">复制路径</Text>
                </Button>
              </View>
            </CardContent>
          </Card>
        ))}
      </View>
      
      {/* 底部提示 */}
      <View className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
        <Text className="text-xs text-blue-800 block mb-2">
          📱 使用方式：
        </Text>
        <Text className="text-xs text-blue-700 block">
          1. 下载二维码图片并打印贴在对应机台上
        </Text>
        <Text className="text-xs text-blue-700 block">
          2. 用微信直接扫描二维码即可进入小程序
        </Text>
        <Text className="text-xs text-blue-700 block">
          3. 自动弹出上机确认框，确认后自动上班并上机
        </Text>
      </View>
    </View>
  );
};

export default QrcodePage;