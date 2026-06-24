import { useRef, useCallback } from 'react'

/**
 * 防抖输入 Hook - 解决微信小程序快速打字吞字丢字问题
 * 
 * 核心原理：
 * 1. 使用 useRef 作为即时存储，Input value 绑定到 ref.current
 * 2. 防抖延迟更新 state（避免频繁 setData）
 * 3. 确保输入流畅，不会丢失字符
 * 
 * 使用示例：
 * ```tsx
 * const { inputValue, updateInput, syncState } = useDebouncedInput('', setState, 100)
 * <Input value={inputValue} onInput={(e) => updateInput(e.detail.value)} />
 * ```
 */
export function useDebouncedInput<T extends string | number>(
  initialValue: T,
  setState: (value: T) => void,
  debounceMs: number = 100
) {
  // ref 作为即时存储，避免每次 keystroke 都触发 render
  const valueRef = useRef<T>(initialValue)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 获取当前输入值（用于 Input value 绑定）
  const inputValue = valueRef.current

  // 防抖更新函数 - 立即更新 ref，延迟更新 state
  const updateInput = useCallback((newValue: T) => {
    // 1. 立即更新 ref，确保输入流畅
    valueRef.current = newValue

    // 2. 清除之前的定时器
    if (timerRef.current) {
      clearTimeout(timerRef.current)
    }

    // 3. 防抖更新 state
    timerRef.current = setTimeout(() => {
      setState(valueRef.current)
    }, debounceMs)
  }, [setState, debounceMs])

  // 同步更新函数 - 用于一次性操作（如选择选项、提交表单）
  const syncState = useCallback((newValue: T) => {
    valueRef.current = newValue
    setState(newValue)
    // 清除 pending 的防抖更新
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [setState])

  // 重置函数
  const reset = useCallback((value: T) => {
    valueRef.current = value
    setState(value)
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [setState])

  return {
    inputValue,
    updateInput,
    syncState,
    reset,
    valueRef
  }
}

/**
 * 防抖对象输入 Hook - 用于多字段表单
 * 
 * 使用示例：
 * ```tsx
 * const { formData, updateField, syncFields } = useDebouncedObjectInput(initialData, setFormData)
 * <Input value={formData.field1} onInput={(e) => updateField('field1', e.detail.value)} />
 * ```
 */
export function useDebouncedObjectInput<T extends Record<string, any>>(
  initialValues: T,
  setState: (value: T) => void,
  debounceMs: number = 100
) {
  // ref 作为即时存储
  const dataRef = useRef<T>({ ...initialValues })
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 获取当前数据（用于 Input value 绑定）
  const formData = dataRef.current

  // 防抖更新单个字段
  const updateField = useCallback((key: keyof T, value: T[keyof T]) => {
    // 1. 立即更新 ref
    dataRef.current[key] = value

    // 2. 清除之前的定时器
    if (timerRef.current) {
      clearTimeout(timerRef.current)
    }

    // 3. 防抖更新 state
    timerRef.current = setTimeout(() => {
      setState({ ...dataRef.current })
    }, debounceMs)
  }, [setState, debounceMs])

  // 同步更新多个字段 - 用于一次性操作
  const syncFields = useCallback((newData: Partial<T>) => {
    dataRef.current = { ...dataRef.current, ...newData }
    setState({ ...dataRef.current })
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [setState])

  // 重置整个表单
  const reset = useCallback((data: T) => {
    dataRef.current = { ...data }
    setState({ ...data })
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [setState])

  return {
    formData,
    updateField,
    syncFields,
    reset,
    dataRef
  }
}

export default useDebouncedInput