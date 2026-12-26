import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { check } from '../src/check.js'
import { applyUserConfig, resolveConfig } from '../src/config.js'
import { renderReport } from '../src/reporters/index.js'
import { renderGithub } from '../src/reporters/github.js'
import type { CheckResult } from '../src/types.js'
import { withProject } from './helpers.js'

const fixture = (...parts: string[]) => join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', ...parts)

describe('fixtures and config', () => {
	it('checks i18next and next-intl trees with zero config', async () => {
		const i18next = await check({ cwd: fixture('i18next') })
		const nextIntl = await check({ cwd: fixture('next-intl') })
		expect(i18next.issues.filter((issue) => issue.rule !== 'unused'), JSON.stringify(i18next.issues, null, 2)).toEqual([])
		expect(i18next.issues.filter((issue) => issue.rule === 'unused').map((issue) => issue.key)).toEqual(['common:legacy'])
		expect(nextIntl.issues, JSON.stringify(nextIntl.issues, null, 2)).toEqual([])
		expect(i18next.stats.calls).toBeGreaterThan(0)
		expect(nextIntl.stats.calls).toBe(3)
	})

	it('checks a vue-i18n tree with zero config', async () => {
		const vue = await check({ cwd: fixture('vue-i18n') })
		expect(vue.issues, JSON.stringify(vue.issues, null, 2)).toEqual([])
		expect(vue.stats.calls).toBe(3)
	})

	it('checks a feature-locale tree from its config file', async () => {
		const result = await check({ cwd: fixture('feature-locales') })
		expect(result.issues, JSON.stringify(result.issues, null, 2)).toEqual([])
		expect(result.stats.catalogFiles).toBe(4)
		expect(result.stats.sourceKeys).toBe(3)
	})

	it('lets a config file override the default preset', async () => {
		await withProject({
			'i18n-check.config.json': JSON.stringify({
				rules: { unused: 'off' },
				functions: ['i18n.t'],
			}),
		}, async (dir) => {
			const fromFile = await resolveConfig(dir)
			expect(fromFile.preset).toBe('default')
			expect(fromFile.rules.unused).toBe('off')
			expect(fromFile.rules.missing).toBe('error')
			expect(fromFile.functions).toEqual(['i18n.t'])

			const flagged = await resolveConfig(dir, { preset: 'default' })
			expect(flagged.preset).toBe('default')
			expect(flagged.rules.unused).toBe('off')
			expect(flagged.functions).toEqual(['i18n.t'])
		})
	})

	it('overlays an inline config on the selected preset', () => {
		const resolved = applyUserConfig(
			{ preset: 'default', rules: { unused: 'error', missing: 'error', parity: 'error', placeholderMismatch: 'error', placeholderSyntax: 'error', missingParams: 'error', keyConvention: 'error', indentation: 'error', wrongLanguage: 'error', icu: 'off' }, localeGlobs: [], sourceGlobs: [], ignoreGlobs: [], functions: [], namespace: 'none', placeholderSyntax: 'single-brace', allowedLowercasePrefixes: [], expectedIndentation: 4, scriptByLocale: {}, ignoreKeys: [], skipDirectories: [] },
			{ rules: { indentation: 'off' } },
		)
		expect(resolved.rules.indentation).toBe('off')
		expect(resolved.rules.unused).toBe('error')
	})
})

describe('reporters', () => {
	it('renders GitHub annotations and JSON', () => {
		const result: CheckResult = {
			ok: false,
			hasErrors: true,
			hasWarnings: true,
			fixesApplied: 0,
			stats: {
				locales: ['en'],
				catalogFiles: 1,
				sourceKeys: 1,
				sourceFiles: 1,
				calls: 1,
				issuesByRule: { missing: 1, unused: 1 },
				errorCount: 1,
				warningCount: 1,
			},
			issues: [
				{ rule: 'missing', severity: 'error', message: 'Key not found', file: 'src/a.ts', line: 4, column: 2, key: 'Users.title' },
				{ rule: 'unused', severity: 'warning', message: 'Unused key', file: 'src/locales/en.json', key: 'Users.extra' },
			],
		}
		expect(renderGithub(result)).toContain('::error file=src/a.ts,line=4,col=2::missing: Key not found')
		expect(renderGithub(result)).toContain('::warning file=src/locales/en.json,line=1,col=1::unused: Unused key')
		const json = JSON.parse(renderReport(result, 'json')) as CheckResult
		expect(json.stats.errorCount).toBe(1)
	})
})
