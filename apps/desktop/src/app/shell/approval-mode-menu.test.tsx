import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { atom } from 'nanostores'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { PortalSystemStatus } from '@/app/redesign/portal-status-bar'
import { StatusbarControls } from '@/app/shell/statusbar-controls'
import { group, split } from '@/components/pane-shell/tree/model'
import { $activeTreeGroup, $hiddenTreePanes, $layoutTree } from '@/components/pane-shell/tree/store'
import { registry } from '@/contrib/registry'
import { $approvalModes } from '@/store/approval-mode'
import type * as Gateway from '@/store/gateway'
import { setPortalStatusBarOpen } from '@/store/portal-status-bar'
import { $focusedTreePaneId } from '@/store/session-focus'
import { providePortalPresentation } from '@/store/shell-presentation'
import { stubMenuDomApis, stubResizeObserver } from '@/test/jsdom'

import { useApprovalModeStatusbarItem } from './approval-mode-menu'

type Requester = (method: string, params?: Record<string, unknown>) => Promise<unknown>

// The chip dials its owner's gateway itself; each harness render names the requester that answers.
const gatewayAnswer = vi.hoisted(() => ({ current: null as null | Requester }))

vi.mock('@/store/gateway', async importOriginal => ({
  ...(await importOriginal<typeof Gateway>()),
  gatewayRouteState: () => ({ gateway: {}, key: 'local', open: true }),
  requestGatewayForAgent: (
    _connectionId: null | string,
    _profile: string,
    method: string,
    params?: Record<string, unknown>
  ) => gatewayAnswer.current!(method, params)
}))

beforeAll(() => {
  stubResizeObserver()
  stubMenuDomApis()
})

afterEach(() => {
  cleanup()
  $approvalModes.set({})
  setPortalStatusBarOpen(true)
})

function Harness({
  gatewayState = 'open',
  profile = 'default',
  requestGateway
}: {
  gatewayState?: string
  profile?: string
  requestGateway: Requester
}) {
  gatewayAnswer.current = requestGateway
  const item = useApprovalModeStatusbarItem({ connectionId: 'local', profile }, gatewayState)

  return (
    <MemoryRouter>
      <StatusbarControls items={[item]} />
    </MemoryRouter>
  )
}

function SystemHarness({ requestGateway }: { requestGateway: Requester }) {
  gatewayAnswer.current = requestGateway
  const approval = useApprovalModeStatusbarItem({ connectionId: 'local', profile: 'default' }, 'open')

  return (
    <MemoryRouter>
      <PortalSystemStatus
        contributed={new Set()}
        // useStatusbarItems adds this presentation-only name around the real hook's item.
        items={[{ ...approval, toggleLabel: 'Approvals' }]}
      />
    </MemoryRouter>
  )
}

