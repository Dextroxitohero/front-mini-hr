/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.{ts,tsx}', '**/*.test.{ts,tsx}'],
  setupFiles: ['<rootDir>/src/test/polyfills.ts'],
  setupFilesAfterEnv: ['<rootDir>/src/test/setup.ts'],
  moduleNameMapper: {
    '^@/shared/config/runtime$': '<rootDir>/src/test/config-runtime.mock.ts',
    // config/index.ts importa './runtime' (usa import.meta.env, que no existe en Jest CJS).
    '^\./runtime$': '<rootDir>/src/test/config-runtime.mock.ts',
    '^@/(.*)$': '<rootDir>/src/$1',
    '\.(css|less|scss|sass)$': 'identity-obj-proxy',
    '\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|eot)$': '<rootDir>/src/test/file-mock.ts',
  },
  transform: {
    '^.+\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          jsx: 'react-jsx',
          module: 'commonjs',
          moduleResolution: 'bundler',
          esModuleInterop: true,
          isolatedModules: true,
          verbatimModuleSyntax: false,
          types: ['jest', 'node'],
        },
      },
    ],
  },
  clearMocks: true,
  restoreMocks: true,
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/main.tsx',
    '!src/test/**',
    '!src/**/__tests__/**',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text-summary', 'lcov'],
  // Umbral global: `npm run test:coverage` (y CI) falla si la cobertura baja. Cómo subirlo: README, "Cobertura".
  coverageThreshold: {
    global: {
      statements: 98,
      branches: 94,
      functions: 96,
      lines: 98,
    },
  },
};
