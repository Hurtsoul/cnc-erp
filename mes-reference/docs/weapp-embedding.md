# 原生微信小程序集成说明

更新日期：2026-08-15

本文档说明如何把 Factory Flow Suite 的小程序功能嵌入到另一个原生微信小程序中。

## 推荐方案

第一版推荐作为“工程管理功能页 / 分包模块”嵌入主小程序：

- 主小程序继续保留原有首页、登录、用户体系和导航。
- Factory Flow Suite 提供项目、工序、仓库、品质、外发、扫码、审批等功能页面。
- 后端继续使用当前 Factory Flow API + PostgreSQL。
- 旧小程序或旧业务系统数据通过“只读同步”接入，不直接并库、不回写旧系统。

这样可以先把功能跑起来，后续再根据稳定性决定是否迁库、并库或双写。

## 可复用代码

当前可迁入的原生小程序代码在：

```text
C:\Users\liuji\Documents\coding\factory-flow-suite\apps\weapp
```

建议复制：

- `pages/dashboard`
- `pages/orders`
- `pages/scan`
- `pages/tasks`
- `pages/quality`
- `pages/outsourcing`
- `pages/warehouse`
- `pages/master`
- `pages/profile`
- `utils/api.js`
- `utils/navigation.js`
- 页面公共样式可参考 `app.wxss`

模块清单见：

```text
C:\Users\liuji\Documents\coding\factory-flow-suite\apps\weapp\factory-flow-module.json
```

## 推荐目录

如果嵌入到另一个原生小程序，建议放到一个统一目录：

```text
主小程序/
  pages/
    factory-flow/
      dashboard/
      orders/
      scan/
      tasks/
      quality/
      outsourcing/
      warehouse/
      master/
      profile/
  utils/
    factory-flow/
      api.js
      navigation.js
```

如果按上面目录迁移，需要把页面里的引用从：

```js
require("../../utils/api")
require("../../utils/navigation")
```

改为：

```js
require("../../../utils/factory-flow/api")
require("../../../utils/factory-flow/navigation")
```

更省事的方式是保持当前结构：

```text
主小程序/
  pages/
    dashboard/
    orders/
    scan/
    tasks/
    quality/
    outsourcing/
    warehouse/
    master/
    profile/
  utils/
    api.js
    navigation.js
```

这样页面内 `require("../../utils/api")` 不需要调整。

## app.json 接入方式

如果作为普通页面接入：

```json
{
  "pages": [
    "pages/home/index",
    "pages/factory-flow/dashboard/index",
    "pages/factory-flow/orders/index",
    "pages/factory-flow/scan/index",
    "pages/factory-flow/tasks/index",
    "pages/factory-flow/quality/index",
    "pages/factory-flow/outsourcing/index",
    "pages/factory-flow/warehouse/index",
    "pages/factory-flow/master/index",
    "pages/factory-flow/profile/index"
  ]
}
```

如果作为分包接入：

```json
{
  "pages": [
    "pages/home/index"
  ],
  "subPackages": [
    {
      "root": "factory-flow",
      "pages": [
        "dashboard/index",
        "orders/index",
        "scan/index",
        "tasks/index",
        "quality/index",
        "outsourcing/index",
        "warehouse/index",
        "master/index",
        "profile/index"
      ]
    }
  ]
}
```

分包方式下建议把 `factoryFlow.pageRoot` 配为 `/factory-flow`。

## app.js 配置

主小程序需要在 `globalData` 里加入：

```js
App({
  globalData: {
    factoryFlow: {
      apiBaseUrl: "https://your-api-domain.example.com",
      pageRoot: "/pages/factory-flow",
      useTabNavigation: false,
      tabPages: [],
      headers: {}
    }
  }
});
```

字段说明：

- `apiBaseUrl`：Factory Flow 后端地址。本地预览可用 `http://127.0.0.1:3001`，真机和上线必须换成 HTTPS 合法域名。
- `pageRoot`：工程管理页面根路径。普通页面如 `/pages/factory-flow`，分包如 `/factory-flow`。
- `useTabNavigation`：嵌入主小程序时建议设为 `false`，避免跳转依赖主小程序 tabBar。
- `tabPages`：只有把工程管理页面放进主小程序 tabBar 时才需要配置。
- `headers`：后续可放登录 token、租户 ID、角色等请求头。

如果需要动态 header，可提供函数：

```js
factoryFlow: {
  apiBaseUrl: "https://your-api-domain.example.com",
  pageRoot: "/pages/factory-flow",
  useTabNavigation: false,
  getHeaders() {
    return {
      Authorization: `Bearer ${wx.getStorageSync("token") || ""}`
    };
  }
}
```

## 主小程序入口按钮

在主小程序任意页面加入按钮：

```xml
<button bindtap="goFactoryFlow">工程管理</button>
```

页面 JS：

```js
Page({
  goFactoryFlow() {
    wx.navigateTo({
      url: "/pages/factory-flow/dashboard/index"
    });
  }
});
```

如果使用分包：

```js
wx.navigateTo({
  url: "/factory-flow/dashboard/index"
});
```

## 需要注意

- 真机调试不能直接访问电脑的 `127.0.0.1`，需要使用局域网 IP、内网穿透或部署后的 HTTPS 域名。
- 微信上线必须在小程序后台配置合法 request/uploadFile 域名。
- 当前小程序页面默认按管理端全功能预览设计，正式嵌入后需要接主小程序登录和角色权限。
- 客户 / 供应商第一版仍建议只开放查看、上传、确认，不开放内部流程。
- 文件上传会调用 `POST /api/files/upload`，后端会保存到 `FILE_STORAGE_ROOT` 并登记 `files / file_links`。

## 下一步

嵌入到主小程序前，需要确认主小程序中工程管理入口放在哪里：

- 首页入口
- 我的 / 工作台入口
- tabBar 入口
- 扫码后进入
