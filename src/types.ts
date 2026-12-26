export type Severity = 'off' | 'warning' | 'error'

export type RuleName =
	| 'missing'
	| 'parity'
	| 'placeholderMismatch'
	| 'placeholderSyntax'
	| 'unused'
	| 'keyConvention'
	| 'indentation'
	| 'wrongLanguage'
	| 'missingParams'
	| 'icu'

export type PresetName = 'default'

export type PlaceholderStyle = 'single-brace' | 'double-brace' | 'dollar'

export type ScriptKind = 'latin' | 'arabic'

export type NamespaceMode = 'auto' | 'none' | 'filename'

export type LocaleData = { [key: string]: string | LocaleData | null }

export type CallKind = 'static' | 'dynamic' | 'enum' | 'localize' | 'localize-dynamic'

export type ExtractedCall = {
	key: string
	file: string
	line: number
	column: number
	text: string
	kind: CallKind
	dynamic: boolean
	coversPrefix: boolean
	passedParams?: string[]
	paramsComplete?: boolean
	context?: string
	exists?: boolean
	rich?: boolean
	nextIntl?: boolean
}

export type CatalogFile = {
	locale: string
	absolutePath: string
	relativePath: string
	feature?: string
	namespace?: string
	groupKey: string
	content: string
	data: LocaleData
}

export type Message = {
	id: string
	localKey: string
	locale: string
	relativePath: string
	absolutePath: string
	value: string
	feature?: string
	namespace?: string
	groupKey: string
}

export type Catalog = {
	locales: string[]
	sourceLocale: string
	files: CatalogFile[]
	byId: Map<string, Map<string, Message>>
	sourceIds: string[]
}

export type IssueFix =
	| { type: 'remove-key'; localKey: string; files: string[] }
	| { type: 'indent'; files: string[] }

export type Issue = {
	rule: RuleName
	severity: 'warning' | 'error'
	message: string
	file?: string
	line?: number
	column?: number
	key?: string
	suggestion?: string
	fix?: IssueFix
}

export type CheckStats = {
	locales: string[]
	catalogFiles: number
	sourceKeys: number
	sourceFiles: number
	calls: number
	issuesByRule: Partial<Record<RuleName, number>>
	checkedRules?: RuleName[]
	errorCount: number
	warningCount: number
}

export type CheckResult = {
	ok: boolean
	hasErrors: boolean
	hasWarnings: boolean
	issues: Issue[]
	stats: CheckStats
	fixesApplied: number
}

export type UserConfig = {
	preset?: PresetName
	locales?: string[]
	sourceLocale?: string
	localeGlobs?: string[]
	sourceGlobs?: string[]
	ignoreGlobs?: string[]
	functions?: string[]
	namespace?: NamespaceMode
	placeholderSyntax?: 'auto' | PlaceholderStyle
	allowedLowercasePrefixes?: string[]
	expectedIndentation?: number
	scriptByLocale?: Record<string, ScriptKind>
	ignoreKeys?: string[]
	rules?: Partial<Record<RuleName, Severity>>
}

export type ResolvedConfig = {
	preset: PresetName
	locales?: string[]
	sourceLocale?: string
	localeGlobs: string[]
	sourceGlobs: string[]
	ignoreGlobs: string[]
	functions: string[]
	namespace: NamespaceMode
	placeholderSyntax: 'auto' | PlaceholderStyle
	allowedLowercasePrefixes: string[]
	expectedIndentation: number
	scriptByLocale: Record<string, ScriptKind>
	ignoreKeys: string[]
	rules: Record<RuleName, Severity>
	skipDirectories: string[]
}

export type ReportFormat = 'pretty' | 'github' | 'json'
