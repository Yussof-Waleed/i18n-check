import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { check } from '../src/check.js'
import { renderReport } from '../src/reporters/index.js'
import { featureConfig, indentedLocale, withProject } from './helpers.js'

const users = {
	'src/features/users/locales/en.json': indentedLocale({
		Users: { title: 'Title {name}', saved: 'Saved' },
	}),
	'src/features/users/locales/ar.json': indentedLocale({
		Users: { title: 'عنوان {name}', saved: 'تم الحفظ' },
	}),
	'src/features/users/service.ts': `
		export function labels(i18n: { t: (key: string, params?: Record<string, unknown>) => string }, name: string) {
			i18n.t('Users.title', { name })
			i18n.t('Users.saved')
		}
	`,
}

describe('rules', () => {
	it('passes a consistent feature catalog', async () => {
		await withProject(users, async (dir) => {
			const result = await check({ cwd: dir, config: featureConfig })
			expect(result.issues).toEqual([])
			expect(result.ok).toBe(true)
		})
	})

	it('reports missing keys, suggestions, and parity gaps', async () => {
		await withProject({
			...users,
			'src/features/users/service.ts': `
				export function labels(i18n: { t: (k: string) => string }) {
					i18n.t('Users.missing')
					i18n.t('users.title')
					i18n.t('Stock_Ins.title')
				}
			`,
			'src/features/users/locales/en.json': indentedLocale({
				Users: { title: 'Title' },
				StockIns: { title: 'In' },
			}),
			'src/features/users/locales/ar.json': indentedLocale({
				Users: { title: 'عنوان' },
			}),
		}, async (dir) => {
			const result = await check({ cwd: dir, config: featureConfig })
			const missing = result.issues.filter((issue) => issue.rule === 'missing')
			expect(missing.map((issue) => issue.key)).toEqual(expect.arrayContaining(['Users.missing']))
			expect(missing.find((issue) => issue.key === 'users.title')?.suggestion).toBe('Users.title')
			expect(missing.find((issue) => issue.key === 'Stock_Ins.title')?.suggestion).toBe('StockIns.title')
			expect(result.issues.some((issue) => issue.rule === 'parity' && issue.key === 'StockIns.title')).toBe(true)
		})
	})

	it('reports placeholder, language, convention, unused, and param issues', async () => {
		await withProject({
			'src/features/users/locales/en.json': indentedLocale({
				users: { title: 'Hello {{name}}', extra: 'مرحبا' },
			}),
			'src/features/users/locales/ar.json': indentedLocale({
				users: { title: 'مرحبا', extra: 'Hello' },
			}),
			'src/features/users/service.ts': `
				export function labels(i18n: { t: (key: string, params?: Record<string, unknown>) => string }) {
					i18n.t('users.title', { other: 1 })
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: featureConfig })
			const rules = result.issues.map((issue) => issue.rule)
			expect(rules).toEqual(expect.arrayContaining([
				'keyConvention',
				'placeholderMismatch',
				'placeholderSyntax',
				'missingParams',
				'unused',
				'wrongLanguage',
			]))
		})
	})

	it('reports static missing keys even when a dynamic prefix covers them', async () => {
		await withProject({
			'src/features/users/locales/en.json': indentedLocale({
				Users: { fields: { name: 'Name' } },
			}),
			'src/features/users/locales/ar.json': indentedLocale({
				Users: { fields: { name: 'اسم' } },
			}),
			'src/features/users/service.ts': `
				export function labels(i18n: { t: (key: string) => string }, field: string) {
					i18n.t(\`Users.fields.\${field}\`)
					i18n.t('Users.fields.typo')
					i18n.t('Users.fields.typo')
					i18n.t('Users.fields')
					i18n.t('Users.fields.name')
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: featureConfig })
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missing').map((issue) => issue.key)).toEqual([
				'Users.fields.typo', 'Users.fields',
			])
		})
	})

	it('covers dynamic keys and requires localizeValue children', async () => {
		await withProject({
			'src/features/users/locales/en.json': indentedLocale({
				Users: { fields: { name: 'Name' } },
				enums: { Status: { active: 'Active' } },
			}),
			'src/features/users/locales/ar.json': indentedLocale({
				Users: { fields: { name: 'اسم' } },
				enums: { Status: { active: 'نشط' } },
			}),
			'src/features/users/service.ts': `
				export function labels(i18n: { t: (key: string) => string; localizeValue: (feature: string, key: string) => string }, field: string, status: string) {
					i18n.t(\`Users.fields.\${field}\`)
					i18n.localizeValue('enums.Status', status)
					i18n.localizeValue('enums.Missing', status)
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: featureConfig })
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missing').map((issue) => issue.key)).toEqual(['enums.Missing'])
		})
	})

	it('removes unused keys from every locale when --fix is set', async () => {
		await withProject({
			...users,
			'src/features/users/locales/en.json': indentedLocale({
				Users: { title: 'Title {name}', saved: 'Saved', extra: 'Extra' },
			}),
			'src/features/users/locales/ar.json': indentedLocale({
				Users: { title: 'عنوان {name}', saved: 'تم الحفظ', extra: 'إضافي' },
			}),
		}, async (dir) => {
			const result = await check({ cwd: dir, config: featureConfig, fix: true })
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
			expect(result.fixesApplied).toBeGreaterThan(0)
			const en = await readFile(join(dir, 'src/features/users/locales/en.json'), 'utf8')
			const ar = await readFile(join(dir, 'src/features/users/locales/ar.json'), 'utf8')
			expect(en).not.toContain('extra')
			expect(ar).not.toContain('extra')
			expect(en).toContain('saved')
		})
	})

	it('flags a bare key that exists in more than one namespace', async () => {
		await withProject({
			'public/locales/en/common.json': '{ "save": "Save" }\n',
			'public/locales/en/admin.json': '{ "save": "Save admin" }\n',
			'public/locales/ar/common.json': '{ "save": "احفظ" }\n',
			'public/locales/ar/admin.json': '{ "save": "احفظ" }\n',
			'src/index.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			const missing = result.issues.find((issue) => issue.rule === 'missing')
			expect(missing?.message).toMatch(/more than one namespace/)
			expect(missing?.suggestion).toContain('common:save')
			expect(missing?.suggestion).toContain('admin:save')
		})
	})

	it('treats plural suffixes as used and ignores listed keys', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({ item_one: 'One', item_other: 'Many', extra: 'No', draft: 'Later' }),
			'locales/ar.json': JSON.stringify({ item_one: 'واحد', item_other: 'كثير', extra: 'لا', draft: 'لاحقا' }),
			'src/app.ts': 'export function render(t: (key: string) => string) { t(\'item\') }\n',
		}, async (dir) => {
			const result = await check({ cwd: dir, config: { ignoreKeys: ['draft'] } })
			expect(result.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['extra'])
			expect(renderReport(result, 'pretty')).toContain('unused 1')
			expect(renderReport(result, 'pretty')).toContain('icu 0')
		})
	})

	it('treats a string context as a used key', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({
				item_male: 'Male',
				item_male_other: 'Males',
				item_female: 'Female',
			}),
			'locales/ar.json': JSON.stringify({
				item_male: 'ذكر',
				item_male_other: 'ذكور',
				item_female: 'أنثى',
			}),
			'src/app.ts': 'export function render(t: (key: string, options?: Record<string, unknown>) => string) { t(\'item\', { context: \'male\' }) }\n',
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['item_female'])
		})
	})

	it('skips missingParams for t.has and checks next-intl rich tags', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				AuthLogin: {
					noAccountRich: "Don't have an account? <signUp>Sign up</signUp>",
					hello: 'Hello {name}, <link>here</link>',
				},
				Legal: {
					agreementTerms: 'By continuing, you agree to our <terms>Terms of Service</terms> and <privacy>Privacy Policy</privacy>.',
				},
			}),
			'messages/ar.json': JSON.stringify({
				AuthLogin: {
					noAccountRich: 'ليس لديك حساب؟ <signUp>سجل</signUp>',
					hello: 'مرحبا {name}، <link>هنا</link>',
				},
				Legal: {
					agreementTerms: 'بالمتابعة فإنك توافق على <terms>الشروط</terms> و<privacy>الخصوصية</privacy>.',
				},
			}),
			'src/page.tsx': `
				export function Page() {
					const t = useTranslations()
					t.has('AuthLogin.noAccountRich')
					t.rich('AuthLogin.noAccountRich', { signUp: (chunks: unknown) => chunks })
					t.rich('AuthLogin.hello', { name: 'Ada', link: (chunks: unknown) => chunks })
					t.rich('Legal.agreementTerms', { terms: (chunks: unknown) => chunks, privacy: (chunks: unknown) => chunks })
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
			expect(result.ok).toBe(true)
		})
	})

	it('reports missing and extra rich tag handlers', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				Legal: {
					agreementTerms: 'Agree to <terms>Terms</terms> and <privacy>Privacy</privacy>.',
				},
			}),
			'messages/ar.json': JSON.stringify({
				Legal: {
					agreementTerms: 'وافق على <terms>الشروط</terms> و<privacy>الخصوصية</privacy>.',
				},
			}),
			'src/page.tsx': `
				export function Page() {
					const t = useTranslations('Legal')
					t.rich('agreementTerms', { terms: (chunks: unknown) => chunks })
					t.markup('agreementTerms', {
						terms: (chunks: unknown) => chunks,
						privacy: (chunks: unknown) => chunks,
						extra: (chunks: unknown) => chunks,
					})
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			const params = result.issues.filter((issue) => issue.rule === 'missingParams')
			expect(params.some((issue) => issue.message.includes('privacy'))).toBe(true)
			expect(params.some((issue) => issue.message.includes('extra'))).toBe(true)
		})
	})

	it('binds getTranslations namespaces for missing and unused checks', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				Legal: { agreeTerms: 'Agree', leftover: 'Leftover' },
			}),
			'messages/ar.json': JSON.stringify({
				Legal: { agreeTerms: 'وافق', leftover: 'متبقي' },
			}),
			'src/page.ts': `
				export async function Page() {
					const t = await getTranslations({ locale: 'en', namespace: 'Legal' })
					return t('agreeTerms')
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['Legal.leftover'])
		})
	})

	it('resolves shared rich tag objects and skips incomplete render-prop maps', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				AuthLogin: { noAccountRich: "Don't have an account? <signUp>Sign up</signUp>" },
			}),
			'messages/ar.json': JSON.stringify({
				AuthLogin: { noAccountRich: 'ليس لديك حساب؟ <signUp>سجل</signUp>' },
			}),
			'src/richTextTags.tsx': `
				export const tags = { signUp: (chunks: unknown) => chunks }
			`,
			'src/page.tsx': `
				import { tags } from './richTextTags'
				export function Page() {
					const t = useTranslations()
					const local = { signUp: (chunks: unknown) => chunks }
					t.rich('AuthLogin.noAccountRich', local)
					t.rich('AuthLogin.noAccountRich', { ...local })
					t.rich('AuthLogin.noAccountRich', tags)
					t.rich('AuthLogin.noAccountRich', { ...tags })
					return null
				}
				export function RenderProp({ children }: { children: (tags: Record<string, unknown>) => unknown }) {
					const t = useTranslations()
					return children.length ? t.rich('AuthLogin.noAccountRich', { signUp: (chunks: unknown) => chunks }) : null
				}
				export function Dynamic({ tags }: { tags: Record<string, unknown> }) {
					const t = useTranslations()
					return t.rich('AuthLogin.noAccountRich', tags)
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
		})
	})

	it('flags bound next-intl t() on tagged copy and ignores i18next markup', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				AuthLogin: { noAccountRich: "Don't have an account? <signUp>Sign up</signUp>" },
			}),
			'messages/ar.json': JSON.stringify({
				AuthLogin: { noAccountRich: 'ليس لديك حساب؟ <signUp>سجل</signUp>' },
			}),
			'src/page.tsx': `
				export function Page() {
					const t = useTranslations()
					return t('AuthLogin.noAccountRich')
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.rule === 'missingParams' && issue.message.includes('t.rich'))).toBe(true)
		})

		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Click <strong>here</strong>' }),
			'locales/ar.json': JSON.stringify({ save: 'اضغط <strong>هنا</strong>' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
		})
	})

	it('reports rich tag mismatches across locales and ignores HTML attributes', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				Legal: { agreementTerms: 'Agree to <terms>Terms</terms> and <privacy>Privacy</privacy>.' },
			}),
			'messages/ar.json': JSON.stringify({
				Legal: { agreementTerms: 'وافق على <terms>الشروط</terms>.' },
			}),
			'src/page.tsx': `
				export function Page() {
					const t = useTranslations('Legal')
					return t.rich('agreementTerms', { terms: (chunks: unknown) => chunks, privacy: (chunks: unknown) => chunks })
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.rule === 'placeholderMismatch' && issue.key === 'Legal.agreementTerms')).toBe(true)
		})

		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Click <a href="/x">here</a>' }),
			'locales/ar.json': JSON.stringify({ save: 'اضغط هنا' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'placeholderMismatch')).toEqual([])
		})
	})

	it('binds aliased getTranslations namespaces for missing and unused checks', async () => {
		await withProject({
			'messages/en.json': JSON.stringify({
				Legal: { agreeTerms: 'Agree', leftover: 'Leftover' },
			}),
			'messages/ar.json': JSON.stringify({
				Legal: { agreeTerms: 'وافق', leftover: 'متبقي' },
			}),
			'src/page.ts': `
				import { getTranslations as getT } from 'next-intl/server'
				export async function Page() {
					const t = await getT('Legal')
					return t('agreeTerms')
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['Legal.leftover'])
		})
	})

	it('reports empty strings, ICU syntax, and shape mismatches', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({
				title: '',
				count: '{count, plural, one {# item}',
				label: 'Label',
			}),
			'locales/ar.json': JSON.stringify({
				title: '',
				count: '{count, plural, one {# عنصر} other {# عناصر}}',
				label: { text: 'عنوان' },
			}),
			'src/app.ts': 'export function render(t: (key: string) => string) { t(\'title\') }\n',
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.rule === 'missing' && issue.key === 'title' && issue.message.includes('empty'))).toBe(true)
			expect(result.issues.some((issue) => issue.rule === 'icu' && issue.key === 'count')).toBe(true)
			expect(result.issues.some((issue) => issue.rule === 'parity' && issue.key === 'label' && issue.message.includes('object'))).toBe(true)
		})
	})
})
