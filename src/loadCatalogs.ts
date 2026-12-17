import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import { localeFilesForConfig, type LocaleMatch } from './discover.js'
import { listRelativeFiles } from './glob.js'
import {
	featureFromCatalogPath,
	flattenKeys,
	getNestedValue,
	stripBOM,
	swapLocale,
} from './locale.js'
import type { Catalog, CatalogFile, LocaleData, Message, ResolvedConfig } from './types.js'

export async function loadCatalog(root: string, config: ResolvedConfig, files?: string[]): Promise<Catalog> {
	const relativeFiles = files ?? await listRelativeFiles(root, config.skipDirectories)
	let matches = localeFilesForConfig(relativeFiles, config.localeGlobs)
	if (config.locales && config.locales.length > 0) {
		const allowed = new Set(config.locales)
		matches = matches.filter((match) => allowed.has(match.locale))
	}

	const catalogFiles: CatalogFile[] = []
	for (const match of matches) {
		catalogFiles.push(await readCatalogFile(root, match, config))
	}

	const locales = [...new Set(catalogFiles.map((file) => file.locale))].sort((a, b) => a.localeCompare(b))
	const sourceLocale = config.sourceLocale
		?? (locales.includes('en') ? 'en' : locales[0] ?? 'en')

	const byId = new Map<string, Map<string, Message>>()
	for (const file of catalogFiles) {
		for (const localKey of flattenKeys(file.data)) {
			const value = getNestedValue(file.data, localKey)
			if (typeof value !== 'string') continue
			const id = file.namespace ? `${file.namespace}:${localKey}` : localKey
			const message: Message = {
				id,
				localKey,
				locale: file.locale,
				relativePath: file.relativePath,
				absolutePath: file.absolutePath,
				value,
				feature: file.feature,
				namespace: file.namespace,
				groupKey: file.groupKey,
			}
			const byLocale = byId.get(id) ?? new Map<string, Message>()
			byLocale.set(file.locale, message)
			byId.set(id, byLocale)
		}
	}

	const sourceIds = [...byId.entries()]
		.filter(([, byLocale]) => byLocale.has(sourceLocale))
		.map(([id]) => id)

	return { locales, sourceLocale, files: catalogFiles, byId, sourceIds }
}

async function readCatalogFile(root: string, match: LocaleMatch, config: ResolvedConfig): Promise<CatalogFile> {
	const absolutePath = join(root, match.relativePath)
	let raw: string
	try {
		raw = await readFile(absolutePath, 'utf8')
	} catch (error) {
		throw new Error(`Failed to read ${match.relativePath}: ${error instanceof Error ? error.message : String(error)}`)
	}
	const content = stripBOM(raw)
	let data: LocaleData
	try {
		data = JSON.parse(content) as LocaleData
	} catch (error) {
		throw new Error(`Invalid JSON in ${match.relativePath}: ${error instanceof Error ? error.message : String(error)}`)
	}

	const stem = basename(match.relativePath, '.json')
	const parent = basename(dirname(match.relativePath))
	let namespace: string | undefined
	if (config.namespace === 'filename') {
		namespace = stem
	} else if (config.namespace === 'auto' && parent === match.locale && stem !== match.locale) {
		namespace = stem
	}

	return {
		locale: match.locale,
		absolutePath,
		relativePath: match.relativePath,
		feature: featureFromCatalogPath(match.relativePath),
		namespace,
		groupKey: swapLocale(match.relativePath, match.locale, '*'),
		content,
		data,
	}
}

export function resolveSourceMessage(catalog: Catalog, key: string) {
	const direct = catalog.byId.get(key)?.get(catalog.sourceLocale)
	if (direct) return direct
	if (key.includes(':')) return undefined

	const matches = []
	for (const byLocale of catalog.byId.values()) {
		const message = byLocale.get(catalog.sourceLocale)
		if (message?.namespace && message.localKey === key) matches.push(message)
	}
	return matches.length === 1 ? matches[0] : undefined
}

export function namespaceChoices(catalog: Catalog, localKey: string): string[] {
	const choices: string[] = []
	for (const byLocale of catalog.byId.values()) {
		const message = byLocale.get(catalog.sourceLocale)
		if (message?.namespace && message.localKey === localKey) choices.push(message.id)
	}
	return choices
}
