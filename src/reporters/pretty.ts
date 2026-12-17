import type { CheckResult } from '../types.js'

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && !process.env.CI

const paint = (code: string, text: string) => useColor ? `\u001B[${code}m${text}\u001B[0m` : text

export function renderPretty(result: CheckResult): string {
	const lines = [
		paint('1', 'i18n-check'),
		'',
		`Locales: ${result.stats.locales.join(', ') || 'none'}`,
		`Catalog files: ${result.stats.catalogFiles}`,
		`Keys in source locale: ${result.stats.sourceKeys}`,
		`Source files: ${result.stats.sourceFiles}`,
		`Translation calls: ${result.stats.calls}`,
		'',
	]
	const checked = result.stats.checkedRules ?? []
	if (checked.length > 0) {
		lines.push(checked.map((rule) => `${rule} ${result.stats.issuesByRule[rule] ?? 0}`).join(', '))
		lines.push('')
	}

	if (result.issues.length === 0) {
		lines.push(paint('32', 'No issues.'))
	} else {
		lines.push(paint('1', 'Issues'))
		for (const issue of result.issues) {
			const where = issue.file
				? `${issue.file}${issue.line ? `:${issue.line}${issue.column ? `:${issue.column}` : ''}` : ''}`
				: ''
			const color = issue.severity === 'error' ? '31' : '33'
			const suggestion = issue.suggestion ? ` (${issue.suggestion})` : ''
			lines.push(`${where ? `${where}  ` : ''}${paint(color, issue.severity)}  ${issue.rule}  ${issue.message}${suggestion}`)
		}
		lines.push('')
		lines.push(`${result.stats.errorCount} errors, ${result.stats.warningCount} warnings`)
	}

	if (result.fixesApplied > 0) {
		lines.push(paint('32', `Applied ${result.fixesApplied} fixes.`))
	}
	return lines.join('\n')
}
