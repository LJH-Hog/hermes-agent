// @vitest-environment jsdom
/**
 * A plugin's composer control (`composer.leading` / `composer.actions`) mounts in the intentional
 * two-row card without changing its grid or restarting draft measurement. The field always keeps a
 * row of its own, the add/tools lane stays below it, and contributed controls remain direct,
 * one-click targets through registration and unregistration (HADESK-626).
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { AssistantRuntimeProvider, useExternalStoreRuntime } from '@assistant-ui/react'
import type { ThreadMessageLike } from '@assistant-ui/react'
import { act, cleanup, render } from '@testing-library/react'
import { atom } from 'nanostores'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { registry } from '@/contrib/registry'
import { I18nProvider } from '@/i18n'
import { setInterfaceMode } from '@/store/interface-mode'

import { COMPOSER_AREAS } from '../contrib'

import { PortalComposer } from './portal-composer'

function useRuntime() {
  return useExternalStoreRuntime({
    convertMessage: (message: ThreadMessageLike) => message,
    isRunning: false,
    messages: [] as ThreadMessageLike[],
    onNew: async () => {}
  })
}

/** PortalComposerHost's own plumbing is irrelevant here: the layout only reads the two slots. */
function Composer() {
  const runtime = useRuntime()

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <MemoryRouter>
        <I18nProvider configClient={null} initialLocale="en">
          <PortalComposer
            announce={() => {}}
            attachments={[]}
            autoSpeak={false}
            busy={false}
            canSteer={false}
            canSubmit
            composing={false}
            conversation={{
              active: false,
              levelStore: atom(0),
              micLevelStore: atom(0),
              muted: false,
              onEnd: vi.fn(),
              onStart: vi.fn(),
              onStopTurn: vi.fn(),
              onToggleMute: vi.fn(),
              status: 'idle',
              wordsStore: atom('')
            }}
            dictation={{
              activity: { elapsedSeconds: 0, levelStore: atom(0), status: 'idle' },
              cancel: vi.fn(),
              status: 'idle',
              stop: vi.fn(),
              stopAndSend: vi.fn()
            }}
            disabled={false}
            editorRef={{ current: null }}
            hasComposerPayload={false}
            input={<div contentEditable data-slot="composer-rich-input" role="textbox" />}
            model={{ canSwitch: false, model: 'deepseek-v4.1-flash', provider: 'deepseek' }}
            onDictate={vi.fn()}
            onInsertText={vi.fn()}
            onOpenUrlDialog={vi.fn()}
            onQueue={vi.fn()}
            onRemoveAttachment={vi.fn()}
            onStartConversation={vi.fn()}
            onSteer={vi.fn()}
            onStop={vi.fn()}
            onToggleAutoSpeak={vi.fn()}
            queuedOverlapsDrawer={false}
            queuedPrompts={[]}
            region={null}
            scopeKey="plugin-controls"
          />
        </I18nProvider>
      </MemoryRouter>
    </AssistantRuntimeProvider>
  )
}

let disposers: Array<() => void> = []

function contribute(area: string, id: string) {
  disposers.push(
    registry.register({
      area,
      id,
      render: () => (
        <button aria-label={id} data-testid={`${id}-control`} type="button">
          {id}
        </button>
      )
    })
  )
}

function bodyOf(container: HTMLElement) {
  const body = container.querySelector<HTMLElement>("[data-slot='portal-composer-body']")

  expect(body, 'the composer body mounts').toBeTruthy()

  return body!
}

beforeEach(() => {
  setInterfaceMode('advanced')
})

afterEach(() => {
  cleanup()
  act(() => disposers.forEach(dispose => dispose()))
  disposers = []
})

describe('portal composer with no plugin control (HADESK-626)', () => {
  it('keeps the same full-width editor and lower action lane', () => {
    const { container } = render(<Composer />)
    const body = bodyOf(container)

    expect(body.hasAttribute('data-expanded')).toBe(false)
    // The editor and both lower action groups are always present, with or without a contribution.
    expect(container.querySelector("[data-slot='composer-leading-actions']")).toBeTruthy()
    expect(container.querySelector('.portal-composer-field')).toBeTruthy()
    expect(container.querySelector('.portal-composer-model')).toBeTruthy()
    expect(container.querySelector("[data-slot='composer-tools']")).toBeTruthy()
  })
})

