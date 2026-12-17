import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { isNodeError, removeKeyFromObject, serializeLocale, stripBOM } from './locale.js'
import type { Issue, LocaleData } from './types.js'

export async function applyFixes(root: string, issues: Issue[], expectedIndentation: number): Promise<number> {
	const removals = new Map<string, Set<string>>()
	const indents = new Set<string>()

	for (const issue of issues) {
		if (issue.fix?.type === 'remove-key') {
			for (const file of issue.fix.files) {
				const keys = removals.get(file) ?? new Set<string>()
				keys.add(issue.fix.localKey)
				removals.set(file, keys)
			}
		}
		if (issue.fix?.type === 'indent') {
			for (const file of issue.fix.files) indents.add(file)
		}
	}

	let applied = 0
	for (const [file, keys] of removals) {
		const removed = await removeKeys(join(root, file), [...keys], expectedIndentation)
		applied += removed
		if (removed > 0) indents.delete(file)
	}
	for (const file of indents) {
		if (await rewriteIndentation(join(root, file), expectedIndentation)) applied += 1
	}
	return applied
}

async function removeKeys(filePath: string, keys: string[], expectedIndentation: number): Promise<number> {
	const loaded = await readJson(filePath)
	if (!loaded) return 0
	let removed = 0
	for (const key of keys) {
		if (removeKeyFromObject(loaded.json, key.split('.'))) removed += 1
	}
	if (removed === 0) return 0
	await writeFile(filePath, serializeLocale(loaded.json, loaded.content, expectedIndentation), 'utf8')
	return removed
}

async function rewriteIndentation(filePath: string, expectedIndentation: number): Promise<boolean> {
	const loaded = await readJson(filePath)
	if (!loaded) return false
	const next = serializeLocale(loaded.json, loaded.content, expectedIndentation)
	if (next === loaded.content) return false
	await writeFile(filePath, next, 'utf8')
	return true
}

async function readJson(filePath: string): Promise<{ content: string; json: LocaleData } | null> {
	try {
		const content = stripBOM(await readFile(filePath, 'utf8'))
		return { content, json: JSON.parse(content) as LocaleData }
	} catch (error) {
		if (isNodeError(error) && error.code === 'ENOENT') return null
		throw error
	}
}
