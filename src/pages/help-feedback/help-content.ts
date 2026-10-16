export interface HelpStep {
  title: string
  desc?: string
}

export interface HelpItem {
  question: string
  steps: HelpStep[]
}

export interface HelpGroup {
  id: string
  title: string
  items: HelpItem[]
}

// 操作内容已固定：帮助指南静态内置，离线可读，内容与《操作手册》对齐
export const HELP_GROUPS: HelpGroup[] = [
  {
    id: 'clock',
    title: '打卡与上机',
    items: [
      {
        question: '如何上下班打卡？',
        steps: [
          { title: '进入底部「打卡」Tab', desc: '页面顶部会显示当前登录员工信息。' },
          { title: '点击「上班打卡」', desc: '完成上班签到；下班时点击「下班打卡」完成签退。' },
          { title: '自动打卡', desc: '扫码上机时若当天尚未上班，系统会自动完成上班打卡。' },
        ],
      },
      {
        question: '如何扫码上机 / 下机？',
        steps: [
          { title: '点击「扫码上机」', desc: '在打卡页点击按钮，用摄像头扫描机台二维码。' },
          { title: '确认上机', desc: '系统自动记录上机时间，并显示当前所上机台列表。' },
          { title: '下机', desc: '在“当前上机”列表点击对应机台的「下机」，自动计算工时。' },
        ],
      },
      {
        question: '为什么扫码提示相机不可用？',
        steps: [
          { title: '切换到小程序', desc: '相机仅在微信/抖音小程序中可用，H5 浏览器不支持。' },
          { title: '授予相机权限', desc: '首次扫码请允许使用摄像头。' },
        ],
      },
    ],
  },
  {
    id: 'schedule',
    title: '排程',
    items: [
      {
        question: '如何查看排程？',
        steps: [
          { title: '进入底部「排程」Tab', desc: '按日期查看白班 / 夜班排程。' },
          { title: '切换日期', desc: '左右或顶部切换日期，查看其他天的安排。' },
          { title: '查看任务', desc: '卡片显示每台机器对应的操作员、订单与产品信息。' },
        ],
      },
    ],
  },
  {
    id: 'orders',
    title: '订单与生产',
    items: [
      {
        question: '如何查找和筛选订单？',
        steps: [
          { title: '使用顶部统计栏', desc: '点击全部/待处理/生产中/已完成/已逾期快速筛选。' },
          { title: '关键词搜索', desc: '输入订单号、客户或料号，停顿后自动搜索。' },
          { title: '优先级与字段筛选', desc: '在筛选区选择优先级、料号、客户后即时生效。' },
        ],
      },
      {
        question: '如何编辑订单与管理工序？',
        steps: [
          { title: '点击订单卡片', desc: '直接打开编辑表单，修改数量、交期、优先级等。' },
          { title: '点击右上角「···」', desc: '可进入工序管理、生产记录、标记完成或删除。' },
          { title: '工序管理', desc: '支持新增/编辑/删除工序、调整顺序、更新工序状态。' },
        ],
      },
      {
        question: '如何批量文本导入订单？',
        steps: [
          { title: '点击「文本导入」', desc: '每行一条订单，逗号或 Tab 分隔。' },
          { title: '点击「校验」', desc: '绿色为有效条目，红色为异常条目并提示原因。' },
          { title: '确认导入', desc: '相同订单号识别为更新（覆盖），不重复新增。' },
        ],
      },
      {
        question: '如何提交生产信息（多次上机）？',
        steps: [
          { title: '在排程或订单中进入生产填写', desc: '填写当班产量、模穴数、装夹与生产时间。' },
          { title: '保存提交', desc: '同一订单支持分多次上机累计生产记录。' },
        ],
      },
    ],
  },
  {
    id: 'reports',
    title: '报表',
    items: [
      {
        question: '如何查看生产 / 考勤 / 物料报表？',
        steps: [
          { title: '进入「我的」→「统计报表」', desc: '聚合生产、人员考勤、物料台账。' },
          { title: '选择日期范围', desc: '人员考勤可按日期只统计实际出勤人员。' },
          { title: '切换班次', desc: '生产报表支持全天 / 白班(08:00–20:00) / 夜班(20:00–次日08:00)。' },
        ],
      },
      {
        question: '如何查看设备运行报表？',
        steps: [
          { title: '进入「我的」→「设备运行报表」', desc: '查看运行/调机/修机/空闲与运行率。' },
          { title: '按日期导出', desc: '导出明细包含前一晚夜班 + 当天白班的完整 24 小时。' },
        ],
      },
    ],
  },
  {
    id: 'account',
    title: '账号与权限',
    items: [
      {
        question: '忘记密码或需要改资料怎么办？',
        steps: [
          { title: '进入「我的」→「账号设置」', desc: '可修改姓名、联系电话与登录密码。' },
          { title: '联系管理员', desc: '忘记密码请联系管理员重置。' },
        ],
      },
      {
        question: '为什么看不到机台管理 / 二维码？',
        steps: [
          { title: '确认权限', desc: '机台管理、二维码、权限管理等入口仅管理员或被授权员工可见。' },
          { title: '下拉刷新', desc: '权限变更后下拉「我的」页面刷新。' },
        ],
      },
    ],
  },
  {
    id: 'faq',
    title: '常见问题',
    items: [
      {
        question: '交期显示的日期不对？',
        steps: [
          { title: '统一按北京时间', desc: '订单交期不做时区换算，按北京时间日期展示与滚动。' },
        ],
      },
      {
        question: '报表汇总数据为什么是 0？',
        steps: [
          { title: '确认日期范围内有数据', desc: '当日数据需员工完成上机与生产填写后才会产生。' },
        ],
      },
      {
        question: '总产量 / 装夹时间如何计算？',
        steps: [
          { title: '总产量', desc: '= Σ(当班产量 × 模穴数)。' },
          { title: '总装夹时间', desc: '= Σ(单次装夹时间 × 当班产量) ÷ 3600，单位小时，保留两位小数。' },
        ],
      },
    ],
  },
]

export const FEEDBACK_TYPES = [
  { value: 'suggestion', label: '功能建议' },
  { value: 'bug', label: '问题故障' },
  { value: 'data', label: '数据问题' },
  { value: 'other', label: '其他' },
] as const

export type FeedbackTypeValue = (typeof FEEDBACK_TYPES)[number]['value']

export const FEEDBACK_TYPE_LABEL: Record<string, string> = FEEDBACK_TYPES.reduce(
  (acc, item) => {
    acc[item.value] = item.label
    return acc
  },
  {} as Record<string, string>,
)
