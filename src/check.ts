import { isIgnored, listRelativeFiles } from './glob.js'
import { applyUserConfig, assertPreset, presetByName, resolveConfig } from './config.js'
import { applyFixes } from './fix.js'
import { loadCatalog } from './loadCatalogs.js'
import { runRules } from './rules/run.js'
import { scanSources } from './scan.js'
import type { CheckResult, CheckStats, Issue, PresetName, RuleName, Severity, UserConfig } from './types.js'

export type CheckOptions = {
	cwd?: string
	preset?: PresetName
	configPath?: string
	fix?: boolean
	config?: UserConfig
}

export async function check(options: CheckOptions = {}): Promise<CheckResult> {
	const cwd = options.cwd ?? process.cwd()
	const resolved = await resolveOptions(cwd, options)
	const analyzed = await analyze(cwd, resolved)
	if (!options.fix || analyzed.issues.length === 0) return analyzed

	const applied = await applyFixes(cwd, analyzed.issues, resolved.expectedIndentation)
	if (applied === 0) return analyzed
	const again = await analyze(cwd, resolved)
	again.fixesApplied = applied
	return again
}

async function resolveOptions(cwd: string, options: CheckOptions) {
	if (options.config && !options.configPath) {
		const presetName = assertPreset(options.preset ?? options.config.preset)
		const { preset: _preset, ...rest } = options.config
		return applyUserConfig(presetByName(presetName), rest)
	}
	const resolved = await resolveConfig(cwd, { preset: options.preset, configPath: options.configPath })
	if (!options.config) return resolved
	const { preset: _preset, ...rest } = options.config
	return applyUserConfig(resolved, rest)
}

async function analyze(cwd: string, config: Awaited<ReturnType<typeof resolveOptions>>): Promise<CheckResult> {
	const files = (await listRelativeFiles(cwd, config.skipDirectories))
		.filter((file) => !isIgnored(file, config.ignoreGlobs))
	const catalog = await loadCatalog(cwd, config, files)
	if (catalog.files.length === 0) {
		const issue: Issue = {
			rule: 'missing',
			severity: 'error',
			message: 'No JSON locale catalogs found. Add locale files or set localeGlobs in i18n-check.config.json.',
		}
		return summarize(catalog, { fileCount: 0, calls: [] }, [issue], 0, config.rules)
	}

	const scan = await scanSources(cwd, files, config)
	const issues = runRules(config, catalog, scan.calls, scan.dynamicPatterns)
	return summarize(catalog, scan, issues, 0, config.rules)
}

function summarize(
	catalog: { locales: string[]; files: unknown[]; sourceIds: string[] },
	scan: { fileCount: number; calls: unknown[] },
	issues: Issue[],
	fixesApplied: number,
	rules: Record<RuleName, Severity>,
): CheckResult {
	const issuesByRule: Partial<Record<RuleName, number>> = {}
	let errorCount = 0
	let warningCount = 0
	for (const issue of issues) {
		issuesByRule[issue.rule] = (issuesByRule[issue.rule] ?? 0) + 1
		if (issue.severity === 'error') errorCount += 1
		else warningCount += 1
	}
	const stats: CheckStats = {
		locales: catalog.locales,
		catalogFiles: catalog.files.length,
		sourceKeys: catalog.sourceIds.length,
		sourceFiles: scan.fileCount,
		calls: scan.calls.length,
		issuesByRule,
		checkedRules: (Object.keys(rules) as RuleName[]).filter((rule) => rules[rule] !== 'off'),
		errorCount,
		warningCount,
	}
	return {
		ok: errorCount === 0,
		hasErrors: errorCount > 0,
		hasWarnings: warningCount > 0,
		issues,
		stats,
		fixesApplied,
	}
}
