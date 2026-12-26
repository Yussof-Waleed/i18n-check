import { readFile } from 'node:fs/promises'
import { dirname, extname, join, normalize } from 'node:path'

import ts from 'typescript'

import { filesMatching } from './glob.js'
import type { ExtractedCall, ResolvedConfig } from './types.js'

type FunctionMode = 'key' | 'prefix' | 'enum' | 'localize' | 'localizeValue' | 'getMessage' | 'buildMessage' | 'exists' | 'rich'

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
	has: 'exists',
	raw: 'exists',
	rich: 'rich',
	markup: 'rich',
}

const BOUND_HELPERS: Record<string, FunctionMode> = {
	has: 'exists',
	raw: 'exists',
	rich: 'rich',
	markup: 'rich',
}

const RELATIVE_EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']

type ConstBindings = Map<string, Map<string, string>>

type ParamRead = { names: string[]; complete: boolean }

type ObjectKeyMap = Map<string, ParamRead>

type TranslationBinding = { namespace: string; separator: '.' | ':'; nextIntl: boolean }

type ImportRef = { specifier: string; exportName: string }

type ScanContext = {
	importedObjects?: ObjectKeyMap
}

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
	const contents = new Map<string, string>()
	const calls: ExtractedCall[] = []
	const dynamicPatterns = new Set<string>()

	for (const file of sourceFiles) {
		try {
			contents.set(file, await readFile(join(root, file), 'utf8'))
		} catch (error) {
			console.warn(`Warning: Could not read ${file}: ${error instanceof Error ? error.message : String(error)}`)
		}
	}

	const exportedObjects = collectExportedObjects(contents)
	for (const file of sourceFiles) {
		const content = contents.get(file)
		if (content === undefined) continue
		const extracted = extractCalls(content, file, specs, {
			importedObjects: resolveImportedObjects(file, content, exportedObjects, contents),
		})
		calls.push(...extracted.calls)
		for (const pattern of extracted.dynamicPatterns) dynamicPatterns.add(pattern)
	}

	return { calls, dynamicPatterns, fileCount: sourceFiles.length }
}

export function extractCalls(
	content: string,
	filePath: string,
	specs: readonly FunctionSpec[],
	context: ScanContext = {},
): { calls: ExtractedCall[]; dynamicPatterns: Set<string> } {
	if (extname(filePath) === '.vue') return extractVueCalls(content, filePath, specs, context)

	const calls: ExtractedCall[] = []
	const dynamicPatterns = new Set<string>()
	const scriptKind = extname(filePath) === '.tsx' || extname(filePath) === '.jsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
	const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind)
	const constBindings = collectConstBindings(sourceFile)
	const aliases = collectImportAliases(sourceFile)
	const translationBindings = collectTranslationBindings(sourceFile, aliases)
	const localObjects = collectLocalObjectKeys(sourceFile)
	const importedObjects = context.importedObjects ?? new Map()
	const resolveObject = (name: string): ParamRead | undefined => localObjects.get(name) ?? importedObjects.get(name)

	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node)) {
			recordCall(node, sourceFile, filePath, specs, constBindings, translationBindings, resolveObject, calls, dynamicPatterns)
		} else if (ts.isJsxAttribute(node)) {
			recordJsxKey(node, sourceFile, filePath, calls, dynamicPatterns)
		}
		ts.forEachChild(node, visit)
	}
	visit(sourceFile)
	return { calls, dynamicPatterns }
}

function extractVueCalls(
	content: string,
	filePath: string,
	specs: readonly FunctionSpec[],
	context: ScanContext,
): { calls: ExtractedCall[]; dynamicPatterns: Set<string> } {
	const calls: ExtractedCall[] = []
	const dynamicPatterns = new Set<string>()
	const script = tagBody(content, 'script')
	if (script) {
		const padded = padTo(content, script.start) + script.body
		const parsed = extractCalls(padded, `${filePath}.ts`, specs, context)
		for (const call of parsed.calls) calls.push({ ...call, file: filePath })
		for (const pattern of parsed.dynamicPatterns) dynamicPatterns.add(pattern)
	}
	const template = tagBody(content, 'template')
	if (template) {
		const parsed = templateCalls(content, template.body, template.start, filePath)
		calls.push(...parsed.calls)
		for (const pattern of parsed.dynamicPatterns) dynamicPatterns.add(pattern)
	}
	return { calls, dynamicPatterns }
}

