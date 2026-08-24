App({
  globalData: {
    factoryFlow: {
      apiBaseUrl: "http://127.0.0.1:3001",
      pageRoot: "/pages",
      useTabNavigation: true,
      tabPages: ["dashboard", "orders", "scan", "tasks", "profile"]
    },
    apiBaseUrl: "http://127.0.0.1:3001",
    currentRole: "SUPER_ADMIN",
    permissions: [
      "projects",
      "processTasks",
      "quality",
      "warehouse",
      "outsourcing",
      "approvals",
      "masterData",
      "notifications",
      "sync"
    ]
  }
});
