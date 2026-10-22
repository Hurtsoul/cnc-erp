import type { ComponentType } from 'react'
import { PageErrorBoundary } from './page-error-boundary'

/**
 * 页面级错误边界高阶组件（HOC）。
 * 用法：export default withPageBoundary(MyPage, 'XX页面渲染出错')
 * 子树渲染抛错时不再整页白屏，而是展示错误信息与重试按钮。
 */
export function withPageBoundary<P extends object>(
  Wrapped: ComponentType<P>,
  fallbackTitle?: string,
): ComponentType<P> {
  const WithBoundary = (props: P) => (
    <PageErrorBoundary fallbackTitle={fallbackTitle}>
      <Wrapped {...props} />
    </PageErrorBoundary>
  )
  const name = Wrapped.displayName || Wrapped.name || 'Page'
  WithBoundary.displayName = `withPageBoundary(${name})`
  return WithBoundary
}