function tagBody(content: string, tag: string): { body: string; start: number } | undefined {
	const open = new RegExp(`<${tag}\\b[^>]*>`, 'i').exec(content)
	if (!open) return undefined
	const start = open.index + open[0].length
	const close = new RegExp(`</${tag}>`, 'i').exec(content.slice(start))
	if (!close) return undefined
	return { body: content.slice(start, start + close.index), start }
}

function padTo(content: string, index: number): string {
	let pad = ''
	for (let cursor = 0; cursor < index; cursor += 1) {
		pad += content[cursor] === '\n' ? '\n' : ' '
	}
	return pad
}

function templateCalls(content: string, template: string, start: number, filePath: string): { calls: ExtractedCall[]; dynamicPatterns: Set<string> } {
	const calls: ExtractedCall[] = []
	const dynamicPatterns = new Set<string>()
	const pattern = /(?:\$t|\bt)\(\s*(['"`])([\s\S]*?)\1/g
	let match: RegExpExecArray | null
	while ((match = pattern.exec(template)) !== null) {
		const raw = match[2] ?? ''
		const dynamic = raw.includes('${')
		const key = dynamic ? raw.split('${')[0]?.replace(/\.+$/, '') ?? '' : raw
		if (!key && !dynamic) continue
		const at = lineColumn(content, start + match.index)
		const position = { file: filePath, line: at.line, column: at.column, text: match[0] }
		if (dynamic) {
			dynamicPatterns.add(key)
			calls.push({ ...position, key, kind: 'dynamic', dynamic: true, coversPrefix: true })
		} else {
			calls.push({ ...position, key, kind: 'static', dynamic: false, coversPrefix: false })
		}
	}
	return { calls, dynamicPatterns }
}

function lineColumn(content: string, index: number): { line: number; column: number } {
	const before = content.slice(0, index)
	const line = before.split('\n').length
	const column = index - before.lastIndexOf('\n')
	return { line, column }
}

function recordCall(
	node: ts.CallExpression,
	sourceFile: ts.SourceFile,
	filePath: string,
	specs: readonly FunctionSpec[],
	constBindings: ConstBindings,
	translationBindings: Map<string, TranslationBinding>,
	resolveObject: (name: string) => ParamRead | undefined,
	calls: ExtractedCall[],
	dynamicPatterns: Set<string>,
): void {
	const callee = node.expression
	let bound: TranslationBinding | undefined
	let spec = specs.find((candidate) => matchesCallee(callee, candidate))
	if (ts.isIdentifier(callee)) {
		bound = translationBindings.get(callee.text)
		if (bound) spec = { raw: 't', name: callee.text, mode: 'key' }
	} else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
		bound = translationBindings.get(callee.expression.text)
		const helper = bound ? BOUND_HELPERS[callee.name.text] : undefined
		if (helper) {
			spec = {
				raw: `${callee.expression.text}.${callee.name.text}`,
				object: callee.expression.text,
				name: callee.name.text,
				mode: helper,
			}
		}
	}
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
		const params = readParamKeys(node.arguments[paramIndex], resolveObject)
		calls.push({
			...position,
			key,
			kind: 'static',
			dynamic: false,
			coversPrefix: true,
			passedParams: params.names,
			paramsComplete: params.complete,
		})
		return
	}

	const value = readString(node.arguments[0])
	if (!value) return
	const key = bound ? prefixNamespace(bound.namespace, value.value, bound.separator) : value.value
	if (value.dynamic) {
		dynamicPatterns.add(key)
		calls.push({ ...position, key, kind: 'dynamic', dynamic: true, coversPrefix: true })
		return
	}
	const exists = spec.mode === 'exists'
	const params = exists ? { names: [], complete: true } : readParamKeys(node.arguments[1], resolveObject)
	calls.push({
		...position,
		key,
		kind: 'static',
		dynamic: false,
		coversPrefix: false,
		...(bound?.nextIntl ? { nextIntl: true } : {}),
		...(exists
			? { exists: true }
			: {
				passedParams: params.names,
				paramsComplete: params.complete,
				context: readContext(node.arguments[1]),
				...(spec.mode === 'rich' ? { rich: true } : {}),
			}),
	})
}

function recordJsxKey(
	node: ts.JsxAttribute,
	sourceFile: ts.SourceFile,
	filePath: string,
	calls: ExtractedCall[],
	dynamicPatterns: Set<string>,
): void {
	if (!ts.isIdentifier(node.name) || node.name.text !== 'i18nKey' || !node.initializer) return
	const initializer = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer
	const value = readString(initializer)
	if (!value) return
	const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
	const text = node.getText(sourceFile).trim().split('\n')[0] ?? ''
	const position = { file: filePath, line: line + 1, column: character + 1, text }
	if (value.dynamic) {
		dynamicPatterns.add(value.value)
		calls.push({ ...position, key: value.value, kind: 'dynamic', dynamic: true, coversPrefix: true })
		return
	}
	calls.push({ ...position, key: value.value, kind: 'static', dynamic: false, coversPrefix: false })
}

function prefixNamespace(namespace: string, key: string, separator: '.' | ':'): string {
	if (!namespace) return key
	if (!key) return namespace
	if (key === namespace || key.startsWith(`${namespace}.`) || key.startsWith(`${namespace}:`)) return key
	return `${namespace}${separator}${key}`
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

function readParamKeys(node: ts.Node | undefined, resolveObject: (name: string) => ParamRead | undefined): ParamRead {
	if (!node) return { names: [], complete: true }
	let current: ts.Node = node
	while (ts.isAsExpression(current) || ts.isParenthesizedExpression(current) || ts.isSatisfiesExpression(current)) {
		current = current.expression
	}
	if (ts.isIdentifier(current)) {
		return resolveObject(current.text) ?? { names: [], complete: false }
	}
	if (!ts.isObjectLiteralExpression(current)) return { names: [], complete: false }
	const names: string[] = []
	let complete = true
	for (const prop of current.properties) {
		if (ts.isSpreadAssignment(prop)) {
			const spread = readParamKeys(prop.expression, resolveObject)
			names.push(...spread.names)
			if (!spread.complete) complete = false
			continue
		}
		const key = propertyKey(prop)
		if (!key) {
			complete = false
			continue
		}
		names.push(key)
	}
	return { names: [...new Set(names)], complete }
}

function propertyKey(prop: ts.ObjectLiteralElementLike): string | undefined {
	if (ts.isShorthandPropertyAssignment(prop)) return prop.name.text
	if ((ts.isPropertyAssignment(prop) || ts.isMethodDeclaration(prop)) && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))) {
		return prop.name.text
	}
	return undefined
}

