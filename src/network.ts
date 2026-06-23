import Taro from '@tarojs/taro'

/**
 * 网络请求模块
 * 封装 Taro.request、Taro.uploadFile、Taro.downloadFile，自动添加项目域名前缀
 * 如果请求的 url 以 http:// 或 https:// 开头，则不会添加域名前缀
 *
 * IMPORTANT: 项目已经全局注入 PROJECT_DOMAIN
 * IMPORTANT: 除非你需要添加全局参数，如给所有请求加上 header，否则不能修改此文件
 */

// 检查域名是否有效（必须是真正的域名格式，不能是 AppID 或其他无效格式）
function isValidDomain(domain: string): boolean {
    if (!domain) return false
    if (!domain.startsWith('http://') && !domain.startsWith('https://')) return false
    // 提取域名部分进行验证
    const urlPattern = /^https?:\/\/([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|localhost|127\.0\.0\.1|(\d{1,3}\.){3}\d{1,3}/
    return urlPattern.test(domain)
}

export namespace Network {
    const createUrl = (url: string): string => {
        if (url.startsWith('http://') || url.startsWith('https://')) {
            return url
        }
        // 如果 PROJECT_DOMAIN 无效，使用当前页面域名（H5端）或空字符串
        const domain = isValidDomain(PROJECT_DOMAIN || '') 
            ? PROJECT_DOMAIN! 
            : (typeof window !== 'undefined' ? window.location.origin : '')
        return `${domain}${url}`
    }

    export const request: typeof Taro.request = option => {
        return Taro.request({
            ...option,
            url: createUrl(option.url),
        })
    }

    export const uploadFile: typeof Taro.uploadFile = option => {
        return Taro.uploadFile({
            ...option,
            url: createUrl(option.url),
        })
    }

    export const downloadFile: typeof Taro.downloadFile = option => {
        return Taro.downloadFile({
            ...option,
            url: createUrl(option.url),
        })
    }
}