describe('portal composer with a plugin control (HADESK-626)', () => {
  it('mounts a trailing control without publishing obsolete expanded layout state', () => {
    contribute(COMPOSER_AREAS.actions, 'camera')
    const { container } = render(<Composer />)
    const body = bodyOf(container)

    expect(body.hasAttribute('data-expanded')).toBe(false)
    // The control is still the plugin's own button in the tool lane, next to Send/Talk.
    const control = container.querySelector("[data-testid='camera-control']")

    expect(control?.closest("[data-slot='composer-trailing-actions']")).toBeTruthy()
    // The row it shares with the primary circle: nothing was hidden or folded into a menu.
    expect(container.querySelector('.portal-composer-talk')).toBeTruthy()
    // The field and the model pill keep their slots on the card.
    expect(container.querySelector('.portal-composer-field')).toBeTruthy()
    expect(container.querySelector('.portal-composer-model')).toBeTruthy()
  })

  it('keeps a leading control in the lower leading group', () => {
    contribute(COMPOSER_AREAS.leading, 'draftroom')
    const { container } = render(<Composer />)

    expect(
      container.querySelector("[data-testid='draftroom-control']")?.closest("[data-slot='composer-leading-actions']")
    ).toBeTruthy()
  })

  it('removes a trailing control on unregister without moving the editor or actions', () => {
    contribute(COMPOSER_AREAS.actions, 'camera')
    const { container } = render(<Composer />)
    expect(container.querySelector("[data-testid='camera-control']")).toBeTruthy()

    act(() => disposers.forEach(dispose => dispose()))
    disposers = []

    expect(container.querySelector("[data-testid='camera-control']")).toBeNull()
    expect(container.querySelector('.portal-composer-field')).toBeTruthy()
    expect(container.querySelector("[data-slot='composer-tools']")).toBeTruthy()
  })

  it('mounts and unmounts contributed controls reactively', () => {
    const { container } = render(<Composer />)
    expect(container.querySelector("[data-testid='lead-btn-control']")).toBeNull()
    expect(container.querySelector("[data-testid='trail-btn-control']")).toBeNull()

    let disposeFirst: (() => void) | undefined
    let disposeSecond: (() => void) | undefined

    act(() => {
      disposeFirst = registry.register({
        area: COMPOSER_AREAS.leading,
        id: 'lead-btn',
        render: () => <button data-testid="lead-btn-control" type="button">lead</button>
      })
      disposeSecond = registry.register({
        area: COMPOSER_AREAS.actions,
        id: 'trail-btn',
        render: () => <button data-testid="trail-btn-control" type="button">trail</button>
      })
    })
    expect(container.querySelector("[data-testid='lead-btn-control']")).toBeTruthy()
    expect(container.querySelector("[data-testid='trail-btn-control']")).toBeTruthy()

    act(() => disposeFirst?.())
    expect(container.querySelector("[data-testid='lead-btn-control']")).toBeNull()
    expect(container.querySelector("[data-testid='trail-btn-control']")).toBeTruthy()

    act(() => disposeSecond?.())
    expect(container.querySelector("[data-testid='trail-btn-control']")).toBeNull()
    expect(container.querySelector('.portal-composer-field')).toBeTruthy()
  })

  it('ignores data-only or disabled contributions in composer areas', () => {
    disposers.push(
      registry.register({ area: COMPOSER_AREAS.actions, id: 'data-only' }),
      registry.register({
        area: COMPOSER_AREAS.leading,
        enabled: false,
        id: 'disabled-btn',
        render: () => <button type="button">disabled</button>
      })
    )

    const { container } = render(<Composer />)
    expect(container.querySelector('[data-plugin-control]')).toBeNull()
    expect(container.querySelector('.portal-composer-field')).toBeTruthy()
  })
})

const here = dirname(fileURLToPath(import.meta.url))
const CSS = readFileSync(join(here, '../../../redesign/portal-composer.css'), 'utf8')

/** The declarations of one rule, found by its exact selector. */
function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const start = CSS.search(new RegExp(`(^|\\n)${escaped} \\{`))

  expect(start, `${selector} exists`).toBeGreaterThan(-1)

  const open = CSS.indexOf('{', start)

  return CSS.slice(open + 1, CSS.indexOf('}', open))
}

const BODY = ":root[data-shell='portal'] [data-portal-composer] .portal-composer-body"
const FIELD = ":root[data-shell='portal'] [data-portal-composer] .portal-composer-field"

describe('the composer card’s intentional two-row layout (HADESK-626)', () => {
  it('always gives the field a full-width row above add and tools', () => {
    const rule = ruleBody(BODY)

    expect(rule).toContain("'q q q'")
    expect(rule).toContain("'chips chips chips'")
    expect(rule).toContain("'field field field'")
    expect(rule).toContain("'add . tools'")
    expect(ruleBody(FIELD)).toContain('min-height: var(--composer-input-min-height, 2.75rem)')
  })

  it('has no obsolete draft-measurement state selectors', () => {
    expect(CSS).not.toContain('.portal-composer-body[data-expanded]')
  })
})
