import { useStore } from '@nanostores/react'

import { Codicon } from '@/components/ui/codicon'
import { useI18n } from '@/i18n'
import { $checkInDue } from '@/store/check-in'
import { $landingMoment } from '@/store/starter-ideas'
import { $signUpRequired } from '@/store/visitor-access'

import {
  requestComposerFocus,
  requestComposerInsert,
  type ComposerTarget
} from '../chat/composer/focus'
import { PROMPT_SNIPPET_KEYS, type PromptSnippetKey } from '../chat/composer/prompt-snippets'

import { CheckIn } from './check-in'
import { useFirstTimeCopy } from './first-time-copy'

const PROMPT_SNIPPET_ICONS: Record<PromptSnippetKey, string> = {
  codeReview: 'code',
  implementationPlan: 'checklist',
  explainThis: 'book'
}

interface LandingProps {
  /** The composer the greeting's check-in is sent through, as if typed there. */
  target: ComposerTarget
}

/**
 * What a newcomer's empty chat says above the composer ($landingMoment): "Welcome to Hermes Agent"
 * before a first task (18695:18388; "Welcome to Hermes Portal" where sign up is required), "Welcome
 * back." after one (C4, C5), "Good to see you again." after a month away (C8). The check-in takes its
 * place while it is due (C7). The app knows no one's name, so it is never "Welcome back, [name]"
 * (18732:32622).
 */
export function LandingGreeting({ target }: LandingProps) {
  const moment = useStore($landingMoment)
  const checkIn = useStore($checkInDue)
  const signUpRequired = useStore($signUpRequired)
  const copy = useFirstTimeCopy()
  const { t } = useI18n()

  if (checkIn && moment !== 'first') {
    return (
      <div className="discovery-landing-greeting">
        <CheckIn target={target} />
      </div>
    )
  }

  const heading = moment
    ? {
        first: {
          title: signUpRequired ? copy.landing.titlePortal : copy.landing.title,
          line: copy.landing.subtitleRetired
        },
        back: { title: copy.landing.back, line: copy.landing.subtitleRetired },
        away: { title: copy.landing.awayTitle, line: copy.landing.awayLine }
      }[moment]
    : { title: signUpRequired ? copy.landing.titlePortal : copy.landing.title, line: copy.landing.subtitleRetired }

  return (
    <div className="discovery-landing-greeting" data-moment={moment ?? 'established'}>
      <div className="discovery-landing-heading">
        <h1 className="discovery-welcome-title">{heading.title}</h1>
        <p className="discovery-landing-subtitle">{heading.line}</p>
      </div>
      <ul aria-label={t.composer.snippetsTitle} className="discovery-landing-prompts" data-slot="landing-prompts">
        {PROMPT_SNIPPET_KEYS.map(key => {
          const snippet = t.composer.snippets[key]

          return (
            <li key={key}>
              <button
                className="discovery-landing-prompt"
                onClick={() => {
                  requestComposerInsert(snippet.text, { mode: 'block', target })
                  requestComposerFocus(target)
                }}
                type="button"
              >
                <Codicon aria-hidden name={PROMPT_SNIPPET_ICONS[key]} size="1rem" />
                <span className="discovery-landing-prompt-copy">
                  <span className="discovery-landing-prompt-label">{snippet.label}</span>
                  <span className="discovery-landing-prompt-description">{snippet.description}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