function resolveArg(node: ts.Node | undefined, bindings: ConstBindings): string | null {
	const direct = readString(node)
	if (direct && !direct.dynamic) return direct.value
	if (node && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
		return bindings.get(node.expression.text)?.get(node.name.text) ?? null
	}
	return null
}

function collectImportAliases(sourceFile: ts.SourceFile): Map<string, string> {
	const aliases = new Map<string, string>()
	for (const statement of sourceFile.statements) {
		if (!ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings) continue
		const bindings = statement.importClause.namedBindings
		if (!ts.isNamedImports(bindings)) continue
		for (const element of bindings.elements) {
			const imported = element.propertyName?.text ?? element.name.text
			aliases.set(element.name.text, imported)
		}
	}
	return aliases
}

function collectImportRefs(sourceFile: ts.SourceFile): Map<string, ImportRef> {
	const refs = new Map<string, ImportRef>()
	for (const statement of sourceFile.statements) {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.importClause) continue
		const specifier = statement.moduleSpecifier.text
		if (statement.importClause.name) {
			refs.set(statement.importClause.name.text, { specifier, exportName: 'default' })
		}
		const bindings = statement.importClause.namedBindings
		if (!bindings || !ts.isNamedImports(bindings)) continue
		for (const element of bindings.elements) {
			refs.set(element.name.text, {
				specifier,
				exportName: element.propertyName?.text ?? element.name.text,
			})
		}
	}
	return refs
}

