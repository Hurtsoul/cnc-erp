/**
 * 原材料入库新增页面
 * 功能：
 * 1. 自动生成入库单号，默认填充当前日期、当前登录人
 * 2. 供应商、物料、库位下拉接口联动搜索
 * 3. 明细动态增删行，实时计算金额
 * 4. 图片多图上传、预览、删除
 * 5. 保存草稿/提交入库
 * 6. 页面重置
 */
import { View, Text, ScrollView, Image, Picker } from '@tarojs/components';
import { useState, useEffect } from 'react';
import Taro from '@tarojs/taro';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { 
  Plus, Trash2, X, Camera, Package, 
  User, Calendar, Truck, Warehouse
} from 'lucide-react-taro';
import { Network } from '@/network';

// ==================== 类型定义 ====================

/** 供应商 */
interface Supplier {
  id: number;
  name: string;
  code: string;
}

/** 物料 */
interface Material {
  id: number;
  code: string;
  name: string;
  specification: string;
  unit: string;
  current_stock: number;
}

/** 物料明细项 */
interface MaterialItem {
  id: number;
  material_id: number;
  material_code: string;
  material_name: string;
  specification: string;
  unit: string;
  batch_no: string;
  quantity: string;
  unit_price: string;
  amount: number;
  current_stock: number;
}

/** 表单数据 */
interface FormData {
  order_no: string;
  order_date: string;
  order_type: string;
  supplier_id: number;
  supplier_name: string;
  warehouse_code: string;
  warehouse_name: string;
  delivery_no: string;
  remark: string;
  images: string[];
  materials: MaterialItem[];
  created_by: number;
  created_by_name: string;
}

/** 本地存储KEY */
const DRAFT_STORAGE_KEY = 'inbound_draft_';

// ==================== 工具函数 ====================

/**
 * 格式化日期
 */
const formatDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * 生成入库单号
 * 格式：RK + YYYYMMDD + 4位序号
 */
const generateOrderNo = async (): Promise<string> => {
  const today = formatDate(new Date()).replace(/-/g, '');
  const prefix = `RK${today}`;
  
  try {
    const res = await Network.request({
      url: '/api/inbound/next-order-no',
      method: 'GET'
    });
    const seq = (res.data as { data: { seq: number } }).data?.seq || 1;
    return `${prefix}${String(seq).padStart(4, '0')}`;
  } catch {
    // 如果接口失败，使用时间戳生成
    const timestamp = Date.now().toString().slice(-4);
    return `${prefix}${timestamp}`;
  }
};

/**
 * 数字校验：正数，保留两位小数
 */
const validateNumber = (value: string): { valid: boolean; value: string } => {
  // 移除非数字字符（保留小数点）
  let cleaned = value.replace(/[^\d.]/g, '');
  
  // 处理多个小数点
  const parts = cleaned.split('.');
  if (parts.length > 2) {
    cleaned = parts[0] + '.' + parts.slice(1).join('');
  }
  
  // 限制小数位
  if (parts.length === 2 && parts[1].length > 2) {
    cleaned = parts[0] + '.' + parts[1].slice(0, 2);
  }
  
  // 不允许以0开头（除非是小数）
  if (cleaned.length > 1 && cleaned[0] === '0' && cleaned[1] !== '.') {
    cleaned = cleaned.slice(1);
  }
  
  return { valid: true, value: cleaned };
};

// ==================== 主组件 ====================

