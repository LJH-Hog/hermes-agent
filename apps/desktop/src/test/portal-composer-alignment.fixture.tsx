/**
 * The Portal composer in the real chat-stage container, for the single-row alignment journey
 * (webapp-composer-single-row-alignment.spec.ts). Classic never mounts this body; the shell choice
 * below puts the app in the redesign instead.
 *
 * `[data-chat-surface]` is what `stage.css` measures for the conversation column (`chat-stage`), so
 * the dock resolves the same card width the app does; the page sets `--chat-text-scale-relative` to
 * walk the chat-text presets.
 */

import '@/app/redesign/tokens/index.css'
import '@/styles.css'
import '@/components/assistant-ui/thread/redesign.css'
import '@/app/redesign/portal-composer.css'
import '@/app/redesign/portal-controls.css'
import '@/app/chat/stage.css'
import '@/app/discovery/discovery.css'

import { AssistantRuntimeProvider, type ThreadMessageLike, useExternalStoreRuntime } from '@assistant-ui/react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'

import { ChatBar } from '@/app/chat/composer'
import type { ChatBarState } from '@/app/chat/composer/types'
import { LandingGreeting } from '@/app/discovery/starter-ideas'
import { I18nProvider } from '@/i18n'
import { $guidanceLedger } from '@/store/guidance-ledger'
import { $shellChoice } from '@/store/shell-variant'

document.documentElement.dataset.shell = 'portal'
document.documentElement.dataset.hermesDesktopHost = 'browser'

$shellChoice.set(true)

const params = new URLSearchParams(window.location.search)
const landing = params.has('landing')

if (params.get('landing') === 'check-in') {
  $guidanceLedger.set({ renameSplash: 'not_applicable', finishedTaskChats: ['chat-a', 'chat-b'] })
}

const state: ChatBarState = {
  model: {
    canSwitch: true,
    model: 'deepseek-v4.1-flash',
    provider: 'deepseek',
    reasoningMenuContent: <div />,
    supportsReasoning: true
  },
  tools: { enabled: false, label: '' },
  voice: { enabled: true, active: false }
}

function Harness() {
  const runtime = useExternalStoreRuntime({
    convertMessage: (message: ThreadMessageLike) => message,
    isRunning: false,
    messages: [] as ThreadMessageLike[],
    onNew: async () => {}
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <MemoryRouter>
        <I18nProvider configClient={null} initialLocale="en">
          {/* The default fixture checks bottom docking. The landing probe matches the professional
              shell's 480 × 600 chat stage at a 1024 × 700 window. */}
          <div
            data-chat-landing={landing}
            data-chat-surface=""
            style={
              landing
                ? { height: 'calc(100% - 100px)', overflow: 'hidden', position: 'relative', width: '480px' }
                : { paddingTop: '300px', width: '100%' }
            }
          >
            <ChatBar
              busy={false}
              disabled={false}
              gateway={null}
              landing={landing ? { above: <LandingGreeting target="main" /> } : undefined}
              onCancel={() => {}}
              onSubmit={async () => true}
              sessionId="portal-composer-alignment"
              state={state}
            />
          </div>
        </I18nProvider>
      </MemoryRouter>
    </AssistantRuntimeProvider>
  )
}

const root = document.getElementById('root')!

root.style.height = '100%'

createRoot(root).render(<Harness />)
