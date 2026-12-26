import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { check } from '../src/check.js'
import { extractCalls, parseFunctionSpecs } from '../src/scan.js'
import { defaultPreset } from '../src/presets/default.js'
import { withProject } from './helpers.js'

const fixture = (...parts: string[]) => join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', ...parts)
const defaults = parseFunctionSpecs(defaultPreset.functions)

describe('compatibility', () => {
	it('keeps the i18next, vue-i18n, next-intl, and feature-locale fixtures stable', async () => {
		const i18next = await check({ cwd: fixture('i18next') })
		const vue = await check({ cwd: fixture('vue-i18n') })
		const nextIntl = await check({ cwd: fixture('next-intl') })
		const feature = await check({ cwd: fixture('feature-locales') })

		expect(i18next.issues.filter((issue) => issue.severity === 'error')).toEqual([])
		expect(i18next.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['common:legacy'])
		expect(vue.issues, JSON.stringify(vue.issues, null, 2)).toEqual([])
		expect(nextIntl.issues, JSON.stringify(nextIntl.issues, null, 2)).toEqual([])
		expect(feature.issues, JSON.stringify(feature.issues, null, 2)).toEqual([])
	})

	it('keeps fail-closed missingParams for plain t() when values are a variable', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Save {{name}}' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ {{name}}' }),
			'src/ok.ts': `export function render(t: (key: string, params?: Record<string, unknown>) => string) { t('save', { name: 'Ada' }) }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
		})

		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Save {{name}}' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ {{name}}' }),
			'src/bad.ts': `
				export function render(t: (key: string, params?: Record<string, unknown>) => string, values: Record<string, unknown>) {
					t('save', values)
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.rule === 'missingParams' && issue.key === 'save')).toBe(true)
		})
	})

	it('keeps matching markup tags green and still reports interpolation mismatches', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Click <b>here</b>' }),
			'locales/ar.json': JSON.stringify({ save: 'اضغط <b>هنا</b>' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'placeholderMismatch')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
		})

		await withProject({
			'locales/en.json': JSON.stringify({ hello: 'Hello {{name}}' }),
			'locales/ar.json': JSON.stringify({ hello: 'مرحبا' }),
			'src/app.ts': `export function render(t: (key: string, params?: Record<string, unknown>) => string) { t('hello', { name: 'Ada' }) }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.rule === 'placeholderMismatch' && issue.key === 'hello')).toBe(true)
		})

		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Click <b>here</b>' }),
			'locales/ar.json': JSON.stringify({ save: 'اضغط <strong>هنا</strong>' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.rule === 'placeholderMismatch' && issue.key === 'save')).toBe(true)
		})
	})

	it('ignores unrelated has and rich methods and keeps custom function lists closed', async () => {
		const { calls } = extractCalls(`
			cache.has('Users.title')
			widget.rich('save')
			form.markup('title')
			t('save')
		`, 'src/index.ts', defaults)
		expect(calls.map((call) => call.key)).toEqual(['save'])

		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Save', title: 'Title' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ', title: 'عنوان' }),
			'i18n-check.config.json': JSON.stringify({ functions: ['i18n.t'] }),
			'src/app.ts': `
				i18n.t('save')
				t.has('title')
				t.rich('title', { b: (chunks: unknown) => chunks })
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['title'])
			expect(result.stats.calls).toBe(1)
		})
	})

	it('keeps dynamic prefixes, ignoreKeys, and context keys working', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({
				nav: { home: 'Home', settings: 'Settings' },
				item_male: 'Male',
				item_male_other: 'Males',
				draft: 'Later {name}',
			}),
			'locales/ar.json': JSON.stringify({
				nav: { home: 'الرئيسية', settings: 'الإعدادات' },
				item_male: 'ذكر',
				item_male_other: 'ذكور',
				draft: 'لاحقا {name}',
			}),
			'src/app.ts': `
				export function render(t: (key: string, options?: Record<string, unknown>) => string, slug: string) {
					t(\`nav.\${slug}\`)
					t('item', { context: 'male' })
					t('draft')
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: { ignoreKeys: ['draft'] } })
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missing').map((issue) => issue.key)).toEqual(['item'])
			expect(result.issues.some((issue) => issue.rule === 'missingParams' && issue.key === 'draft')).toBe(true)
		})
	})

	it('does not treat i18next useTranslation projects as next-intl rich calls', async () => {
		await withProject({
			'public/locales/en/common.json': JSON.stringify({ save: 'Click <b>here</b>' }),
			'public/locales/ar/common.json': JSON.stringify({ save: 'اضغط <b>هنا</b>' }),
			'src/page.tsx': `
				export function Page() {
					const { t } = useTranslation('common')
					return t('save')
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
		})
	})
})
