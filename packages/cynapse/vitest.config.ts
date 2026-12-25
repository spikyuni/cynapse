import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		include: ['src/**/*.test.ts'],
		globalSetup: ['src/testing/global-setup.ts'],
		// Every store starts its own DNA service, and every CLI call reaches it through a process.
		testTimeout: 30_000,
		hookTimeout: 30_000,
	},
})
