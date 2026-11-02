import * as React from "react"
import { isH5 } from "@/lib/platform"

// 小程序端（微信/抖音，含 PC 微信 WebView）：避免依赖 react-dom 的 createPortal
// 与 @tarojs/components 的 RootPortal。在 PC 微信渲染器下 react-dom 无 DOM、
// RootPortal 不一定导出/兼容，一旦在渲染期触碰会抛 "Element type is invalid"
// 导致整页白屏。小程序端直接就地渲染 children（浮层本就在页面内）。
// H5 端才用 createPortal 挂到 body 以获得正确层级。
//
// 注意：react-dom 通过动态 require 且仅在 H5 判断后触发，避免小程序打包引入其副作用。
const createPortal = isH5()
  ? (() => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const rd = require("react-dom")
        return rd?.createPortal ?? null
      } catch {
        return null
      }
    })()
  : null

const Portal = ({ children }: { children: React.ReactNode }) => {
  if (!isH5()) {
    // 小程序端：就地渲染，不做 react-dom/RootPortal，避免 PC 微信白屏
    return <>{children}</>
  }
  // H5 端：优先用 react-dom.createPortal 挂到 body，保证浮层次级正确。
  // 注意：不能回退到 Taro 的 RootPortal —— 官方明确「H5 暂不支持 RootPortal 组件」，
  // 一旦在渲染期触碰会抛出该控制台报错（正是订单页曾出现的异常来源）。
  if (createPortal && typeof document !== "undefined") {
    return createPortal(children, document.body)
  }
  // createPortal 不可用（如 PC 微信 WebView 无 DOM）时就地渲染，避免白屏报错
  return <>{children}</>
}

export { Portal }