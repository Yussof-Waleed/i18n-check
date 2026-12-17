import type { CheckResult } from '../types.js'

export function renderGithub(result: CheckResult): string {
	return result.issues.map((issue) => {
		const command = issue.severity === 'error' ? 'error' : 'warning'
		const file = issue.file ? escapeProperty(issue.file) : ''
		const line = issue.line ?? 1
		const column = issue.column ?? 1
		const location = file ? ` file=${file},line=${line},col=${column}` : ''
		const message = escapeMessage(`${issue.rule}: ${issue.message}${issue.suggestion ? ` (${issue.suggestion})` : ''}`)
		return `::${command}${location}::${message}`
	}).join('\n')
}

function escapeProperty(value: string): string {
	return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/,/g, '%2C')
}

function escapeMessage(value: string): string {
	return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
}
