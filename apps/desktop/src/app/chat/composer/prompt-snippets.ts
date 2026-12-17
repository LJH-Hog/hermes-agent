export const PROMPT_SNIPPET_KEYS = ['codeReview', 'implementationPlan', 'explainThis'] as const

export type PromptSnippetKey = (typeof PROMPT_SNIPPET_KEYS)[number]
