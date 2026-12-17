import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

import ts from 'typescript'

import { filesMatching } from './glob.js'
import type { ExtractedCall, ResolvedConfig } from './types.js'

type FunctionMode = 'key' | 'prefix' | 'enum' | 'localize' | 'localizeValue' | 'getMessage' | 'buildMessage'

type FunctionSpec = {
	raw: string
	object?: string
	name: string
	mode: FunctionMode
}

const SPECIAL_MODES: Record<string, FunctionMode> = {
	localize: 'localize',
	localizeValue: 'localizeValue',
	generateEnumOptions: 'enum',
	getMessage: 'getMessage',
	buildMessage: 'buildMessage',
}

type ConstBindings = Map<string, Map<string, string>>

export type ScanResult = {
	calls: ExtractedCall[]
	dynamicPatterns: Set<string>
	fileCount: number
}

export function parseFunctionSpecs(functions: readonly string[]): FunctionSpec[] {
	return functions.map((raw) => {
		if (raw.includes('.')) {
			const [object, name] = raw.split('.')
			return {
				raw,
				object,
				name: name ?? raw,
				mode: SPECIAL_MODES[name ?? ''] ?? SPECIAL_MODES[raw] ?? 'key',
			}
		}
		return { raw, name: raw, mode: SPECIAL_MODES[raw] ?? 'key' }
	})
}

export async function scanSources(root: string, files: readonly string[], config: ResolvedConfig): Promise<ScanResult> {
	const specs = parseFunctionSpecs(config.functions)
	const sourceFiles = filesMatching(files, config.sourceGlobs)
		.filter((file) => !file.endsWith('.d.ts'))
	const calls: ExtractedCall[] = []
	const dynamicPatterns = new Set<string>()

	for (const file of sourceFiles) {
		let content: string
		try {
			content = await readFile(join(root, file), 'utf8')
		} catch (error) {
			console.warn(`Warning: Could not read ${file}: ${error instanceof Error ? error.message : String(error)}`)
			continue
		}
		const extracted = extractCalls(content, file, specs)
		calls.push(...extracted.calls)
		for (const pattern of extracted.dynamicPatterns) dynamicPatterns.add(pattern)
	}

	return { calls, dynamicPatterns, fileCount: sourceFiles.length }
}

export function extractCalls(content: string, filePath: string, specs: readonly FunctionSpec[]): { calls: ExtractedCall[]; dynamicPatterns: Set<string> } {
	const calls: ExtractedCall[] = []
	const dynamicPatterns = new Set<string>()
	const scriptKind = extname(filePath) === '.tsx' || extname(filePath) === '.jsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
	const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind)
	const constBindings = collectConstBindings(sourceFile)

	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node)) {
			recordCall(node, sourceFile, filePath, specs, constBindings, calls, dynamicPatterns)
		}
		ts.forEachChild(node, visit)
	}
	visit(sourceFile)
	return { calls, dynamicPatterns }
}

function recordCall(
	node: ts.CallExpression,
	sourceFile: ts.SourceFile,
	filePath: string,
	specs: readonly FunctionSpec[],
	constBindings: ConstBindings,
	calls: ExtractedCall[],
	dynamicPatterns: Set<string>,
): void {
	const spec = specs.find((candidate) => matchesCallee(node.expression, candidate))
	if (!spec || node.arguments.length === 0) return

	const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
	const text = node.getText(sourceFile).trim().split('\n')[0] ?? ''
	const position = { file: filePath, line: line + 1, column: character + 1, text }

	if (spec.mode === 'enum') {
		const value = node.arguments.length >= 2 ? readString(node.arguments[1]) : null
		if (!value || value.dynamic) return
		dynamicPatterns.add(value.value)
		calls.push({ ...position, key: value.value, kind: 'enum', dynamic: true, coversPrefix: true })
		return
	}

	if (spec.mode === 'localize') {
		const value = readString(node.arguments[0])
		if (!value || value.dynamic) return
		dynamicPatterns.add(value.value)
		calls.push({ ...position, key: value.value, kind: 'localize', dynamic: true, coversPrefix: true })
		return
	}

	if (spec.mode === 'localizeValue') {
		recordLocalizeValue(node, position, calls, dynamicPatterns)
		return
	}

	if (spec.mode === 'getMessage' || spec.mode === 'buildMessage') {
		const key = resolveArg(node.arguments[0], constBindings)
		if (!key) return
		dynamicPatterns.add(key)
		const paramIndex = spec.mode === 'buildMessage' ? 2 : 1
		calls.push({
			...position,
			key,
			kind: 'static',
			dynamic: false,
			coversPrefix: true,
			passedParams: readParams(node.arguments[paramIndex]),
		})
		return
	}

	const value = readString(node.arguments[0])
	if (!value) return
	if (value.dynamic) {
		dynamicPatterns.add(value.value)
		calls.push({ ...position, key: value.value, kind: 'dynamic', dynamic: true, coversPrefix: true })
		return
	}
	calls.push({
		...position,
		key: value.value,
		kind: 'static',
		dynamic: false,
		coversPrefix: false,
		passedParams: readParams(node.arguments[1]),
	})
}

