import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
    // The release tests on an Intel Mac too, where one that takes half a second here can take five.
    testTimeout: 20_000
  }
})
