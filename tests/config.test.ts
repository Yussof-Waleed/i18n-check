import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

import { check } from '../src/check.js'
import { resolveConfig } from '../src/config.js'
import { withProject } from './helpers.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const cli = join(root, 'dist', 'cli.js')
const fixture = (...parts: string[]) => join(root, 'fixtures', ...parts)

describe('config loading', () => {
	it('loads ts, mjs, and js config files', async () => {
		await withProject({
			'i18n-check.config.ts': `export default { rules: { unused: 'off' }, functions: ['i18n.t'] }\n`,
		}, async (dir) => {
			const resolved = await resolveConfig(dir)
			expect(resolved.rules.unused).toBe('off')
			expect(resolved.functions).toEqual(['i18n.t'])
		})

		await withProject({
			'i18n-check.config.mjs': `export default { rules: { unused: 'error' }, sourceLocale: 'ar' }\n`,
		}, async (dir) => {
			const resolved = await resolveConfig(dir)
			expect(resolved.rules.unused).toBe('error')
			expect(resolved.sourceLocale).toBe('ar')
		})

		await withProject({
			'i18n-check.config.js': `export default { placeholderSyntax: 'dollar' }\n`,
		}, async (dir) => {
			const resolved = await resolveConfig(dir)
			expect(resolved.placeholderSyntax).toBe('dollar')
		})
	})

	it('loads a non-default config path', async () => {
		await withProject({
			'cfg/custom.json': JSON.stringify({ functions: ['i18n.t'], rules: { unused: 'off' } }),
			'locales/en.json': JSON.stringify({ save: 'Save', title: 'Title' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ', title: 'عنوان' }),
			'src/app.ts': `i18n.t('save')\nt('title')\n`,
		}, async (dir) => {
			const resolved = await resolveConfig(dir, { configPath: 'cfg/custom.json' })
			expect(resolved.functions).toEqual(['i18n.t'])
			const result = await check({ cwd: dir, configPath: 'cfg/custom.json' })
			expect(result.stats.calls).toBe(1)
			expect(result.issues.filter((issue) => issue.rule === 'unused')).toEqual([])
		})
	})

	it('honors sourceLocale, locales, sourceGlobs, and ignoreGlobs', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({ title: 'Title', extra: 'Extra' }),
			'locales/ar.json': JSON.stringify({ title: 'عنوان', extra: 'إضافي' }),
			'locales/fr.json': JSON.stringify({ title: 'Titre' }),
			'src/keep.ts': `export function render(t: (key: string) => string) { t('title') }\n`,
			'src/skip.ts': `export function skip(t: (key: string) => string) { t('missing') }\n`,
			'lib/other.ts': `export function other(t: (key: string) => string) { t('extra') }\n`,
		}, async (dir) => {
			const source = await check({
				cwd: dir,
				config: { sourceLocale: 'ar', locales: ['en', 'ar'], rules: { unused: 'off', parity: 'off' } },
			})
			expect(source.stats.locales).toEqual(['ar', 'en'])
			expect(source.issues.filter((issue) => issue.rule === 'missing').map((issue) => issue.key)).toEqual(['missing'])

			const scoped = await check({
				cwd: dir,
				config: {
					sourceGlobs: ['src/**/*.ts'],
					ignoreGlobs: ['src/skip.ts'],
					rules: { unused: 'off' },
				},
			})
			expect(scoped.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
			expect(scoped.stats.calls).toBe(1)
		})
	})

	it('uses filename namespaces and dollar placeholders', async () => {
		await withProject({
			'strings/en.json': JSON.stringify({ save: 'Save' }),
			'strings/ar.json': JSON.stringify({ save: 'احفظ' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('en:save') }\n`,
		}, async (dir) => {
			const result = await check({
				cwd: dir,
				config: {
					localeGlobs: ['strings/{locale}.json'],
					namespace: 'filename',
					rules: { unused: 'off' },
				},
			})
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
		})

		await withProject({
			'locales/en.json': JSON.stringify({ price: 'Pay ${amount}' }),
			'locales/ar.json': JSON.stringify({ price: 'ادفع ${amount}' }),
			'src/ok.ts': `export function render(t: (key: string, params?: Record<string, unknown>) => string) { t('price', { amount: 3 }) }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: { placeholderSyntax: 'dollar' } })
			expect(result.issues.filter((issue) => issue.rule === 'missingParams')).toEqual([])
		})

		await withProject({
			'locales/en.json': JSON.stringify({ price: 'Pay ${amount}' }),
			'locales/ar.json': JSON.stringify({ price: 'ادفع ${amount}' }),
			'src/bad.ts': `export function render(t: (key: string) => string) { t('price') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir, config: { placeholderSyntax: 'dollar' } })
			expect(result.issues.some((issue) => issue.rule === 'missingParams' && issue.key === 'price')).toBe(true)
		})
	})

	it('reports missing catalogs, invalid JSON, and skips declaration files', async () => {
		await withProject({
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.some((issue) => issue.message.includes('No JSON locale catalogs found'))).toBe(true)
		})

		await withProject({
			'locales/en.json': '{',
			'locales/ar.json': '{ "save": "احفظ" }\n',
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			await expect(check({ cwd: dir })).rejects.toThrow(/Invalid JSON/)
		})

		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Save' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
			'src/hidden.d.ts': `t('ghost')\n`,
		}, async (dir) => {
			const result = await check({ cwd: dir })
			expect(result.issues.filter((issue) => issue.rule === 'missing')).toEqual([])
			expect(result.stats.calls).toBe(1)
		})
	})
})

describe('cli process', () => {
	beforeAll(() => {
		if (!existsSync(cli)) {
			const built = spawnSync('npm', ['run', 'build'], { cwd: root, encoding: 'utf8' })
			expect(built.status, built.stderr).toBe(0)
		}
	})

	it('prints help and exits 0', () => {
		const result = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' })
		expect(result.status).toBe(0)
		expect(result.stdout).toContain('Usage:')
		expect(result.stdout).toContain('--format')
	})

	it('exits 0 for warnings and 1 for errors', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Save', extra: 'Extra' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ', extra: 'إضافي' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const warned = spawnSync(process.execPath, [cli, '--format', 'json'], {
				cwd: dir,
				encoding: 'utf8',
			})
			expect(warned.status).toBe(0)
			const body = JSON.parse(warned.stdout) as { hasErrors: boolean; hasWarnings: boolean }
			expect(body.hasErrors).toBe(false)
			expect(body.hasWarnings).toBe(true)

			const pretty = spawnSync(process.execPath, [cli, '--format', 'pretty'], {
				cwd: dir,
				encoding: 'utf8',
			})
			expect(pretty.status).toBe(0)
			expect(pretty.stdout).toContain('unused')

			const github = spawnSync(process.execPath, [cli], {
				cwd: dir,
				encoding: 'utf8',
				env: { ...process.env, GITHUB_ACTIONS: 'true' },
			})
			expect(github.status).toBe(0)
			expect(github.stdout).toContain('::warning')
			expect(github.stdout).toContain('unused:')
		})
	})

	it('removes unused keys with --fix', async () => {
		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Save', extra: 'Extra' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ', extra: 'إضافي' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('save') }\n`,
		}, async (dir) => {
			const fixed = spawnSync(process.execPath, [cli, '--fix', '--format', 'json'], {
				cwd: dir,
				encoding: 'utf8',
			})
			expect(fixed.status).toBe(0)
			const { readFile } = await import('node:fs/promises')
			const en = await readFile(join(dir, 'locales/en.json'), 'utf8')
			const ar = await readFile(join(dir, 'locales/ar.json'), 'utf8')
			expect(en).not.toContain('extra')
			expect(ar).not.toContain('extra')
			expect(en).toContain('save')
		})
	})

	it('exits 0 for a clean fixture and 1 when a key is missing', async () => {
		const clean = spawnSync(process.execPath, [cli, '--format', 'json'], {
			cwd: fixture('vue-i18n'),
			encoding: 'utf8',
		})
		expect(clean.status).toBe(0)
		const report = JSON.parse(clean.stdout) as { hasErrors: boolean; stats: { calls: number } }
		expect(report.hasErrors).toBe(false)
		expect(report.stats.calls).toBe(3)

		await withProject({
			'locales/en.json': JSON.stringify({ save: 'Save' }),
			'locales/ar.json': JSON.stringify({ save: 'احفظ' }),
			'src/app.ts': `export function render(t: (key: string) => string) { t('missing') }\n`,
		}, async (dir) => {
			const failed = spawnSync(process.execPath, [cli, '--format', 'json'], {
				cwd: dir,
				encoding: 'utf8',
			})
			expect(failed.status).toBe(1)
			const body = JSON.parse(failed.stdout) as { hasErrors: boolean }
			expect(body.hasErrors).toBe(true)
		})
	})
})
