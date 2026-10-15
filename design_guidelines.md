# CNC工厂排程管理系统 - 设计指南

## 1. 品牌定位

**应用类型**：工业制造管理工具
**设计风格**：专业、稳重、高效、数据驱动
**目标用户**：CNC工厂管理人员、操作员、调度员

## 2. 配色方案

### 主色板（工业蓝）
- **主色（Primary）**：`#1E40AF` → `bg-blue-800`, `text-blue-800`
- **主色浅**：`#3B82F6` → `bg-blue-500`, `text-blue-500`
- **主色深**：`#1E3A8A` → `bg-blue-900`, `text-blue-900`

### 中性色
- **深灰**：`#1F2937` → `text-gray-800`
- **中灰**：`#6B7280` → `text-gray-500`
- **浅灰**：`#F3F4F6` → `bg-gray-100`
- **背景色**：`#F9FAFB` → `bg-gray-50`

### 语义色
- **成功（运行中/已完成）**：`#10B981` → `text-green-500`, `bg-green-500`
- **警告（待处理）**：`#F59E0B` → `text-amber-500`, `bg-amber-500`
- **危险（异常/故障）**：`#EF4444` → `text-red-500`, `bg-red-500`
- **信息**：`#3B82F6` → `text-blue-500`, `bg-blue-500`

## 3. 字体规范

### 字号层级
- **H1 页面标题**：`text-2xl font-bold`
- **H2 区块标题**：`text-xl font-semibold`
- **H3 卡片标题**：`text-lg font-semibold`
- **Body 正文**：`text-base`
- **Caption 说明文字**：`text-sm text-gray-500`

## 4. 间距系统

### 页面边距
- 页面容器：`p-4`
- 卡片内边距：`p-4`
- 列表项间距：`gap-3`

### 组件间距
- 按钮组间距：`gap-3`
- 表单项间距：`gap-4`
- 卡片间距：`gap-4`

## 5. 组件使用原则

### 通用组件选型约束
- **按钮**：优先使用 `@/components/ui/button`，主操作用 `variant="default"`，次要操作用 `variant="outline"`
- **输入框**：优先使用 `@/components/ui/input`，日期选择用 `@/components/ui/calendar`
- **卡片**：优先使用 `@/components/ui/card` 作为信息容器
- **弹窗**：优先使用 `@/components/ui/dialog` 或 `@/components/ui/drawer`（移动端）
- **标签页**：优先使用 `@/components/ui/tabs` 做内容切换
- **表格**：优先使用 `@/components/ui/table` 展示列表数据
- **进度条**：优先使用 `@/components/ui/progress` 展示工序进度
- **徽章**：优先使用 `@/components/ui/badge` 展示状态标签

### 页面组件拆分流程（强制）
创建或重写页面前，必须先列出页面所需 UI 单元，并映射到 `@/components/ui/*`：
1. 打卡页面：Button（打卡按钮）、Card（打卡记录）、Badge（状态标签）
2. 甘特图页面：Card（工序卡片）、Progress（进度条）、Tabs（视图切换）
3. 订单管理：Button（创建订单）、Table（订单列表）、Dialog（订单详情）
4. 帮助与反馈：Tabs（使用帮助/意见反馈）、Card（分组容器）、Textarea（反馈描述）、Badge（反馈/状态标签）、Skeleton（历史加载）；帮助折叠用轻量手风琴，反馈类型用胶囊单选，不手搓通用控件

## 6. 导航结构

### TabBar 配置
```typescript
tabBar: {
  color: '#6B7280',
  selectedColor: '#1E40AF',
  backgroundColor: '#ffffff',
  list: [
    { pagePath: 'pages/index/index', text: '打卡', iconPath: './assets/tabbar/clock.png', selectedIconPath: './assets/tabbar/clock-active.png' },
    { pagePath: 'pages/schedule/index', text: '排程', iconPath: './assets/tabbar/gantt.png', selectedIconPath: './assets/tabbar/gantt-active.png' },
    { pagePath: 'pages/orders/index', text: '订单', iconPath: './assets/tabbar/clipboard.png', selectedIconPath: './assets/tabbar/clipboard-active.png' },
    { pagePath: 'pages/profile/index', text: '我的', iconPath: './assets/tabbar/user.png', selectedIconPath: './assets/tabbar/user-active.png' }
  ]
}
```

### 页面跳转规范
- TabBar 页面切换：使用 `Taro.switchTab()`
- 普通页面跳转：使用 `Taro.navigateTo()`

## 7. 状态展示

### 设备状态
- **运行中**：`bg-green-500 text-white`
- **空闲**：`bg-gray-300 text-gray-700`
- **维护**：`bg-amber-500 text-white`

### 订单状态
- **待加工**：`bg-amber-100 text-amber-700`
- **加工中**：`bg-blue-100 text-blue-700`
- **已完成**：`bg-green-100 text-green-700`

### 优先级
- **高优先级**：`text-red-600 font-semibold`
- **中优先级**：`text-amber-600`
- **低优先级**：`text-gray-600`

### 空状态
- 使用 `@/components/ui/skeleton` 作为加载态
- 空数据展示：图标 + 提示文字 + 操作按钮

## 8. 小程序约束

### 包体积优化
- 图片资源必须上传到 TOS 对象存储
- 仅 TabBar 图标可放在 `src/assets/tabbar/`
- 禁止使用大型第三方图表库，优先使用轻量级方案

### 性能优化
- 长列表使用虚拟滚动
- 分页加载数据
- 避免频繁的 setState

### 跨端兼容
- 使用 `Taro.getEnv()` 检测平台
- H5 端提供降级方案
- 样式使用 Tailwind 原子类，避免硬编码 px