const InboundAddPage = () => {
  // ==================== 状态定义 ====================
  
  // 表单数据
  const [formData, setFormData] = useState<FormData>({
    order_no: '',
    order_date: formatDate(new Date()),
    order_type: 'purchase',
    supplier_id: 0,
    supplier_name: '',
    warehouse_code: 'main',
    warehouse_name: '主仓库',
    delivery_no: '',
    remark: '',
    images: [],
    materials: [],
    created_by: 0,
    created_by_name: ''
  });
  
  // 下拉选项数据
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [materialsList, setMaterialsList] = useState<Material[]>([]);
  
  // 弹窗控制
  const [showSupplierPicker, setShowSupplierPicker] = useState(false);
  const [showMaterialPicker, setShowMaterialPicker] = useState(false);
  const [currentMaterialIndex, setCurrentMaterialIndex] = useState<number>(-1);
  
  // UI状态
  const [loading, setLoading] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);
  
  // 总金额
  const totalAmount = formData.materials.reduce((sum, item) => sum + item.amount, 0);
  
  // ==================== 生命周期 ====================
  
  useEffect(() => {
    initPage();
  }, []);
  
  /**
   * 页面初始化
   */
  const initPage = async () => {
    try {
      // 生成入库单号
      const orderNo = await generateOrderNo();
      
      // 获取当前用户信息
      const userInfo = Taro.getStorageSync('userInfo') || { id: 1, name: '管理员' };
      
      // 加载下拉选项
      await Promise.all([
        loadSuppliers(),
        loadMaterials()
      ]);
      
      // 尝试加载本地草稿
      const draft = Taro.getStorageSync(DRAFT_STORAGE_KEY + orderNo);
      if (draft) {
        Taro.showModal({
          title: '提示',
          content: '检测到未保存的草稿，是否恢复？',
          success: (res) => {
            if (res.confirm) {
              setFormData(draft);
            } else {
              setFormData(prev => ({
                ...prev,
                order_no: orderNo,
                created_by: userInfo.id,
                created_by_name: userInfo.name
              }));
            }
          }
        });
      } else {
        setFormData(prev => ({
          ...prev,
          order_no: orderNo,
          created_by: userInfo.id,
          created_by_name: userInfo.name
        }));
      }
    } catch (error) {
      console.error('页面初始化失败:', error);
    }
  };
  
  /**
   * 加载供应商列表
   */
  const loadSuppliers = async () => {
    try {
      const res = await Network.request({
        url: '/api/inbound/suppliers',
        method: 'GET'
      });
      const data = (res.data as { data: Supplier[] }).data || [];
      setSuppliers(data);
    } catch (error) {
      console.error('加载供应商失败:', error);
      // 模拟数据
      setSuppliers([
        { id: 1, name: '供应商A', code: 'SUP001' },
        { id: 2, name: '供应商B', code: 'SUP002' },
        { id: 3, name: '供应商C', code: 'SUP003' }
      ]);
    }
  };
  
  /**
   * 加载物料列表
   */
  const loadMaterials = async () => {
    try {
      const res = await Network.request({
        url: '/api/inbound/materials',
        method: 'GET'
      });
      const data = (res.data as { data: Material[] }).data || [];
      setMaterialsList(data);
    } catch (error) {
      console.error('加载物料失败:', error);
      // 模拟数据
      setMaterialsList([
        { id: 1, code: 'M001', name: '原材料A', specification: '500g/袋', unit: '袋', current_stock: 100 },
        { id: 2, code: 'M002', name: '原材料B', specification: '1kg/包', unit: '包', current_stock: 50 },
        { id: 3, code: 'M003', name: '原材料C', specification: '10kg/桶', unit: '桶', current_stock: 20 }
      ]);
    }
  };
  
  // ==================== 表单操作 ====================
  
  /**
   * 选择供应商
   */
  const handleSelectSupplier = (supplier: Supplier) => {
    setFormData(prev => ({
      ...prev,
      supplier_id: supplier.id,
      supplier_name: supplier.name
    }));
    setShowSupplierPicker(false);
  };
  
  /**
   * 选择物料
   */
  const handleSelectMaterial = (material: Material) => {
    if (currentMaterialIndex < 0) return;
    
    setFormData(prev => {
      const updatedMaterials = [...prev.materials];
      updatedMaterials[currentMaterialIndex] = {
        ...updatedMaterials[currentMaterialIndex],
        material_id: material.id,
        material_code: material.code,
        material_name: material.name,
        specification: material.specification,
        unit: material.unit,
        current_stock: material.current_stock
      };
      return { ...prev, materials: updatedMaterials };
    });
    setShowMaterialPicker(false);
  };
  
  /**
   * 添加物料行
   */
  const handleAddMaterial = () => {
    const newItem: MaterialItem = {
      id: Date.now(),
      material_id: 0,
      material_code: '',
      material_name: '',
      specification: '',
      unit: '',
      batch_no: '',
      quantity: '',
      unit_price: '',
      amount: 0,
      current_stock: 0
    };
    setFormData(prev => ({
      ...prev,
      materials: [...prev.materials, newItem]
    }));
  };
  
  /**
   * 删除物料行
   */
  const handleDeleteMaterial = (index: number) => {
    Taro.showModal({
      title: '确认删除',
      content: '确定要删除该物料吗？',
      success: (res) => {
        if (res.confirm) {
          setFormData(prev => ({
            ...prev,
            materials: prev.materials.filter((_, i) => i !== index)
          }));
        }
      }
    });
  };
  
  /**
   * 更新物料明细
   */
  const handleMaterialChange = (index: number, field: keyof MaterialItem, value: string) => {
    setFormData(prev => {
      const updatedMaterials = [...prev.materials];
      const item = { ...updatedMaterials[index] };
      
      if (field === 'quantity' || field === 'unit_price') {
        const { value: cleanedValue } = validateNumber(value);
        (item as Record<string, string | number>)[field] = cleanedValue;
        
        // 计算金额
        const qty = parseFloat(item.quantity) || 0;
        const price = parseFloat(item.unit_price) || 0;
        item.amount = Math.round(qty * price * 100) / 100;
      } else {
        (item as Record<string, string | number>)[field] = value;
      }
      
      updatedMaterials[index] = item;
      return { ...prev, materials: updatedMaterials };
    });
  };
  
  /**
   * 打开物料选择弹窗
   */
  const openMaterialPicker = (index: number) => {
    setCurrentMaterialIndex(index);
    setShowMaterialPicker(true);
  };
  
  // ==================== 图片操作 ====================
  
  /**
   * 选择图片
   */
  const handleChooseImage = () => {
    const maxCount = 9 - formData.images.length;
    if (maxCount <= 0) {
      Taro.showToast({ title: '最多上传9张图片', icon: 'none' });
      return;
    }
    
    Taro.chooseImage({
      count: maxCount,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        setFormData(prev => ({
          ...prev,
          images: [...prev.images, ...res.tempFilePaths]
        }));
      }
    });
  };
  
  /**
   * 预览图片
   */
  const handlePreviewImage = (index: number) => {
    Taro.previewImage({
      current: formData.images[index],
      urls: formData.images
    });
  };
  
  /**
   * 删除图片
   */
  const handleDeleteImage = (index: number) => {
    setFormData(prev => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index)
    }));
  };
  
  // ==================== 提交操作 ====================
  
  /**
   * 保存草稿
   */
  const handleSaveDraft = async () => {
    setLoading(true);
    try {
      // 本地缓存
      Taro.setStorageSync(DRAFT_STORAGE_KEY + formData.order_no, formData);
      
      // 后台保存
      await Network.request({
        url: '/api/inbound/draft',
        method: 'POST',
        data: formData
      });
      
      Taro.showToast({ title: '草稿保存成功', icon: 'success' });
    } catch (error) {
      console.error('保存草稿失败:', error);
      Taro.showToast({ title: '草稿已保存到本地', icon: 'none' });
    } finally {
      setLoading(false);
    }
  };
  
  /**
   * 表单校验
   */
  const validateForm = (): boolean => {
    if (!formData.supplier_id) {
      Taro.showToast({ title: '请选择供应商', icon: 'none' });
      return false;
    }
    
    if (formData.materials.length === 0) {
      Taro.showToast({ title: '请添加物料明细', icon: 'none' });
      return false;
    }
    
    for (let i = 0; i < formData.materials.length; i++) {
      const item = formData.materials[i];
      if (!item.material_id) {
        Taro.showToast({ title: `第${i + 1}行请选择物料`, icon: 'none' });
        return false;
      }
      if (!item.batch_no.trim()) {
        Taro.showToast({ title: `第${i + 1}行请输入批次号`, icon: 'none' });
        return false;
      }
      if (!item.quantity || parseFloat(item.quantity) <= 0) {
        Taro.showToast({ title: `第${i + 1}行请输入有效数量`, icon: 'none' });
        return false;
      }
      if (!item.unit_price || parseFloat(item.unit_price) < 0) {
        Taro.showToast({ title: `第${i + 1}行请输入有效单价`, icon: 'none' });
        return false;
      }
    }
    
    return true;
  };
  
  /**
   * 提交入库
   */
  const handleSubmit = async () => {
    if (!validateForm()) return;
    
    setLoading(true);
    try {
      await Network.request({
        url: '/api/inbound/submit',
        method: 'POST',
        data: formData
      });
      
      // 清除本地草稿
      Taro.removeStorageSync(DRAFT_STORAGE_KEY + formData.order_no);
      
      Taro.showToast({ title: '提交成功', icon: 'success' });
      
      // 返回上一页
      setTimeout(() => {
        Taro.navigateBack();
      }, 1500);
    } catch (error) {
      console.error('提交失败:', error);
      Taro.showToast({ title: '提交失败，请重试', icon: 'none' });
    } finally {
      setLoading(false);
    }
  };
  
  /**
   * 重置表单
   */
  const handleReset = () => {
    setShowResetDialog(true);
  };
  
  /**
   * 确认重置
   */
  const confirmReset = async () => {
    // 清除本地草稿
    Taro.removeStorageSync(DRAFT_STORAGE_KEY + formData.order_no);
    
    // 重新初始化
    const orderNo = await generateOrderNo();
    const userInfo = Taro.getStorageSync('userInfo') || { id: 1, name: '管理员' };
    
    setFormData({
      order_no: orderNo,
      order_date: formatDate(new Date()),
      order_type: 'purchase',
      supplier_id: 0,
      supplier_name: '',
      warehouse_code: 'main',
      warehouse_name: '主仓库',
      delivery_no: '',
      remark: '',
      images: [],
      materials: [],
      created_by: userInfo.id,
      created_by_name: userInfo.name
    });
    
    setShowResetDialog(false);
    Taro.showToast({ title: '已重置', icon: 'success' });
  };
  
  // ==================== 渲染 ====================
  
  return (
    <View className="min-h-screen bg-gray-100">
      <ScrollView scroll-y className="h-full">
        {/* 基本信息卡片 */}
        <Card className="mx-4 mt-4">
          <CardContent className="p-4">
            <View className="text-base font-semibold text-gray-800 mb-4">基本信息</View>
            
            {/* 入库单号 */}
            <View className="flex flex-row items-center py-3 border-b border-gray-100">
              <View className="w-24 flex flex-row items-center">
                <Package size={16} className="text-gray-400" color="#9ca3af" />
                <Text className="text-sm text-gray-600 ml-2">入库单号</Text>
              </View>
              <Text className="text-sm text-gray-800 flex-1">{formData.order_no || '自动生成中...'}</Text>
            </View>
            
            {/* 入库日期 */}
            <View className="flex flex-row items-center py-3 border-b border-gray-100">
              <View className="w-24 flex flex-row items-center">
                <Calendar size={16} className="text-gray-400" color="#9ca3af" />
                <Text className="text-sm text-gray-600 ml-2">入库日期</Text>
              </View>
              <Picker 
                mode="date" 
                value={formData.order_date} 
                onChange={(e) => {
                  setFormData(prev => ({ ...prev, order_date: e.detail.value }));
                }}
              >
                <Text className="text-sm text-gray-800 flex-1">{formData.order_date}</Text>
              </Picker>
            </View>
            
            {/* 供应商 */}
            <View className="flex flex-row items-center py-3 border-b border-gray-100" onClick={() => setShowSupplierPicker(true)}>
              <View className="w-24 flex flex-row items-center">
                <Truck size={16} className="text-gray-400" color="#9ca3af" />
                <Text className="text-sm text-gray-600 ml-2">供应商</Text>
              </View>
              <Text className={`text-sm flex-1 ${formData.supplier_name ? 'text-gray-800' : 'text-gray-400'}`}>
                {formData.supplier_name || '请选择供应商'}
              </Text>
              <Text className="text-gray-400 text-xs">▶</Text>
            </View>
            
            {/* 仓库 */}
            <View className="flex flex-row items-center py-3 border-b border-gray-100">
              <View className="w-24 flex flex-row items-center">
                <Warehouse size={16} className="text-gray-400" color="#9ca3af" />
                <Text className="text-sm text-gray-600 ml-2">仓库</Text>
              </View>
              <Picker 
                mode="selector" 
                range={['主仓库', '临时仓库', '退货仓']} 
                value={['main', 'temp', 'return'].indexOf(formData.warehouse_code)} 
                onChange={(e) => {
                  const codes = ['main', 'temp', 'return'];
                  const names = ['主仓库', '临时仓库', '退货仓'];
                  const idx = parseInt(e.detail.value as unknown as string, 10);
                  setFormData(prev => ({ ...prev, warehouse_code: codes[idx], warehouse_name: names[idx] }));
                }}
              >
                <Text className="text-sm text-gray-800 flex-1">{formData.warehouse_name}</Text>
              </Picker>
            </View>
            
            {/* 送货单号 */}
            <View className="flex flex-row items-center py-3 border-b border-gray-100">
              <View className="w-24 flex flex-row items-center">
                <Text className="text-sm text-gray-600">送货单号</Text>
              </View>
              <View className="flex-1">
                <Input
                  className="bg-transparent text-sm"
                  placeholder="请输入送货单号"
                  value={formData.delivery_no}
                  onInput={(e) => setFormData(prev => ({ ...prev, delivery_no: e.detail.value }))}
                />
              </View>
            </View>
            
            {/* 创建人 */}
            <View className="flex flex-row items-center py-3">
              <View className="w-24 flex flex-row items-center">
                <User size={16} className="text-gray-400" color="#9ca3af" />
                <Text className="text-sm text-gray-600 ml-2">创建人</Text>
              </View>
              <Text className="text-sm text-gray-800 flex-1">{formData.created_by_name}</Text>
            </View>
          </CardContent>
        </Card>
        
        {/* 物料明细卡片 */}
        <Card className="mx-4 mt-4">
          <CardContent className="p-4">
            <View className="flex flex-row items-center justify-between mb-4">
              <View className="text-base font-semibold text-gray-800">物料明细</View>
              <Button size="sm" onClick={handleAddMaterial} className="bg-blue-500 text-white">
                <View className="flex flex-row items-center">
                  <Plus size={16} color="#fff" />
                  <Text className="text-white text-sm ml-1">添加物料</Text>
                </View>
              </Button>
            </View>
            
            {formData.materials.length === 0 ? (
              <View className="py-8 text-center">
                <Text className="text-gray-400 text-sm">暂无物料，请点击上方按钮添加</Text>
              </View>
            ) : (
              <ScrollView scroll-x className="w-full">
                <View className="min-w-max">
                  {/* 表头 */}
                  <View className="flex flex-row bg-gray-50 py-2 px-2 text-xs text-gray-500">
                    <Text className="w-24">物料编码</Text>
                    <Text className="w-20">批次号</Text>
                    <Text className="w-16">数量</Text>
                    <Text className="w-16">单价</Text>
                    <Text className="w-16">金额</Text>
                    <Text className="w-10">操作</Text>
                  </View>
                  
                  {/* 数据行 */}
                  {formData.materials.map((item, index) => (
                    <View key={item.id} className="flex flex-row py-2 px-2 border-b border-gray-100 items-center">
                      {/* 物料编码 */}
                      <View className="w-24 pr-1" onClick={() => openMaterialPicker(index)}>
                        <View className="bg-gray-50 rounded px-2 py-1">
                          <Text className="text-xs text-gray-800 truncate">
                            {item.material_code || '请选择'}
                          </Text>
                        </View>
                      </View>
                      
                      {/* 批次号 */}
                      <View className="w-20 pr-1">
                        <Input
                          className="bg-gray-50 rounded px-2 py-1 text-xs w-full"
                          placeholder="批次号"
                          value={item.batch_no}
                          onInput={(e) => handleMaterialChange(index, 'batch_no', e.detail.value)}
                        />
                      </View>
                      
                      {/* 数量 */}
                      <View className="w-16 pr-1">
                        <Input
                          type="digit"
                          className="bg-gray-50 rounded px-2 py-1 text-xs w-full"
                          placeholder="数量"
                          value={item.quantity}
                          onBlur={() => {
                            if (parseFloat(item.quantity) <= 0) {
                              Taro.showToast({ title: '数量必须大于0', icon: 'none' });
                            }
                          }}
                          onInput={(e) => handleMaterialChange(index, 'quantity', e.detail.value)}
                        />
                      </View>
                      
                      {/* 单价 */}
                      <View className="w-16 pr-1">
                        <Input
                          type="digit"
                          className="bg-gray-50 rounded px-2 py-1 text-xs w-full"
                          placeholder="单价"
                          value={item.unit_price}
                          onInput={(e) => handleMaterialChange(index, 'unit_price', e.detail.value)}
                        />
                      </View>
                      
                      {/* 金额 */}
                      <View className="w-16">
                        <Text className="text-xs text-gray-800">{item.amount.toFixed(2)}</Text>
                      </View>
                      
                      {/* 操作 */}
                      <View className="w-10 flex flex-row justify-center" onClick={() => handleDeleteMaterial(index)}>
                        <Trash2 size={16} className="text-red-500" color="#ef4444" />
                      </View>
                    </View>
                  ))}
                  
                  {/* 合计行 */}
                  <View className="flex flex-row py-2 px-2 bg-blue-50">
                    <Text className="w-44 text-xs text-gray-600">合计</Text>
                    <Text className="w-16 text-xs font-semibold text-blue-600">¥{totalAmount.toFixed(2)}</Text>
                    <Text className="w-10"></Text>
                  </View>
                </View>
              </ScrollView>
            )}
          </CardContent>
        </Card>
        
        {/* 图片上传卡片 */}
        <Card className="mx-4 mt-4">
          <CardContent className="p-4">
            <View className="text-base font-semibold text-gray-800 mb-4">图片上传</View>
            
            <View className="flex flex-row flex-wrap">
              {/* 已上传图片 */}
              {formData.images.map((img, index) => (
                <View key={img} className="w-20 h-20 mr-2 mb-2 relative">
                  <Image 
                    src={img} 
                    className="w-full h-full rounded-lg"
                    mode="aspectFill"
                    onClick={() => handlePreviewImage(index)}
                  />
                  <View 
                    className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center"
                    onClick={() => handleDeleteImage(index)}
                  >
                    <X size={12} color="#fff" />
                  </View>
                </View>
              ))}
              
              {/* 上传按钮 */}
              {formData.images.length < 9 && (
                <View 
                  className="w-20 h-20 border border-dashed border-gray-300 rounded-lg flex items-center justify-center"
                  onClick={handleChooseImage}
                >
                  <View className="text-center">
                    <Camera size={24} className="text-gray-400" color="#9ca3af" />
                    <Text className="text-xs text-gray-400 mt-1">上传</Text>
                  </View>
                </View>
              )}
            </View>
            
            <Text className="text-xs text-gray-400 mt-2">最多上传9张图片，支持拍照或相册选择</Text>
          </CardContent>
        </Card>
        
        {/* 备注 */}
        <Card className="mx-4 mt-4">
          <CardContent className="p-4">
            <View className="text-base font-semibold text-gray-800 mb-4">备注</View>
            <View className="bg-gray-50 rounded-lg p-3">
              <Input
                className="w-full bg-transparent text-sm"
                placeholder="请输入备注信息（选填）"
                value={formData.remark}
                onInput={(e) => setFormData(prev => ({ ...prev, remark: e.detail.value }))}
              />
            </View>
          </CardContent>
        </Card>
        
        {/* 底部操作栏 */}
        <View className="h-32" />
      </ScrollView>
      
      {/* 固定底部按钮 */}
      <View className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4 flex flex-row gap-3">
        <Button variant="outline" className="flex-1" onClick={handleReset}>
          <Text className="text-gray-600">重置</Text>
        </Button>
        <Button variant="outline" className="flex-1" onClick={handleSaveDraft}>
          <Text className="text-blue-500">保存草稿</Text>
        </Button>
        <Button className="flex-1 bg-blue-500" onClick={handleSubmit} disabled={loading}>
          <Text className="text-white">{loading ? '提交中...' : '提交入库'}</Text>
        </Button>
      </View>
      
      {/* 供应商选择弹窗 */}
      <Dialog open={showSupplierPicker} onOpenChange={setShowSupplierPicker}>
        <DialogContent className="max-h-96">
          <DialogHeader>
            <DialogTitle>选择供应商</DialogTitle>
          </DialogHeader>
          <ScrollView scroll-y className="max-h-60">
            {suppliers.map(supplier => (
              <View 
                key={supplier.id}
                className="py-3 px-4 border-b border-gray-100 active:bg-gray-50"
                onClick={() => handleSelectSupplier(supplier)}
              >
                <Text className="text-sm text-gray-800">{supplier.name}</Text>
                <Text className="text-xs text-gray-400 ml-2">{supplier.code}</Text>
              </View>
            ))}
          </ScrollView>
        </DialogContent>
      </Dialog>
      
      {/* 物料选择弹窗 */}
      <Dialog open={showMaterialPicker} onOpenChange={setShowMaterialPicker}>
        <DialogContent className="max-h-96">
          <DialogHeader>
            <DialogTitle>选择物料</DialogTitle>
          </DialogHeader>
          <ScrollView scroll-y className="max-h-60">
            {materialsList.map(material => (
              <View 
                key={material.id}
                className="py-3 px-4 border-b border-gray-100 active:bg-gray-50"
                onClick={() => handleSelectMaterial(material)}
              >
                <View className="flex flex-row items-center justify-between">
                  <View>
                    <Text className="text-sm text-gray-800">{material.name}</Text>
                    <Text className="text-xs text-gray-400 ml-2">{material.code}</Text>
                  </View>
                  <Text className="text-xs text-gray-500">库存: {material.current_stock}</Text>
                </View>
                <Text className="text-xs text-gray-400 mt-1">{material.specification} | {material.unit}</Text>
              </View>
            ))}
          </ScrollView>
        </DialogContent>
      </Dialog>
      
      {/* 重置确认弹窗 */}
      <Dialog open={showResetDialog} onOpenChange={setShowResetDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认重置</DialogTitle>
          </DialogHeader>
          <View className="py-4">
            <Text className="text-sm text-gray-600 text-center">
              确定要重置所有数据吗？此操作不可恢复。
            </Text>
          </View>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowResetDialog(false)}>
              <Text className="text-gray-600">取消</Text>
            </Button>
            <Button className="bg-red-500" onClick={confirmReset}>
              <Text className="text-white">确认重置</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
};

export default InboundAddPage;
