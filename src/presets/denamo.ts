import type { ResolvedConfig } from '../types.js'
import { defaultPreset } from './default.js'

export const denamoPreset: ResolvedConfig = {
	...defaultPreset,
	preset: 'denamo',
	localeGlobs: [
		'src/features/*/locales/{locale}.json',
		'src/locales/{locale}/*.json',
	],
	sourceGlobs: ['src/**/*.ts'],
	functions: [
		'i18n.t',
		'localize',
		'localizeValue',
		'generateEnumOptions',
		'getMessage',
		'buildMessage',
	],
	namespace: 'none',
	placeholderSyntax: 'single-brace',
	allowedLowercasePrefixes: ['enums', 'errors'],
	expectedIndentation: 4,
	scriptByLocale: { en: 'latin', ar: 'arabic' },
	rules: {
		missing: 'error',
		parity: 'error',
		placeholderMismatch: 'error',
		placeholderSyntax: 'error',
		unused: 'error',
		keyConvention: 'error',
		indentation: 'error',
		wrongLanguage: 'error',
		missingParams: 'error',
	},
}
