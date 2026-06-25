import { useState, useRef, useCallback, useEffect } from 'react'

/**
 * ✅ 正确的防抖输入 Hook - 解决微信小程序快速打字吞字丢字问题
 * 
 * 【核心原则 - 必须遵守】：
 * 1. ❌ 本地文字显示绝对不能防抖 - 用户输入必须立即显示
 * 2. ✅ 防抖只用于接口请求 - 减少 API 调用频率
 * 3. ✅ Input value 绑定 state - state 更新触发渲染
 * 4. ✅ blur 时强制同步 - 确保最终值被正确处理
 * 
 * 使用示例：
 * ```tsx
 * const { inputValue, handleInput, setApiFn, flushOnBlur } = useDebouncedInput('')
 * 
 * // 设置要防抖调用的 API（如搜索）
 * useEffect(() => {
 *   setApiFn(async (value) => {
 *     if (value) await searchApi(value)
 *   })
 * }, [])
 * 
 * <Input 
 *   value={inputValue}                   // state 绑定，立即显示
 *   onInput={(e) => handleInput(e.detail.value)}  // 立即更新 state
 *   onBlur={flushOnBlur}                 // blur 时强制执行 API
 * />
 * ```
 */
export function useDebouncedInput<T extends string>(
  initialValue: T,
  apiDebounceMs: number = 300
) {
  // ===== 核心状态：用于 Input value 绑定，立即显示用户输入 =====
  const [inputValue, setInputValue] = useState<T>(initialValue)
  
  // 防抖 timer（仅用于 API 调用，不用于本地显示）
  const apiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  
  // API 调用函数引用
  const apiFnRef = useRef<((value: T) => void | Promise<void>) | null>(null)

  /**
   * 设置要防抖调用的 API 函数
   * 注意：这个函数只用于接口请求，不影响本地显示
   */
  const setApiFn = useCallback((fn: (value: T) => void | Promise<void>) => {
    apiFnRef.current = fn
  }, [])

  /**
   * 处理用户输入
   * 原则：立即更新 state（本地显示），防抖调用 API（接口请求）
   */
  const handleInput = useCallback((newValue: T) => {
    // 1. ✅ 立即更新 state - 用户输入必须立即显示！
    setInputValue(newValue)
    
    // 2. ✅ 防抖调用 API（如果有设置 API 函数）
    if (apiFnRef.current) {
      if (apiTimerRef.current) {
        clearTimeout(apiTimerRef.current)
      }
      apiTimerRef.current = setTimeout(() => {
        if (apiFnRef.current) {
          apiFnRef.current(newValue)
        }
      }, apiDebounceMs)
    }
  }, [apiDebounceMs])

  /**
   * blur 时强制执行 pending 的 API 调用
   * 解决：用户输入后立即离开，确保最终值被同步
   */
  const flushOnBlur = useCallback(() => {
    if (apiTimerRef.current) {
      clearTimeout(apiTimerRef.current)
      apiTimerRef.current = null
    }
    if (apiFnRef.current) {
      apiFnRef.current(inputValue)
    }
  }, [inputValue])

  /**
   * 重置值（用于清空输入框）
   */
  const resetValue = useCallback((value: T = initialValue) => {
    setInputValue(value)
    if (apiTimerRef.current) {
      clearTimeout(apiTimerRef.current)
      apiTimerRef.current = null
    }
  }, [initialValue])

  // 清理
  useEffect(() => {
    return () => {
      if (apiTimerRef.current) {
        clearTimeout(apiTimerRef.current)
      }
    }
  }, [])

  return {
    inputValue,       // 用于 Input value 绑定（立即显示）
    handleInput,      // 用于 onInput（立即更新 state + 防抖 API）
    setApiFn,         // 设置要防抖调用的 API 函数
    flushOnBlur,      // blur 时强制执行 API
    resetValue        // 重置值
  }
}

/**
 * ✅ 多字段表单 Hook - 用于表单场景
 * 
 * 原则：
 * - 每个字段立即更新 state（用户输入立即显示）
 * - 提交时统一验证（不防抖本地显示）
 * 
 * 使用示例：
 * ```tsx
 * const { formData, updateField, resetForm } = useDebouncedForm({
 *   name: '',
 *   phone: '',
 *   email: ''
 * })
 * 
 * <Input 
 *   value={formData.name} 
 *   onInput={(e) => updateField('name', e.detail.value)}
 * />
 * ```
 */
export function useDebouncedForm<T extends Record<string, any>>(
  initialValues: T
) {
  // ===== 核心状态：用于所有 Input value 绑定 =====
  const [formData, setFormData] = useState<T>(initialValues)

  /**
   * 立即更新单个字段
   * 原则：用户输入必须立即显示，不防抖！
   */
  const updateField = useCallback((key: keyof T, value: T[keyof T]) => {
    setFormData(prev => ({ ...prev, [key]: value }))
  }, [])

  /**
   * 立即更新多个字段
   */
  const updateFields = useCallback((updates: Partial<T>) => {
    setFormData(prev => ({ ...prev, ...updates }))
  }, [])

  /**
   * 重置表单
   */
  const resetForm = useCallback((values?: T) => {
    setFormData(values ?? initialValues)
  }, [initialValues])

  /**
   * 设置单个字段（用于初始化或外部更新）
   */
  const setField = useCallback((key: keyof T, value: T[keyof T]) => {
    setFormData(prev => ({ ...prev, [key]: value }))
  }, [])

  return {
    formData,           // 用于 Input value 绑定
    setFormData,        // 直接设置整个表单
    updateField,        // 更新单个字段（立即）
    updateFields,       // 更新多个字段（立即）
    resetForm,          // 重置表单
    setField            // 设置单个字段
  }
}

