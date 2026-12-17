import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { check } from '../src/check.js'
import { denamoLocale, withProject } from './helpers.js'

const users = {
	'src/features/users/locales/en.json': denamoLocale({
		Users: { title: 'Title {name}', saved: 'Saved' },
	}),
	'src/features/users/locales/ar.json': denamoLocale({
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
	it('passes a consistent Denamo catalog', async () => {
		await withProject(users, async (dir) => {
			const result = await check({ cwd: dir, preset: 'denamo' })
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
			'src/features/users/locales/en.json': denamoLocale({
				Users: { title: 'Title' },
				StockIns: { title: 'In' },
			}),
			'src/features/users/locales/ar.json': denamoLocale({
				Users: { title: 'عنوان' },
			}),
		}, async (dir) => {
			const result = await check({ cwd: dir, preset: 'denamo' })
			const missing = result.issues.filter((issue) => issue.rule === 'missing')
			expect(missing.map((issue) => issue.key)).toEqual(expect.arrayContaining(['Users.missing']))
			expect(missing.find((issue) => issue.key === 'users.title')?.suggestion).toBe('Users.title')
			expect(missing.find((issue) => issue.key === 'Stock_Ins.title')?.suggestion).toBe('StockIns.title')
			expect(result.issues.some((issue) => issue.rule === 'parity' && issue.key === 'StockIns.title')).toBe(true)
		})
	})

	it('reports placeholder, language, convention, unused, and param issues', async () => {
		await withProject({
			'src/features/users/locales/en.json': denamoLocale({
				users: { title: 'Hello {{name}}', extra: 'مرحبا' },
			}),
			'src/features/users/locales/ar.json': denamoLocale({
				users: { title: 'مرحبا', extra: 'Hello' },
			}),
			'src/features/users/service.ts': `
				export function labels(i18n: { t: (key: string, params?: Record<string, unknown>) => string }) {
					i18n.t('users.title', { other: 1 })
				}
			`,
		}, async (dir) => {
			const result = await check({ cwd: dir, preset: 'denamo' })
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

	it('covers dynamic keys and requires localizeValue children', async () => {
		await withProject({
			'src/features/users/locales/en.json': denamoLocale({
				Users: { fields: { name: 'Name' } },
				enums: { Status: { active: 'Active' } },
			}),
			'src/features/users/locales/ar.json': denamoLocale({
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
			const result = await check({ cwd: dir, preset: 'denamo' })
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
			expect(result.issues.filter((issue) => issue.rule === 'missing').map((issue) => issue.key)).toEqual(['enums.Missing'])
		})
	})

	it('removes unused keys from every locale when --fix is set', async () => {
		await withProject({
			...users,
			'src/features/users/locales/en.json': denamoLocale({
				Users: { title: 'Title {name}', saved: 'Saved', extra: 'Extra' },
			}),
			'src/features/users/locales/ar.json': denamoLocale({
				Users: { title: 'عنوان {name}', saved: 'تم الحفظ', extra: 'إضافي' },
			}),
		}, async (dir) => {
			const result = await check({ cwd: dir, preset: 'denamo', fix: true })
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
})
