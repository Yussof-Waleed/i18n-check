type Translator = {
	t: (key: string, params?: Record<string, unknown>) => string
}

export function labels(i18n: Translator, name: string): string {
	i18n.t('Users.title', { name })
	i18n.t('Users.saved')
	return i18n.t('Common.ok')
}
