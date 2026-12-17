import { isCoveredByDynamicPattern } from '../locale.js'
import type { Catalog, ExtractedCall, Issue, Message } from '../types.js'

export function unusedIssues(catalog: Catalog, calls: ExtractedCall[], patterns: Set<string>): Issue[] {
	const bareCounts = new Map<string, number>()
	for (const id of catalog.sourceIds) {
		const message = catalog.byId.get(id)?.get(catalog.sourceLocale)
		if (!message?.namespace) continue
		bareCounts.set(message.localKey, (bareCounts.get(message.localKey) ?? 0) + 1)
	}

	const issues: Issue[] = []
	for (const id of catalog.sourceIds) {
		const message = catalog.byId.get(id)?.get(catalog.sourceLocale)
		if (!message) continue
		if (isMessageUsed(message, calls, patterns, bareCounts)) continue
		const files = catalog.files
			.filter((file) => file.groupKey === message.groupKey)
			.map((file) => file.relativePath)
		issues.push({
			rule: 'unused',
			severity: 'warning',
			message: `Unused key '${id}'`,
			file: message.relativePath,
			key: id,
			fix: { type: 'remove-key', localKey: message.localKey, files },
		})
	}
	return issues
}

function isMessageUsed(message: Message, calls: ExtractedCall[], patterns: Set<string>, bareCounts: Map<string, number>): boolean {
	for (const call of calls) {
		if (call.dynamic) continue
		if (call.key === message.id) return true
		if (!message.namespace && call.key === message.localKey) return true
		if (message.namespace && call.key === message.localKey && bareCounts.get(message.localKey) === 1) return true
	}
	return isCoveredByDynamicPattern(message.id, patterns) || isCoveredByDynamicPattern(message.localKey, patterns)
}
