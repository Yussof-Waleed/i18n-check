import type { CheckResult, ReportFormat } from '../types.js'
import { renderGithub } from './github.js'
import { renderJson } from './json.js'
import { renderPretty } from './pretty.js'

export function renderReport(result: CheckResult, format: ReportFormat): string {
	if (format === 'github') return renderGithub(result)
	if (format === 'json') return renderJson(result)
	return renderPretty(result)
}
