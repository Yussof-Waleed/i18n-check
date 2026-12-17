import { featureFromSourcePath, isAllowedLowercasePrefix, startsWithLowercase } from '../locale.js'
import type { Catalog, ExtractedCall, Issue, ResolvedConfig } from '../types.js'

export function keyConventionIssues(catalog: Catalog, calls: ExtractedCall[], config: ResolvedConfig): Issue[] {
	const expectedByFeature = new Map<string, string>()
	for (const file of catalog.files) {
		if (file.locale !== catalog.sourceLocale || !file.feature || expectedByFeature.has(file.feature)) continue
		const top = Object.keys(file.data)[0]
		expectedByFeature.set(file.feature, top && typeof file.data[top] !== 'undefined' ? top : file.feature)
	}

	const issues: Issue[] = []
	const seenCalls = new Set<string>()
	for (const call of calls) {
		if (call.key.includes('${') || seenCalls.has(call.key)) continue
		seenCalls.add(call.key)
		const issue = conventionIssue(call.key, expectedForCall(call.file, expectedByFeature), config)
		if (!issue) continue
		issues.push({
			...issue,
			file: call.file,
			line: call.line,
			column: call.column,
			message: `Call uses incorrect naming convention: '${issue.key?.split('.')[0]}' should be '${issue.suggestion?.split('.')[0]}'`,
		})
	}

	for (const id of catalog.sourceIds) {
		const message = catalog.byId.get(id)?.get(catalog.sourceLocale)
		if (!message) continue
		const expected = message.feature ? expectedByFeature.get(message.feature) ?? message.feature : undefined
		const issue = conventionIssue(message.localKey, expected, config)
		if (!issue) continue
		issues.push({
			...issue,
			file: message.relativePath,
			message: `Key uses incorrect convention: '${issue.key?.split('.')[0]}' should be '${issue.suggestion?.split('.')[0]}'`,
		})
	}

	return issues
}

function expectedForCall(file: string, expectedByFeature: Map<string, string>): string | undefined {
	const feature = featureFromSourcePath(file)
	if (!feature) return undefined
	return expectedByFeature.get(feature) ?? feature
}

function conventionIssue(key: string, expectedFromFeature: string | undefined, config: ResolvedConfig): Issue | null {
	const first = key.split('.')[0] ?? ''
	if (!first || isAllowedLowercasePrefix(first, config.allowedLowercasePrefixes)) return null
	if (!startsWithLowercase(first)) return null
	const expected = expectedFromFeature ?? first.charAt(0).toUpperCase() + first.slice(1)
	return {
		rule: 'keyConvention',
		severity: 'error',
		message: `Key uses incorrect convention: '${first}' should be '${expected}'`,
		key,
		suggestion: key.replace(first, expected),
	}
}