function recordLocalizeValue(
	node: ts.CallExpression,
	position: { file: string; line: number; column: number; text: string },
	calls: ExtractedCall[],
	dynamicPatterns: Set<string>,
): void {
	const feature = readString(node.arguments[0])
	if (!feature || feature.dynamic) return
	const second = node.arguments[1]
	if (!second) {
		dynamicPatterns.add(feature.value)
		calls.push({ ...position, key: feature.value, kind: 'localize', dynamic: true, coversPrefix: true })
		return
	}
	const keyPath = readString(second)
	if (!keyPath) {
		dynamicPatterns.add(feature.value)
		calls.push({ ...position, key: feature.value, kind: 'localize-dynamic', dynamic: true, coversPrefix: true })
		return
	}
	if (keyPath.dynamic) {
		const full = keyPath.value ? `${feature.value}.${keyPath.value}` : feature.value
		dynamicPatterns.add(full)
		calls.push({ ...position, key: full, kind: 'localize-dynamic', dynamic: true, coversPrefix: true })
		return
	}
	calls.push({
		...position,
		key: `${feature.value}.${keyPath.value}`,
		kind: 'static',
		dynamic: false,
		coversPrefix: false,
	})
}

function matchesCallee(expr: ts.Expression, spec: FunctionSpec): boolean {
	if (!spec.object) {
		if (ts.isIdentifier(expr) && expr.text === spec.name) return true
		if (spec.mode !== 'key' && ts.isPropertyAccessExpression(expr) && expr.name.text === spec.name) return true
		if (spec.name === '$t' && ts.isPropertyAccessExpression(expr) && expr.name.text === '$t') return true
		return false
	}
	if (!ts.isPropertyAccessExpression(expr) || expr.name.text !== spec.name) return false
	const object = expr.expression
	if (ts.isIdentifier(object) && object.text === spec.object) return true
	if (ts.isPropertyAccessExpression(object) && object.name.text === spec.object) return true
	return false
}

function readString(node: ts.Node | undefined): { value: string; dynamic: boolean } | null {
	if (!node) return null
	let current = node
	if (ts.isAsExpression(current)) current = current.expression
	if (ts.isStringLiteral(current) || ts.isNoSubstitutionTemplateLiteral(current)) {
		return { value: current.text, dynamic: false }
	}
	if (ts.isTemplateExpression(current)) {
		return { value: current.head.text.replace(/\.+$/, ''), dynamic: true }
	}
	return null
}

function readParams(node: ts.Node | undefined): string[] {
	if (!node || !ts.isObjectLiteralExpression(node)) return []
	const params: string[] = []
	for (const prop of node.properties) {
		if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) params.push(prop.name.text)
		else if (ts.isShorthandPropertyAssignment(prop)) params.push(prop.name.text)
		else if (ts.isMethodDeclaration(prop) && ts.isIdentifier(prop.name)) params.push(prop.name.text)
	}
	return params
}

function resolveArg(node: ts.Node | undefined, bindings: ConstBindings): string | null {
	const direct = readString(node)
	if (direct && !direct.dynamic) return direct.value
	if (node && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
		return bindings.get(node.expression.text)?.get(node.name.text) ?? null
	}
	return null
}

function collectConstBindings(sourceFile: ts.SourceFile): ConstBindings {
	const bindings: ConstBindings = new Map()
	const visit = (node: ts.Node): void => {
		if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Const) !== 0) {
			for (const decl of node.declarationList.declarations) {
				if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
				let init = decl.initializer
				if (ts.isAsExpression(init)) init = init.expression
				if (!ts.isObjectLiteralExpression(init)) continue
				const props = new Map<string, string>()
				for (const prop of init.properties) {
					if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue
					const value = readString(prop.initializer)
					if (value && !value.dynamic) props.set(prop.name.text, value.value)
				}
				if (props.size > 0) bindings.set(decl.name.text, props)
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(sourceFile)
	return bindings
}
