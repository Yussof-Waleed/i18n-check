import { describe, expect, it } from 'vitest'

import { matchPattern } from '../src/glob.js'

describe('globs', () => {
	it('matches feature locale files and captures the locale', () => {
		expect(matchPattern('src/features/users/locales/en.json', '**/locales/{locale}.json')).toEqual({
			matched: true,
			locale: 'en',
		})
		expect(matchPattern('src/features/users/locales/en.json', 'src/features/*/locales/{locale}.json')).toEqual({
			matched: true,
			locale: 'en',
		})
	})

	it('matches i18next and next-intl layouts', () => {
		expect(matchPattern('public/locales/en/common.json', '**/locales/{locale}/**/*.json').locale).toBe('en')
		expect(matchPattern('messages/en-US.json', '**/messages/{locale}.json').locale).toBe('en-US')
		expect(matchPattern('src/locales/ar/common.json', 'src/locales/{locale}/*.json').locale).toBe('ar')
	})

	it('does not treat a locale directory as a single locale file', () => {
		expect(matchPattern('public/locales/en/common.json', '**/locales/{locale}.json').matched).toBe(false)
	})

	it('expands source extensions and ignores declaration files via a dedicated glob', () => {
		expect(matchPattern('src/page.tsx', '**/*.{ts,tsx,js,jsx}').matched).toBe(true)
		expect(matchPattern('src/types.d.ts', '**/*.d.ts').matched).toBe(true)
		expect(matchPattern('src/service.ts', '**/*.d.ts').matched).toBe(false)
	})
})
