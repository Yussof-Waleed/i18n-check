import { dominantPlaceholderStyle } from '../locale.js'
import type { Catalog, ExtractedCall, Issue, PlaceholderStyle, ResolvedConfig } from '../types.js'
import { icuIssues } from './icu.js'
import { indentationIssues } from './indentation.js'
import { keyConventionIssues } from './keyConvention.js'
import { missingIssues } from './missing.js'
import { parityIssues } from './parity.js'
import { missingParamIssues, placeholderMismatchIssues, placeholderSyntaxIssues } from './placeholders.js'
import { unusedIssues } from './unused.js'
import { wrongLanguageIssues } from './wrongLanguage.js'

export function runRules(config: ResolvedConfig, catalog: Catalog, calls: ExtractedCall[], patterns: Set<string>): Issue[] {
	const style = resolveStyle(config, catalog)
	const strictSingle = config.placeholderSyntax === 'single-brace'
	const collected: Issue[] = []

	const add = (rule: Issue['rule'], issues: Issue[]) => {
		const severity = config.rules[rule]
		if (severity === 'off') return
		for (const issue of issues) collected.push({ ...issue, rule, severity })
	}

	add('missing', missingIssues(catalog, calls, patterns, config.ignoreKeys))
	add('parity', parityIssues(catalog, config.ignoreKeys))
	add('placeholderMismatch', placeholderMismatchIssues(catalog, style))
	add('placeholderSyntax', placeholderSyntaxIssues(catalog, style, strictSingle))
	add('missingParams', missingParamIssues(catalog, calls, style))
	add('unused', unusedIssues(catalog, calls, patterns, config.ignoreKeys))
	add('keyConvention', keyConventionIssues(catalog, calls, config))
	add('indentation', indentationIssues(catalog, config))
	add('wrongLanguage', wrongLanguageIssues(catalog, config))
	add('icu', icuIssues(catalog))

	return collected.sort((a, b) => {
		const file = (a.file ?? '').localeCompare(b.file ?? '')
		if (file !== 0) return file
		return (a.line ?? 0) - (b.line ?? 0) || a.rule.localeCompare(b.rule) || (a.key ?? '').localeCompare(b.key ?? '')
	})
}

function resolveStyle(config: ResolvedConfig, catalog: Catalog): PlaceholderStyle {
	if (config.placeholderSyntax !== 'auto') return config.placeholderSyntax
	const values: string[] = []
	for (const id of catalog.sourceIds) {
		const message = catalog.byId.get(id)?.get(catalog.sourceLocale)
		if (message) values.push(message.value)
	}
	return dominantPlaceholderStyle(values)
}
