import { readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

const LOCALE_PATTERN = '[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*'

export function expandBraces(pattern: string): string[] {
	const match = /\{([^{}]+)\}/.exec(pattern)
	if (!match || match.index === undefined || !match[1].includes(',')) return [pattern]
	const start = match.index
	const end = start + match[0].length
	return match[1].split(',').map((option) => pattern.slice(0, start) + option + pattern.slice(end))
}

export function globToRegExp(pattern: string): RegExp {
	let source = '^'
	let index = 0
	while (index < pattern.length) {
		if (pattern.startsWith('{locale}', index)) {
			source += `(${LOCALE_PATTERN})`
			index += '{locale}'.length
			continue
		}
		if (pattern.startsWith('**/', index)) {
			source += '(?:[^/]+/)*'
			index += 3
			continue
		}
		if (pattern.startsWith('**', index)) {
			source += '.*'
			index += 2
			continue
		}
		const char = pattern[index] ?? ''
		if (char === '*') {
			source += '[^/]*'
			index += 1
			continue
		}
		source += /[.+?^${}()|[\]\\]/.test(char) ? `\\${char}` : char
		index += 1
	}
	source += '$'
	return new RegExp(source)
}

export function matchPattern(relativePath: string, pattern: string): { matched: boolean; locale?: string } {
	const normalized = relativePath.replace(/\\/g, '/')
	for (const expanded of expandBraces(pattern)) {
		const match = globToRegExp(expanded).exec(normalized)
		if (match) return { matched: true, locale: match[1] }
	}
	return { matched: false }
}

export async function listRelativeFiles(root: string, skipDirectories: readonly string[]): Promise<string[]> {
	const skip = new Set(skipDirectories)
	const files: string[] = []
	const queue: string[] = [root]

	while (queue.length > 0) {
		const dir = queue.pop()
		if (!dir) continue
		let entries
		try {
			entries = await readdir(dir, { withFileTypes: true })
		} catch {
			continue
		}
		for (const entry of entries) {
			if (entry.isSymbolicLink()) continue
			if (entry.isDirectory()) {
				if (skip.has(entry.name)) continue
				queue.push(join(dir, entry.name))
				continue
			}
			if (!entry.isFile()) continue
			const rel = relative(root, join(dir, entry.name))
			files.push(rel.split(sep).join('/'))
		}
	}

	return files
}

export function filesMatching(files: readonly string[], patterns: readonly string[]): string[] {
	if (patterns.length === 0) return []
	return files.filter((file) => patterns.some((pattern) => matchPattern(file, pattern).matched))
}

export function isIgnored(file: string, patterns: readonly string[]): boolean {
	return patterns.some((pattern) => matchPattern(file, pattern).matched)
}
