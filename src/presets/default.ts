import type { ResolvedConfig } from '../types.js'

export const defaultPreset: ResolvedConfig = {
	preset: 'default',
	localeGlobs: [],
	sourceGlobs: ['**/*.{ts,tsx,js,jsx,vue}'],
	ignoreGlobs: ['**/*.d.ts'],
	functions: ['t', 't.has', 't.rich', 't.markup', 'i18n.t', 'i18next.t', '$t'],
	namespace: 'auto',
	placeholderSyntax: 'auto',
	allowedLowercasePrefixes: [],
	expectedIndentation: 2,
	scriptByLocale: {},
	ignoreKeys: [],
	skipDirectories: ['node_modules', 'dist', 'build', '.git', 'coverage'],
	rules: {
		missing: 'error',
		parity: 'error',
		placeholderMismatch: 'error',
		placeholderSyntax: 'warning',
		unused: 'warning',
		keyConvention: 'off',
		indentation: 'off',
		wrongLanguage: 'off',
		missingParams: 'error',
		icu: 'warning',
	},
}
