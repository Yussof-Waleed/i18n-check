import { describe, expect, it } from 'vitest'

import { check } from '../src/check.js'
import { withProject } from './helpers.js'

describe('claimed behavior', () => {
	it('resolves t(common:save) to common.json', async () => {
		await withProject({
			'public/locales/en/common.json': JSON.stringify({ save: 'Save' }),
			'public/locales/en/admin.json': JSON.stringify({ save: 'Save admin' }),
			'public/locales/ar/common.json': JSON.stringify({ save: 'احفظ' }),
			'public/locales/ar/admin.json': JSON.stringify({ save: 'احفظ المشرف' }),
			'src/index.ts': `export function render(t: (key: string) => string) { t('common:save') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['admin:save'])
		})
	})

	it('counts t.raw as a use and skips missingParams', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({ title: 'Hello {name}', leftover: 'Leftover' }),
			'messages/ar.json': JSON.stringify({ title: 'مرحبا {name}', leftover: 'متبقي' }),
			'src/page.ts': `
				export function Page() {
					const t = useTranslations()
					return t.raw('title')
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: { functions: ['t', 't.raw'] } })
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['leftover'])
		})
	})

	it('requires nested and mixed rich tags on t.rich', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				nested: 'This is <important><very>very</very> important</important>',
				mixed: 'Hello {name}, <link>here</link>',
			}),
			'messages/ar.json': JSON.stringify({
				nested: 'هذا <important><very>جدا</very> مهم</important>',
				mixed: 'مرحبا {name}، <link>هنا</link>',
			}),
			'src/page.tsx': `
				export function Page() {
					const t = useTranslations()
					t.rich('nested', {
						important: (chunks: unknown) => chunks,
						very: (chunks: unknown) => chunks,
					})
					t.rich('mixed', { name: 'Ada', link: (chunks: unknown) => chunks })
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
			expect(result.ok).toBe(true)
		})

		await withProject({
			'messages/en.json': JSON.stringify({
				nested: 'This is <important><very>very</very> important</important>',
			}),
			'messages/ar.json': JSON.stringify({
				nested: 'هذا <important><very>جدا</very> مهم</important>',
			}),
			'src/page.tsx': `
				export function Page() {
					const t = useTranslations()
					return t.rich('nested', { important: (chunks: unknown) => chunks })
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.rule === 'missingParams' && issue.message.includes('very'))).toBe(true)
		})
	})

	it('reads default-exported and re-exported tag objects', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				AuthLogin: { noAccountRich: "Don't have an account? <signUp>Sign up</signUp>" },
			}),
			'messages/ar.json': JSON.stringify({
				AuthLogin: { noAccountRich: 'ليس لديك حساب؟ <signUp>سجل</signUp>' },
			}),
			'src/richTextTags.tsx': `
				const tags = { signUp: (chunks: unknown) => chunks }
				export default tags
				export { tags }
			`,
			'src/reexport.ts': `export { tags } from './richTextTags'\n`,
			'src/page.tsx': `
				import tags from './richTextTags'
				import { tags as shared } from './reexport'
				export function Page() {
					const t = useTranslations()
					t.rich('AuthLogin.noAccountRich', tags)
					t.rich('AuthLogin.noAccountRich', shared)
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
		})
	})

	it('falls back to the first locale when en is absent', async () => {
		await withProject({
			'locales/de.json': JSON.stringify({ title: 'Titel', extra: 'Extra' }),
			'locales/fr.json': JSON.stringify({ title: 'Titre' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('title') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.stats.locales).toEqual(['de', 'fr'])
			expect(result.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['extra'])
			expect(result.issues.find((issue) => issue.rule === 'unused')?.file).toBe('locales/de.json')
		})
	})

	it('checks double-brace placeholders when that style is selected', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Save {{name}} {other}' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ {{name}} {other}' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: { placeholderSyntax: 'double-brace' } })
			const params = result.issues.filter((issue) => issue.rule === 'missingParams')
			expect(params.some((issue) => issue.message.includes('{name}'))).toBe(true)
			expect(params.some((issue) => issue.message.includes('{other}'))).toBe(false)
		})
	})

	it('accepts a valid ICU select and warns on a broken selectordinal', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({
				status: '{gender, select, female {She} male {He} other {They}} online.',
			}),
			'locales/ar.json': JSON.stringify({
				status: '{gender, select, female {هي} male {هو} other {هم}} متصل.',
			}),
			'src/app.ts': `export function render(t: (key: string, params?: Record<string, unknown>) => string) { t('status', { gender: 'female' }) }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'icu')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
			expect(result.ok).toBe(true)
		})

		await withProject({
			'locales/en.json': JSON.stringify({
				year: '{year, selectordinal, one {#st}',
			}),
			'locales/ar.json': JSON.stringify({
				year: '{year, selectordinal, other {#}}',
			}),
			'src/app.ts': `export function render(t: (key: string, params?: Record<string, unknown>) => string) { t('year', { year: 1 }) }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.rule === 'icu' && issue.severity === 'warning')).toBe(true)
		})
	})

	it('scans JavaScript and JSX and accepts en-US', async () => {
		await withProject({
			'locales/en-US.json': JSON.stringify({ save: 'Save', title: 'Title' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ', title: 'عنوان' }),
			'src/app.js': `export function render(t) { t('save') }\n`,
			'src/page.jsx': `export function Page() { return t('title') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.stats.locales).toEqual(['ar', 'en-US'])
			expect(result.stats.calls).toBe(2)
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
			expect(result.ok).toBe(true)
		})
	})

	it('still records bound next-intl helpers when functions lists only t', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({ Legal: { agreeTerms: 'Agree' } }),
			'messages/ar.json': JSON.stringify({ Legal: { agreeTerms: 'وافق' } }),
			'src/page.tsx': `
				export function Page() {
					const t = useTranslations('Legal')
					t.has('agreeTerms')
					t.rich('agreeTerms')
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: { functions: ['t'] } })
			expect(result.stats.calls).toBe(2)
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
		})
	})

	it('treats plural and context suffixes as used while missing still looks up the called key', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({
				item_one: 'One',
				item_other: 'Many',
				item_male: 'Male',
				item_male_other: 'Males',
			}),
			'locales/ar.json': JSON.stringify({
				item_one: 'واحد',
				item_other: 'كثير',
				item_male: 'ذكر',
				item_male_other: 'ذكور',
			}),
			'src/app.ts': `
				export function render(t: (key: string, options?: Record<string, unknown>) => string) {
					t('item')
					t('item', { context: 'male' })
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missing').map((issue) => issue.key)).toEqual(['item'])
		})
	})
})