describe('approval mode statusbar item', () => {
  it.each([
    { label: 'Manual', mode: 'manual' },
    { label: 'Smart', mode: 'smart' },
    { label: 'Off', mode: 'off' }
  ] as const)('returns the shared category label and $mode detail', async ({ label, mode }) => {
    const requestGateway = vi.fn(async () => ({ value: mode }))
    gatewayAnswer.current = requestGateway

    const { result } = renderHook(() =>
      useApprovalModeStatusbarItem({ connectionId: 'local', profile: 'default' }, 'open')
    )

    await waitFor(() => expect(result.current.label).toBe('Approval mode'))
    expect(result.current.detail).toBe(label)
    expect(result.current.id).toBe('approval-mode')
    expect(result.current.title).toBe(`Approval mode: ${label}`)
  })

  it('renders one Approvals category and the real hook value in PortalSystemStatus', async () => {
    setPortalStatusBarOpen(false)
    render(<SystemHarness requestGateway={vi.fn(async () => ({ value: 'off' }))} />)

    const row = await screen.findByRole('button', { name: /Approvals/ })
    await waitFor(() => expect(row.textContent).toBe('ApprovalsOff'))
    expect(screen.queryByText('Approval mode')).toBeNull()
  })

  it('scopes the hint to workspaces that declare per-profile approvals without extra mode reads', async () => {
    const previousTree = $layoutTree.get()
    const previousGroup = $activeTreeGroup.get()
    const previousHidden = $hiddenTreePanes.get()
    const room = 'plugin-workspace:room'
    const generic = 'plugin-workspace:generic'
    const requestGateway = vi.fn(async (_method: string, _params?: Record<string, unknown>) => ({ value: 'off' }))
    const configReads = () => requestGateway.mock.calls.filter(([method]) => method === 'config.get').length

    const disposers = [
      registry.register({ area: 'panes', data: { approvalScope: 'per-profile' }, id: room }),
      registry.register({ area: 'panes', data: {}, id: generic })
    ]

    const layout = (roomActive: string, genericGroup = false) =>
      split('row', [
        group(['workspace'], { id: 'chat' }),
        group(genericGroup ? [generic] : [room, 'preview'], {
          active: genericGroup ? generic : roomActive,
          id: 'plugin'
        }),
        group(['files'], { id: 'side' })
      ])

    try {
      act(() => {
        $layoutTree.set(layout(room))
        $activeTreeGroup.set('chat')
        $activeTreeGroup.set('plugin')
      })
      render(<Harness requestGateway={requestGateway} />)
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()
      // Navigation never re-reads the mode: a read issued mid-write would supersede the write.
      expect(configReads()).toBe(1)

      act(() => $activeTreeGroup.set('side'))
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()
      expect($focusedTreePaneId.get()).toBe('workspace')

      // A preview fronting the room's group covers the room without leaving it.
      act(() => {
        $layoutTree.set(layout('preview'))
        $activeTreeGroup.set('plugin')
      })
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()
      act(() => $hiddenTreePanes.set(new Set([room])))
      await waitFor(() => expect(screen.getByRole('button', { name: /approval mode\s*off/i })).toBeTruthy())
      act(() => $hiddenTreePanes.set(new Set()))

      act(() => $activeTreeGroup.set('chat'))
      await waitFor(() => expect(screen.getByRole('button', { name: /approval mode\s*off/i })).toBeTruthy())

      act(() => {
        $layoutTree.set(layout(room))
        $activeTreeGroup.set('plugin')
      })
      expect(screen.getByRole('button', { name: 'Per profile' })).toBeTruthy()
      act(() => $hiddenTreePanes.set(new Set([room])))
      expect(screen.getByRole('button', { name: /approval mode\s*off/i })).toBeTruthy()
      act(() => $hiddenTreePanes.set(new Set()))

      // A workspace that declares no approval scope keeps the profile's menu.
      act(() => {
        $layoutTree.set(layout(room, true))
        $activeTreeGroup.set('plugin')
      })
      expect(screen.getByRole('button', { name: /approval mode\s*off/i })).toBeTruthy()

      // A preview covering the remembered chat keeps the chat's menu while a room is visible beside it.
      const chatBehindPreview = (active: string) =>
        split('row', [group(['workspace', 'preview'], { active, id: 'chat' }), group([room], { id: 'plugin' })])

      act(() => {
        $layoutTree.set(chatBehindPreview('workspace'))
        $activeTreeGroup.set('chat')
      })
      act(() => $layoutTree.set(chatBehindPreview('preview')))
      expect(screen.getByRole('button', { name: /approval mode\s*off/i })).toBeTruthy()
      expect(configReads()).toBe(1)
    } finally {
      cleanup()
      disposers.forEach(dispose => dispose())
      $hiddenTreePanes.set(previousHidden)
      $layoutTree.set(previousTree)
      $activeTreeGroup.set(previousGroup)
    }
  })

  it('writes the selected mode through the gateway and updates its shared trigger label', async () => {
    const requestGateway = vi.fn(async (_method, params) => ({ value: params?.value ?? 'smart' }))
    render(<Harness profile="work" requestGateway={requestGateway} />)

    fireEvent.pointerDown(await screen.findByRole('button', { name: /approval mode\s*smart/i }), { button: 0 })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /manual/i }))

    await waitFor(() => {
      // The menu shows the "work" profile, so the write must name it (#125969); an unscoped
      // `config.set` would edit whichever profile the backend was launched with instead.
      expect(requestGateway).toHaveBeenCalledWith('config.set', {
        key: 'approvals.mode',
        value: 'manual',
        profile: 'work'
      })
      expect(screen.getByRole('button', { name: /manual/i })).toBeTruthy()
    })
  })

  it('syncs once the gateway opens instead of sitting on the pre-sync default', async () => {
    // Boot order: the shell (and this chip) mount while the socket is still
    // connecting, so the sync must wait for 'open' — and then actually run.
    // A sync attempted while connecting rejects ("Hermes gateway
    // unavailable") and, swallowed, would leave the chip on its optimistic
    // 'smart' default for the whole session even though the configured mode
    // is 'off'.
    const requestGateway = vi.fn(async () => ({ value: 'off' }))

    const { rerender } = render(<Harness gatewayState="connecting" profile="boot" requestGateway={requestGateway} />)

    expect(requestGateway).not.toHaveBeenCalled()
    // Not read yet: the chip says so rather than showing an assumed Smart.
    expect(screen.getByRole('button', { name: /^unknown$/i })).toBeTruthy()

    rerender(<Harness gatewayState="open" profile="boot" requestGateway={requestGateway} />)

    await waitFor(() => {
      expect(requestGateway).toHaveBeenCalledWith('config.get', { key: 'approvals.mode', profile: 'boot' })
      expect(screen.getByRole('button', { name: /off/i })).toBeTruthy()
    })
  })
})