/**
 * ✅ 安卓 textarea 兜底校正 Hook
 * 
 * 解决安卓第三方输入法吞字问题：
 * - 搜狗输入法、百度输入法、华为输入法等在快速输入时可能吞字
 * - blur 时对比 input 事件值和 blur 事件值，取较长值
 * 
 * 使用示例：
 * ```tsx
 * const { textValue, handleInput, handleBlur, resetText } = useAndroidTextareaSafe('')
 * 
 * <Textarea 
 *   value={textValue}
 *   onInput={handleInput}
 *   onBlur={handleBlur}  // 安卓兜底校正
 * />
 * ```
 */
export function useAndroidTextareaSafe(initialValue: string = '') {
  // 状态：用于 textarea value 绑定
  const [textValue, setTextValue] = useState(initialValue)
  
  // ref 存储 input 事件收到的最新值（用于校正对比）
  const inputEventValueRef = useRef(initialValue)

  /**
   * 处理输入 - 立即更新 state
   */
  const handleInput = useCallback((e: { detail: { value: string } }) => {
    const newValue = e.detail.value
    
    // 保存到 ref（用于 blur 时校正对比）
    inputEventValueRef.current = newValue
    
    // ✅ 立即更新 state
    setTextValue(newValue)
  }, [])

  /**
   * blur 时校正 - 解决第三方输入法吞字
   * 
   * 原理：
   * 1. 某些输入法在 blur 时会修正之前吞掉的字符
   * 2. 对比 input 事件的值和 blur 事件的值
   * 3. 取较长值作为最终值
   */
  const handleBlur = useCallback((e: { detail: { value: string } }) => {
    const blurValue = e.detail.value
    const inputRefValue = inputEventValueRef.current
    
    // 如果两个值不同，取较长值（输入法可能修正了吞字）
    if (blurValue !== inputRefValue) {
      const finalValue = blurValue.length >= inputRefValue.length ? blurValue : inputRefValue
      console.log('[安卓兜底校正] blur值:', blurValue, 'input值:', inputRefValue, '最终值:', finalValue)
      setTextValue(finalValue)
      inputEventValueRef.current = finalValue
    }
  }, [])

  /**
   * 重置值
   */
  const resetText = useCallback((value: string = '') => {
    setTextValue(value)
    inputEventValueRef.current = value
  }, [])

  return {
    textValue,          // 用于 textarea value 绑定
    handleInput,        // 用于 onInput
    handleBlur,         // 用于 onBlur（安卓兜底校正）
    resetText,          // 重置值
    inputEventValueRef  // ref 引用（用于调试）
  }
}

/**
 * ✅ 搜索输入专用 Hook
 * 
 * 针对搜索场景优化：
 * - 输入立即显示
 * - 搜索 API 防抖
 * - blur 时立即搜索（不等待防抖）
 * 
 * 使用示例：
 * ```tsx
 * const { inputValue, handleInput, performSearch } = useSearchInput('', handleSearchApi)
 * 
 * <Input 
 *   value={inputValue}
 *   onInput={(e) => handleInput(e.detail.value)}
 *   onBlur={performSearch}  // blur 时立即搜索
 * />
 * ```
 */
export function useSearchInput(
  initialValue: string,
  searchApi: (keyword: string) => void | Promise<void>,
  debounceMs: number = 300
) {
  const [inputValue, setInputValue] = useState(initialValue)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  /**
   * 处理输入 - 立即更新 state，防抖调用搜索 API
   */
  const handleInput = useCallback((newValue: string) => {
    // ✅ 立即更新 state
    setInputValue(newValue)
    
    // ✅ 防抖调用搜索 API
    if (timerRef.current) {
      clearTimeout(timerRef.current)
    }
    
    // 空值不搜索
    if (!newValue.trim()) {
      searchApi('')
      return
    }
    
    timerRef.current = setTimeout(() => {
      searchApi(newValue)
    }, debounceMs)
  }, [searchApi, debounceMs])

  /**
   * blur 时立即执行搜索（不等待防抖）
   */
  const performSearch = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    searchApi(inputValue)
  }, [searchApi, inputValue])

  /**
   * 重置
   */
  const reset = useCallback(() => {
    setInputValue('')
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    searchApi('')
  }, [searchApi])

  // 清理
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
      }
    }
  }, [])

  return {
    inputValue,       // 用于 Input value 绑定
    handleInput,      // 用于 onInput
    performSearch,    // 用于 onBlur 或点击搜索按钮
    reset             // 重置搜索
  }
}