function collectTranslationBindings(sourceFile: ts.SourceFile, aliases: Map<string, string>): Map<string, TranslationBinding> {
	const bindings = new Map<string, TranslationBinding>()
	const visit = (node: ts.Node): void => {
		if (ts.isVariableStatement(node)) {
			for (const decl of node.declarationList.declarations) {
				if (!decl.initializer) continue
				const initializer = unwrapInitializer(decl.initializer)
				if (!ts.isCallExpression(initializer)) continue
				const callee = initializer.expression
				if (!ts.isIdentifier(callee)) continue
				const original = aliases.get(callee.text) ?? callee.text
				const namespace = readNamespaceArg(initializer.arguments[0])
				if (original === 'useTranslations' || original === 'getTranslations') {
					if (!ts.isIdentifier(decl.name)) continue
					bindings.set(decl.name.text, { namespace: namespace ?? '', separator: '.', nextIntl: true })
					continue
				}
				if (!namespace) continue
				if (original === 'useTranslation') {
					bindTranslationName(decl.name, namespace, bindings)
				}
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(sourceFile)
	return bindings
}

function unwrapInitializer(node: ts.Expression): ts.Expression {
	let current = node
	for (;;) {
		if (ts.isAwaitExpression(current) || ts.isParenthesizedExpression(current) || ts.isAsExpression(current)) {
			current = current.expression
			continue
		}
		return current
	}
}

function readNamespaceArg(node: ts.Expression | undefined): string | undefined {
	const direct = readString(node)
	if (direct && !direct.dynamic) return direct.value
	if (node && ts.isObjectLiteralExpression(node)) {
		for (const prop of node.properties) {
			if (!ts.isPropertyAssignment(prop)) continue
			const name = prop.name
			const property = ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined
			if (property !== 'namespace') continue
			const value = readString(prop.initializer)
			if (value && !value.dynamic) return value.value
		}
		return undefined
	}
	if (!node || !ts.isArrayLiteralExpression(node) || node.elements.length === 0) return undefined
	const first = readString(node.elements[0])
	if (!first || first.dynamic) return undefined
	return first.value
}

function bindTranslationName(name: ts.BindingName, namespace: string, bindings: Map<string, TranslationBinding>): void {
	if (!ts.isObjectBindingPattern(name)) return
	for (const element of name.elements) {
		const property = element.propertyName
		const sourceName = property && ts.isIdentifier(property)
			? property.text
			: ts.isIdentifier(element.name) ? element.name.text : undefined
		if (sourceName !== 't' || !ts.isIdentifier(element.name)) continue
		bindings.set(element.name.text, { namespace, separator: ':', nextIntl: false })
	}
}

function readContext(node: ts.Node | undefined): string | undefined {
	if (!node || !ts.isObjectLiteralExpression(node)) return undefined
	for (const prop of node.properties) {
		if (!ts.isPropertyAssignment(prop)) continue
		const name = prop.name
		const property = ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined
		if (property !== 'context') continue
		const value = readString(prop.initializer)
		if (value && !value.dynamic) return value.value
	}
	return undefined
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

function collectLocalObjectKeys(sourceFile: ts.SourceFile): ObjectKeyMap {
	const objects: ObjectKeyMap = new Map()
	const visit = (node: ts.Node): void => {
		if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Const) !== 0) {
			for (const decl of node.declarationList.declarations) {
				if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
				objects.set(decl.name.text, { names: [], complete: false })
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(sourceFile)

	const resolveObject = (name: string): ParamRead | undefined => objects.get(name)
	const fill = (node: ts.Node): void => {
		if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Const) !== 0) {
			for (const decl of node.declarationList.declarations) {
				if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
				objects.set(decl.name.text, readParamKeys(decl.initializer, resolveObject))
			}
		}
		ts.forEachChild(node, fill)
	}
	fill(sourceFile)
	return objects
}

function collectExportedObjects(contents: Map<string, string>): Map<string, ObjectKeyMap> {
	const locals = new Map<string, ObjectKeyMap>()
	const exported = new Map<string, ObjectKeyMap>()
	for (const [file, content] of contents) {
		const sourceFile = parseSource(file, content)
		locals.set(file, collectLocalObjectKeys(sourceFile))
	}
	for (const [file, content] of contents) {
		const sourceFile = parseSource(file, content)
		const fileExports: ObjectKeyMap = new Map()
		const local = locals.get(file) ?? new Map()
		for (const statement of sourceFile.statements) {
			if (ts.isVariableStatement(statement) && hasExport(statement)) {
				for (const decl of statement.declarationList.declarations) {
					if (!ts.isIdentifier(decl.name)) continue
					const keys = local.get(decl.name.text)
					if (keys) fileExports.set(decl.name.text, keys)
				}
			}
			if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
				fileExports.set('default', readParamKeys(statement.expression, (name) => local.get(name)))
			}
			if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause) && !statement.moduleSpecifier) {
				for (const element of statement.exportClause.elements) {
					const localName = element.propertyName?.text ?? element.name.text
					const keys = local.get(localName)
					if (keys) fileExports.set(element.name.text, keys)
				}
			}
		}
		exported.set(file, fileExports)
	}
	for (const [file, content] of contents) {
		const sourceFile = parseSource(file, content)
		const fileExports = exported.get(file) ?? new Map()
		for (const statement of sourceFile.statements) {
			if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue
			if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) continue
			const target = resolveRelativeFile(file, statement.moduleSpecifier.text, contents)
			if (!target) continue
			const targetExports = exported.get(target)
			if (!targetExports) continue
			for (const element of statement.exportClause.elements) {
				const imported = element.propertyName?.text ?? element.name.text
				const keys = targetExports.get(imported)
				if (keys) fileExports.set(element.name.text, keys)
			}
		}
		exported.set(file, fileExports)
	}
	return exported
}

function resolveImportedObjects(
	filePath: string,
	content: string,
	exportedObjects: Map<string, ObjectKeyMap>,
	contents: Map<string, string>,
): ObjectKeyMap {
	const imported: ObjectKeyMap = new Map()
	const sourceFile = parseSource(filePath, content)
	for (const [local, ref] of collectImportRefs(sourceFile)) {
		const target = resolveRelativeFile(filePath, ref.specifier, contents)
		if (!target) continue
		const keys = exportedObjects.get(target)?.get(ref.exportName)
		if (keys) imported.set(local, keys)
	}
	return imported
}

function resolveRelativeFile(fromFile: string, specifier: string, contents: Map<string, string>): string | undefined {
	if (!specifier.startsWith('.')) return undefined
	const base = normalize(join(dirname(fromFile), specifier)).replace(/\\/g, '/')
	for (const extension of RELATIVE_EXTENSIONS) {
		const candidate = `${base}${extension}`
		if (contents.has(candidate)) return candidate
	}
	return undefined
}

function parseSource(filePath: string, content: string): ts.SourceFile {
	const scriptKind = filePath.endsWith('.tsx') || filePath.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
	return ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind)
}

function hasExport(statement: ts.VariableStatement): boolean {
	return statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false
}
