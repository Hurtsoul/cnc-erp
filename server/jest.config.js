/** 单元测试配置：仅测试纯逻辑与关键业务规则，不触发真实数据库/网络 */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  testMatch: ['<rootDir>/test/**/*.spec.ts'],
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  testTimeout: 15000,
  clearMocks: true,
  collectCoverageFrom: ['src/**/*.service.ts'],
};