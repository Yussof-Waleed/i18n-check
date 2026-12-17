import { isCoveredByDynamicPattern, isIgnoredKey } from '../locale.js'
import type { Catalog, ExtractedCall, Issue, Message } from '../types.js'

const PLURAL_SUFFIXES = ['_zero', '_one', '_two', '_few', '_many', '_other'] as const

export function unusedIssues(catalog: Catalog, calls: ExtractedCall[], patterns: Set<string>, ignoreKeys: readonly string[] = []): Issue[] {
	const bareCounts = new Map<string, number>()
	for (const id of catalog.sourceIds) {
		const message = catalog.byId.get(id)?.get(catalog.sourceLocale)
		if (!message?.namespace) continue
		bareCounts.set(message.localKey, (bareCounts.get(message.localKey) ?? 0) + 1)
	}

	const issues: Issue[] = []
	for (const id of catalog.sourceIds) {
		const message = catalog.byId.get(id)?.get(catalog.sourceLocale)
		if (!message || message.value === '') continue
		if (isIgnoredKey(message.id, ignoreKeys) || isIgnoredKey(message.localKey, ignoreKeys)) continue
		if (isMessageUsed(message, calls, patterns, bareCounts, catalog)) continue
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

function isMessageUsed(
	message: Message,
	calls: ExtractedCall[],
	patterns: Set<string>,
	bareCounts: Map<string, number>,
	catalog: Catalog,
): boolean {
	if (matchesCalls(message, message.localKey, message.id, calls, bareCounts.get(message.localKey) === 1)) return true
	if (usedByContext(message, calls)) return true
	const baseLocal = pluralBase(message.localKey)
	if (baseLocal) {
		const baseId = message.namespace ? `${message.namespace}:${baseLocal}` : baseLocal
		const bareOk = message.namespace ? namespacesForBase(catalog, baseLocal) === 1 : true
		if (matchesCalls(message, baseLocal, baseId, calls, bareOk)) return true
		if (isCoveredByDynamicPattern(baseId, patterns) || isCoveredByDynamicPattern(baseLocal, patterns)) return true
	}
	return isCoveredByDynamicPattern(message.id, patterns) || isCoveredByDynamicPattern(message.localKey, patterns)
}

function matchesCalls(message: Message, localKey: string, id: string, calls: ExtractedCall[], bareOk: boolean): boolean {
	for (const call of calls) {
		if (call.dynamic) continue
		if (call.key === id) return true
		if (!message.namespace && call.key === localKey) return true
		if (message.namespace && call.key === localKey && bareOk) return true
	}
	return false
}

function usedByContext(message: Message, calls: ExtractedCall[]): boolean {
	for (const call of calls) {
		if (call.dynamic || !call.context) continue
		const target = contextualKey(call.key, call.context)
		if (message.id === target.id || (!message.namespace && message.localKey === target.local)) return true
		const base = pluralBase(message.localKey)
		if (!base || base !== target.local) continue
		if (!message.namespace || `${message.namespace}:${base}` === target.id) return true
	}
	return false
}

function contextualKey(callKey: string, context: string): { id: string; local: string } {
	const splitAt = callKey.indexOf(':')
	if (splitAt === -1) {
		const local = `${callKey}_${context}`
		return { id: local, local }
	}
	const local = `${callKey.slice(splitAt + 1)}_${context}`
	return { id: `${callKey.slice(0, splitAt)}:${local}`, local }
}

function pluralBase(key: string): string | undefined {
	for (const suffix of PLURAL_SUFFIXES) {
		if (key.length > suffix.length && key.endsWith(suffix)) return key.slice(0, -suffix.length)
	}
	return undefined
}

function namespacesForBase(catalog: Catalog, baseLocal: string): number {
	const namespaces = new Set<string>()
	for (const id of catalog.sourceIds) {
		const message = catalog.byId.get(id)?.get(catalog.sourceLocale)
		if (!message?.namespace) continue
		const base = pluralBase(message.localKey) ?? message.localKey
		if (base === baseLocal) namespaces.add(message.namespace)
	}
	return namespaces.size
}
