import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'

import { $guidanceLedger } from '@/store/guidance-ledger'
import { holdPrompt, takeHeldPrompt } from '@/store/held-prompt'
import { $shellChoice } from '@/store/shell-variant'
import { $visitorAccess } from '@/store/visitor-access'

import { useIntroUnlessHeld } from '../discovery/held-exchange'

import { useChatLanding, useComposerLanding } from './landing'

const STAGE_CSS = readFileSync(resolve(process.cwd(), 'src/app/chat/stage.css'), 'utf8')
const DISCOVERY_CSS = readFileSync(resolve(process.cwd(), 'src/app/discovery/discovery.css'), 'utf8')

afterEach(() => {
  cleanup()
  $guidanceLedger.set({})
  $shellChoice.set(null)
})

it('centers normal-shell drafts, preserving classic and onboarding', () => {
  $shellChoice.set(false)

  const { result, rerender } = renderHook(
    ({ draft, onboarding, setup }) => useChatLanding(draft, onboarding, setup, 'friendly', 3),
    { initialProps: { draft: true, onboarding: false, setup: false } }
  )

  expect(result.current.intro).toEqual({ personality: 'friendly', seed: 3 })
  act(() => $shellChoice.set(true))
  expect(result.current).toEqual({ centered: true, intro: undefined })
  rerender({ draft: true, onboarding: true, setup: false })
  expect(result.current.centered).toBe(false)
  rerender({ draft: true, onboarding: false, setup: true })
  expect(result.current.centered).toBe(false)
  rerender({ draft: false, onboarding: false, setup: false })
  expect(result.current).toEqual({ centered: false, intro: undefined })
})

it('gives the composer no ideas to point at while a held message takes the new chat’s landing', () => {
  $shellChoice.set(true)
  $visitorAccess.set({ kind: 'sign_up_required', signUpUrl: 'https://portal.example/sign-up' })

  // ChatView's chain: the held message decides the intro, the intro the landing, the landing what the
  // composer carries (and so whether its placeholder may promise ideas below it).
  const { result } = renderHook(() => {
    const introShown = useIntroUnlessHeld(true, { primary: true, routed: false })
    const landing = useChatLanding(introShown, false, false)

    return useComposerLanding(landing.centered, true, 'main', true).around
  })

  expect(result.current).toBeDefined()

  act(() => holdPrompt('Compare the top 5 standing desks'))
  expect(result.current).toBeUndefined()

  takeHeldPrompt()
  $visitorAccess.set({ kind: 'open' })
})

it('lays the greeting and prompt cards above the redesign landing, and nothing under it', () => {
  $shellChoice.set(true)
  $guidanceLedger.set({ renameSplash: 'not_applicable' })

  const { result } = renderHook(() => useComposerLanding(true, true, 'main', true))
  const around = result.current.around

  // The landing carries the greeting and its prompt list above the composer; the composer's `below`
  // slot stays empty.
  expect(Object.keys(around ?? {})).toEqual(['above'])

  const { container } = render(<>{around?.above}</>)

  expect(container.querySelector('.discovery-landing-greeting')).toBeTruthy()
  expect(container.querySelectorAll('.discovery-landing-greeting > *')).toHaveLength(2)
  expect(container.querySelector('[data-slot="landing-prompts"]')).toBeTruthy()
  expect(container.querySelector('[data-slot="starter-ideas"], .discovery-ideas')).toBeNull()
})

it('widens only the landing composer enough for three prompt columns above 48rem', () => {
  // Other discovery surfaces keep the shared 40rem token; only the landing chat overrides its dock.
  expect(STAGE_CSS).toContain('--portal-landing-composer-width: var(--portal-column-landing);')
  expect(STAGE_CSS).toMatch(
    /\[data-chat-surface\]\[data-chat-landing='true'\]\s*\{\s*--portal-landing-composer-width:\s*55rem;/
  )
  expect(DISCOVERY_CSS).toContain('grid-template-columns: repeat(3, minmax(0, 1fr));')
  expect(DISCOVERY_CSS).toContain('@container discovery-landing (max-width: 48rem)')
})

it('bounds the landing dock and shrinks every greeting, never the composer', () => {
  expect(STAGE_CSS).toMatch(
    /\[data-chat-landing='true'\]:where\(:not\(\[data-chat-empty-owned\]\)\)\s*\n\s*\[data-slot='composer-dock'\][^,{]*\{\s*max-block-size:\s*100cqh;/
  )
  expect(STAGE_CSS).toContain('max-block-size: calc(100cqh - 1.875rem);')
  expect(STAGE_CSS).toMatch(
    /\[data-slot='composer-dock'\][^,{]*>\s*\[data-slot='composer-root'\][^,{]*\{\s*flex-shrink:\s*0;/
  )
  expect(DISCOVERY_CSS).toMatch(
    /\[data-chat-landing='true'\]\s+\.discovery-landing-greeting\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-block-size:\s*0;[^}]*overflow-y:\s*auto;[^}]*overscroll-behavior:\s*contain;/
  )
  expect(DISCOVERY_CSS).not.toContain('max-block-size: calc(100cqh - 7rem);')
})

it('lays nothing on the landing in the classic shell', () => {
  $shellChoice.set(false)

  const { result } = renderHook(() => {
    const { centered } = useChatLanding(true, false, false)

    return useComposerLanding(centered, true, 'main', true)
  })

  expect(result.current.around).toBeUndefined()
})
