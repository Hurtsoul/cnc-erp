import { Component, type ReactNode } from 'react'
import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { TriangleAlert, RotateCw } from 'lucide-react-taro'

interface Props {
  children: ReactNode
  /** 用于在重试时强制重新挂载子树 */
  fallbackTitle?: string
}

interface State {
  hasError: boolean
  message: string
}

/**
 * 跨端页面级错误边界（H5 / 微信 / 抖音通用）。
 * 子树渲染抛错时不再整页白屏，而是展示错误信息与重试按钮，
 * 同时把错误打到全局日志，便于真机定位。
 */
export class PageErrorBoundary extends Component<Props, State> {
  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || String(error) }
  }

  state: State = { hasError: false, message: '' }

  componentDidCatch(error: Error, info: { componentStack?: string }) {
    console.error('[页面渲染异常]', error, info?.componentStack)
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' })
    Taro.pageScrollTo?.({ scrollTop: 0, duration: 0 }).catch?.(() => {})
  }

  render() {
    if (this.state.hasError) {
      return (
        <View className="flex flex-col items-center justify-center px-8 py-24 min-h-screen bg-background">
          <TriangleAlert size={44} color="#EF4444" />
          <Text className="block text-base font-semibold text-foreground mt-4">
            {this.props.fallbackTitle || '页面渲染出错'}
          </Text>
          <Text className="block text-sm text-muted-foreground text-center mt-2 leading-5">
            {this.state.message}
          </Text>
          <View
            className="mt-6 flex flex-row items-center gap-2 rounded-lg bg-blue-500 px-5 py-2"
            onClick={this.handleRetry}
          >
            <RotateCw size={16} color="#fff" />
            <Text className="block text-sm text-white">重试</Text>
          </View>
        </View>
      )
    }
    return this.props.children
  }
}

export default PageErrorBoundary