/** The redesign's real stylesheets for the bar: its design tokens and the status bar's own rules. */
const BAR_CSS = [
  'styles.css',
  ...['raw', 'color', 'type', 'space', 'shape', 'motion', 'layers', 'bridge'].map(
    name => `app/redesign/tokens/${name}.css`
  ),
  'app/redesign/portal-status-bar.css'
].map(path => readFileSync(resolve(process.cwd(), 'src', path), 'utf8'))

/** A computed value with every `var()` replaced by the root's computed custom property, recursively. A
 *  property only the running app sets (the skin's `--theme-*` colours) stays as its `var()`. */
function resolveVars(value: string, root: Element, depth = 0): string {
  return value.replace(/var\((--[\w-]+)\)/g, (reference, name: string) => {
    const next = getComputedStyle(root).getPropertyValue(name).trim()

    return next && depth < 12 ? resolveVars(next, root, depth + 1) : reference
  })
}

function contrastRatio(foreground: string, background: string): number {
  type Rgba = [number, number, number, number]

  const splitArguments = (value: string) => {
    const parts: string[] = []
    let depth = 0
    let start = 0

    for (let index = 0; index < value.length; index += 1) {
      if (value[index] === '(') {
        depth += 1
      }
      if (value[index] === ')') {
        depth -= 1
      }
      if (value[index] === ',' && depth === 0) {
        parts.push(value.slice(start, index))
        start = index + 1
      }
    }

    parts.push(value.slice(start))
    return parts.map(part => part.trim())
  }

  const parse = (value: string): Rgba => {
    const input = value.trim()

    if (input === 'transparent') {
      return [0, 0, 0, 0]
    }

    const hex = input.match(/^#([\da-f]{3,8})$/i)?.[1]

    if (hex && [3, 4, 6, 8].includes(hex.length)) {
      const expanded = hex.length <= 4 ? [...hex].map(channel => channel + channel).join('') : hex
      const channels = [0, 2, 4].map(offset => Number.parseInt(expanded.slice(offset, offset + 2), 16)) as Rgba
      channels[3] = expanded.length === 8 ? Number.parseInt(expanded.slice(6), 16) / 255 : 1
      return channels
    }

    if (input.startsWith('color-mix(')) {
      const [, first, second] = splitArguments(input.slice(10, -1))
      const entry = (text: string, other?: number) => {
        const percentage = text.match(/\s+([\d.]+)%$/)
        const color = parse(percentage ? text.slice(0, percentage.index) : text)
        const weight = (percentage ? Number(percentage[1]) : other === undefined ? 50 : 100 - other) / 100
        return { color, weight }
      }
      const firstWeight = first.match(/\s+([\d.]+)%$/)
      const a = entry(first)
      const b = entry(second, firstWeight ? Number(firstWeight[1]) : undefined)
      const alpha = a.color[3] * a.weight + b.color[3] * b.weight

      if (alpha === 0) {
        return [0, 0, 0, 0]
      }

      return [0, 1, 2]
        .map(channel => (a.color[channel] * a.color[3] * a.weight + b.color[channel] * b.color[3] * b.weight) / alpha)
        .concat(alpha) as Rgba
    }

    const rgb = input.match(/^rgba?\(([^)]+)\)$/i)

    if (!rgb) {
      throw new Error(`Expected a computed CSS color, received: ${value}`)
    }

    const parts = rgb[1].match(/[\d.]+/g)?.map(Number) ?? []
    return [parts[0], parts[1], parts[2], parts[3] ?? 1]
  }

  const luminance = (value: string) => {
    const [r, g, b, alpha] = parse(value)
    // Transparent chip fills composite over the default light Portal stage in this cascade fixture.
    const linear = [r, g, b].map(channel => {
      const srgb = (channel * alpha + 255 * (1 - alpha)) / 255

      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
    })

    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
  }
  const first = luminance(foreground)
  const second = luminance(background)

  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

describe('approval mode Off on the redesign status bar', () => {
  afterEach(() => {
    providePortalPresentation(atom(false))
    delete window.document.documentElement.dataset.shell
  })

  // The bar restyles every chip the same (`portal-status-bar.css`), so Off must win its own fill and ink
  // there, and keep the slashed shield the classic bar draws: a chat running without approvals stands out.
  it('gives Off its own fill, ink and slashed shield, while Smart and Manual stay alike', async () => {
    const doc = window.document
    const sheets = BAR_CSS.map(css => {
      const style = doc.createElement('style')
      style.textContent = css
      doc.head.append(style)

      return style
    })

    window.document.documentElement.dataset.shell = 'portal'
    providePortalPresentation(atom(true))

    const chipFor = async (mode: 'manual' | 'off' | 'smart') => {
      act(() => $approvalModes.set({ 'local::default': mode }))
      const view = render(<Harness requestGateway={vi.fn(async () => ({ value: mode }))} />)
      const button = await waitFor(() =>
        screen.getByRole('button', { name: new RegExp(`^approval mode\\s*${mode}$`, 'i') })
      )
      // The bar puts each item's element straight into its chip box.
      const chip = button.ownerDocument.createElement('div')
      chip.dataset.slot = 'portal-status-bar-chip'
      button.ownerDocument.body.append(chip)
      chip.append(button)

      // jsdom runs the real cascade (specificity included); custom properties resolve against the root.
      const computed = getComputedStyle(button)
      const detail = button.querySelector<HTMLElement>('[data-slot="statusbar-item-detail"]')

      if (!detail) {
        throw new Error('Approval value must use the stable statusbar detail slot')
      }

      const look = {
        background: resolveVars(computed.getPropertyValue('background'), doc.documentElement),
        color: resolveVars(computed.color, doc.documentElement),
        detailColor: resolveVars(getComputedStyle(detail).color, doc.documentElement),
        glyph: button.querySelector('svg')?.innerHTML
      }

      chip.remove()
      view.unmount()

      return look
    }

    const smart = await chipFor('smart')
    const manual = await chipFor('manual')
    const off = await chipFor('off')

    sheets.forEach(sheet => sheet.remove())

    expect(manual).toEqual(smart)
    expect(off.background).not.toBe(smart.background)
    expect(off.color).not.toBe(smart.color)
    expect(smart.detailColor).toBe(smart.color)
    expect(off.detailColor).toBe(off.color)
    expect(contrastRatio(off.detailColor, off.background)).toBeGreaterThanOrEqual(4.5)
    expect(off.glyph).toBeTruthy()
    expect(off.glyph).not.toBe(smart.glyph)
  })
})
