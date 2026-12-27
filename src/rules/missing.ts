import { namespaceChoices, resolveSourceMessage } from '../loadCatalogs.js'
import { flattenKeys, getNestedValue, isIgnoredKey } from '../locale.js'
import type { Catalog, ExtractedCall, Issue } from '../types.js'

export function missingIssues(catalog: Catalog, calls: ExtractedCall[], ignoreKeys: readonly string[] = []): Issue[] {
	const issues: Issue[] = []
	const seen = new Set<string>()
	const seenPatterns = new Set<string>()

	for (const call of calls) {
		if (call.key.includes('${') || isIgnoredKey(call.key, ignoreKeys)) continue

		if (call.kind === 'localize-dynamic') {
			if (seenPatterns.has(call.key)) continue
			seenPatterns.add(call.key)
			const hasChild = catalog.sourceIds.some((id) => id.startsWith(`${call.key}.`) || id.startsWith(`${call.key}:`))
			if (!hasChild) {
				issues.push({
					rule: 'missing',
					severity: 'error',
					message: `No keys found matching pattern '${call.key}.*'`,
					file: call.file,
					line: call.line,
					column: call.column,
					key: call.key,
					suggestion: `Add keys under '${call.key}' in the source locale`,
				})
			}
			continue
		}

		if (call.dynamic || call.coversPrefix || seen.has(call.key)) continue
		seen.add(call.key)
		if (resolveSourceMessage(catalog, call.key)) continue

		const suggestion = suggestKey(catalog, call.key)
		const choices = call.key.includes(':') ? [] : namespaceChoices(catalog, call.key)
		issues.push({
			rule: 'missing',
			severity: 'error',
			message: suggestion
				? `Key not found: ${suggestion.reason}`
				: choices.length > 1
					? `Key '${call.key}' matches more than one namespace`
					: 'Key not found in localization files',
			file: call.file,
			line: call.line,
			column: call.column,
			key: call.key,
			suggestion: suggestion?.key ?? (choices.length > 1 ? choices.join(', ') : undefined),
		})
	}

	issues.push(...emptySourceIssues(catalog, ignoreKeys))
	return issues
}

function emptySourceIssues(catalog: Catalog, ignoreKeys: readonly string[]): Issue[] {
	const issues: Issue[] = []
	const seen = new Set<string>()
	for (const file of catalog.files) {
		if (file.locale !== catalog.sourceLocale) continue
		for (const localKey of flattenKeys(file.data)) {
			if (getNestedValue(file.data, localKey) !== '') continue
			const id = file.namespace ? `${file.namespace}:${localKey}` : localKey
			if (seen.has(id) || isIgnoredKey(id, ignoreKeys) || isIgnoredKey(localKey, ignoreKeys)) continue
			seen.add(id)
			issues.push({
				rule: 'missing',
				severity: 'error',
				message: `Key '${id}' is empty`,
				file: file.relativePath,
				key: id,
			})
		}
	}
	return issues
}

function suggestKey(catalog: Catalog, key: string): { key: string; reason: string } | undefined {
	const source = new Set(catalog.sourceIds)
	const segments = key.split('.')

	for (let index = 0; index < segments.length; index += 1) {
		const segment = segments[index]
		if (!segment || !/_[A-Z]/.test(segment)) continue
		const potential = [...segments]
		potential[index] = segment.replace(/_/g, '.')
		const corrected = potential.join('.')
		if (source.has(corrected)) {
			return { key: corrected, reason: 'structure uses dots not underscores' }
		}
	}

	const featureName = segments[0]
	if (!featureName) return undefined
	const rest = segments.slice(1).join('.')
	const variations = [
		featureName.replace(/([a-z])([A-Z])/g, '$1_$2'),
		featureName.split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(''),
		featureName.charAt(0).toUpperCase() + featureName.slice(1),
	]
	for (const variation of variations) {
		if (variation === featureName) continue
		const corrected = rest ? `${variation}.${rest}` : variation
		if (source.has(corrected)) {
			return { key: corrected, reason: `feature name '${featureName}' should be '${variation}'` }
		}
	}
	return undefined
}
