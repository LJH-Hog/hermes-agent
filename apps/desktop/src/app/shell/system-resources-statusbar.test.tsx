import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { $localModelsEnabled } from '@/store/local-models-flag'
import { $statusbarHiddenIds, STATUSBAR_HIDDEN_BY_DEFAULT } from '@/store/statusbar-prefs'

// The poll fires getLocalHardware() every 5s while the item is shown; the
// backend spawns nvidia-smi per poll, so a hidden window must stop polling
// entirely and resume on visibilitychange (#120262).
const { defaultHardware, getLocalHardware } = vi.hoisted(() => {
  const hardware = {
    gpu_name: 'NVIDIA Test GPU',
    gpu_util_percent: 10,
    vram_total_bytes: 8 * 1024 ** 3,
    vram_used_bytes: 1 * 1024 ** 3,
    vram_usable_bytes: 6 * 1024 ** 3,
    ram_total_bytes: 32 * 1024 ** 3,
    ram_available_bytes: 16 * 1024 ** 3,
    uma: false
  }

  return { defaultHardware: hardware, getLocalHardware: vi.fn().mockResolvedValue(hardware) }
})

vi.mock('@/hermes', () => ({ getLocalHardware }))

import { useSystemResourcesStatusbarItem } from './system-resources-statusbar'

describe('system-resources statusbar item', () => {
  afterEach(() => {
    getLocalHardware.mockReset()
    getLocalHardware.mockResolvedValue(defaultHardware)
    vi.restoreAllMocks()
    $statusbarHiddenIds.set([...STATUSBAR_HIDDEN_BY_DEFAULT])
    $localModelsEnabled.set(true)
  })

  async function renderShown() {
    $localModelsEnabled.set(true)
    $statusbarHiddenIds.set([])

    const { result, unmount } = renderHook(() => useSystemResourcesStatusbarItem())

    // Mount poll, plus nothing scheduled while the window is visible-but-idle
    // beyond the immediate one (POLL_MS is 5s; the fake timers below avoid it).
    await waitFor(() => expect(getLocalHardware).toHaveBeenCalled())

    return { result, unmount }
  }

  it('does not poll while the document is hidden', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)

    // Mounted while hidden: the mount poll bails out, so no call is expected —
    // give the effect a tick and assert the spawn never happened.
    $localModelsEnabled.set(true)
    $statusbarHiddenIds.set([])
    const { unmount } = renderHook(() => useSystemResourcesStatusbarItem())
    await act(async () => {})

    expect(getLocalHardware).not.toHaveBeenCalled()

    // Even the visibilitychange resume path must stay quiet while hidden.
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(getLocalHardware).not.toHaveBeenCalled()
    unmount()
  })

  it('resumes polling when the window becomes visible again', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)

    $localModelsEnabled.set(true)
    $statusbarHiddenIds.set([])
    const { unmount } = renderHook(() => useSystemResourcesStatusbarItem())
    await act(async () => {})
    expect(getLocalHardware).not.toHaveBeenCalled()

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(() => expect(getLocalHardware).toHaveBeenCalledTimes(1))
    unmount()
  })

  it('stops polling and removes the listener on unmount', async () => {
    const { unmount } = await renderShown()
    getLocalHardware.mockClear()

    unmount()

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(getLocalHardware).not.toHaveBeenCalled()
  })

  it('formats exact GPU utilization and VRAM bytes readably, preserving the detailed panel', async () => {
    const gib = 1024 ** 3
    getLocalHardware.mockResolvedValue({
      ...defaultHardware,
      gpu_util_percent: 37,
      ram_available_bytes: 12 * gib,
      ram_total_bytes: 48 * gib,
      vram_total_bytes: 8 * gib,
      vram_used_bytes: 1.5 * gib
    })

    const { result, unmount } = await renderShown()
    await waitFor(() => expect(result.current.label).toBe('GPU 37% · 1.5 / 8.0 GB'))

    const panel = render(<>{result.current.menuContent}</>)
    expect(screen.getByText('1.5 GB / 8.0 GB')).toBeTruthy()
    expect(screen.getByText('36.0 GB / 48.0 GB')).toBeTruthy()

    panel.unmount()
    unmount()
  })

  it('formats exact RAM bytes readably when no GPU is present', async () => {
    const gib = 1024 ** 3
    getLocalHardware.mockResolvedValue({
      ...defaultHardware,
      gpu_name: null,
      gpu_util_percent: null,
      ram_available_bytes: 40 * gib,
      ram_total_bytes: 64 * gib,
      vram_total_bytes: null,
      vram_usable_bytes: null,
      vram_used_bytes: null
    })

    const { result, unmount } = await renderShown()
    await waitFor(() => expect(result.current.label).toBe('RAM 24.0 / 64.0 GB'))
    unmount()
  })

  it('keeps the loading copy until hardware arrives', async () => {
    getLocalHardware.mockReturnValue(new Promise(() => {}))

    const { result, unmount } = await renderShown()
    expect(result.current.label).toBe('Resources…')
    unmount()
  })
})
