import { checkIndentation } from '../locale.js'
import type { Catalog, Issue, ResolvedConfig } from '../types.js'

export function indentationIssues(catalog: Catalog, config: ResolvedConfig): Issue[] {
	const issues: Issue[] = []
	for (const file of catalog.files) {
		if (checkIndentation(file.content, config.expectedIndentation)) continue
		issues.push({
			rule: 'indentation',
			severity: 'error',
			message: `Expected ${config.expectedIndentation}-space JSON indentation`,
			file: file.relativePath,
			fix: { type: 'indent', files: [file.relativePath] },
		})
	}
	return issues
}
