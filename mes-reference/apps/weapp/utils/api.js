function getFactoryFlowConfig() {
  const app = getApp();
  const globalData = app.globalData || {};
  const config = globalData.factoryFlow || {};
  return {
    apiBaseUrl: config.apiBaseUrl || globalData.apiBaseUrl || "http://127.0.0.1:3001",
    headers: typeof config.getHeaders === "function" ? config.getHeaders() : config.headers || {}
  };
}

function request(path, options = {}) {
  const config = getFactoryFlowConfig();
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${config.apiBaseUrl}${path}`,
      method: options.method || "GET",
      header: {
        ...config.headers,
        ...(options.header || {})
      },
      data: options.data,
      success: (response) => {
        if (response.statusCode >= 200 && response.statusCode < 300 && response.data && response.data.ok !== false) {
          resolve(response.data);
          return;
        }
        reject(response.data || response);
      },
      fail: reject
    });
  });
}

function uploadFile(filePath, formData = {}) {
  const config = getFactoryFlowConfig();
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${config.apiBaseUrl}/api/files/upload`,
      filePath,
      name: "file",
      header: config.headers,
      formData,
      success: (response) => {
        let data = response.data;
        if (typeof data === "string") {
          try {
            data = JSON.parse(data);
          } catch (error) {
            reject(error);
            return;
          }
        }
        if (response.statusCode >= 200 && response.statusCode < 300 && data && data.ok !== false) {
          resolve(data);
          return;
        }
        reject(data || response);
      },
      fail: reject
    });
  });
}

module.exports = {
  getFactoryFlowConfig,
  request,
  uploadFile
};
