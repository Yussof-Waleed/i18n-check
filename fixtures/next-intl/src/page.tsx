declare function useTranslations(namespace?: string): {
	(key: string, params?: Record<string, unknown>): string
	has(key: string): boolean
	rich(key: string, values: Record<string, unknown>): unknown
}

export function Page(): string {
	const t = useTranslations('Home')
	t.has('title')
	t.rich('noAccountRich', { signUp: (chunks: unknown) => chunks })
	return t('title', { name: 'Ada' })
}
