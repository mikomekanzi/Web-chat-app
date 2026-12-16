import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'
import { SmilePlus } from 'lucide-react'
import { REACTION_OPTIONS, summarizeReactions } from '../lib/reactions'
import type { Reaction, ReactionEmoji } from '../lib/reactions'

type Props = {
  messageId: string
  userId: string
  canReact: boolean
  reactions: Reaction[]
  busy: boolean
  onReact: (messageId: string, emoji: ReactionEmoji) => void
  children: ReactNode
}

export function MessageReactionBubble({ messageId, userId, canReact, reactions, busy, onReact, children }: Props) {
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const held = useRef(false)
  const cancelHold = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    start.current = null
  }

  useEffect(() => () => cancelHold(), [])
  useEffect(() => {
    if (!open) return
    const dismiss = (event: globalThis.PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  function beginHold(event: PointerEvent<HTMLDivElement>) {
    if (!canReact || busy || event.button !== 0) return
    held.current = false
    start.current = { x: event.clientX, y: event.clientY }
    timer.current = setTimeout(() => {
      held.current = true
      setOpen(true)
      timer.current = null
    }, 500)
  }

  const summary = summarizeReactions(reactions, messageId, userId)
  return <div className="reaction-container" ref={container}>
    {open && canReact && <div className="reaction-picker" role="group" aria-label="Choose a reaction">
      {REACTION_OPTIONS.map(({ emoji, label }) => <button key={emoji} type="button" disabled={busy}
        aria-label={`React with ${label}`} aria-pressed={summary.some((item) => item.emoji === emoji && item.mine)}
        onClick={() => { setOpen(false); onReact(messageId, emoji) }}>{emoji}</button>)}
    </div>}
    <div className="reaction-message">
      <div className="message-bubble reaction-touch"
        onPointerDown={beginHold}
        onPointerMove={(event) => {
          if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancelHold()
        }}
        onPointerUp={cancelHold} onPointerCancel={cancelHold}
        onContextMenu={(event) => { if (canReact) { event.preventDefault(); cancelHold(); setOpen(true) } }}
        onClickCapture={(event) => { if (held.current) { event.preventDefault(); event.stopPropagation(); held.current = false } }}>
        {children}
      </div>
      {canReact && <button type="button" className="reaction-open" aria-label="React to message"
        aria-expanded={open} disabled={busy} onClick={() => setOpen((value) => !value)}><SmilePlus size={18} /></button>}
    </div>
    {summary.length > 0 && <div className="reaction-summary" aria-label="Message reactions">
      {summary.map(({ emoji, label, count, mine }) => <button key={emoji} type="button"
        disabled={!canReact || busy} aria-label={`${label}: ${count}${mine ? ', your reaction' : ''}`}
        aria-pressed={mine} onClick={() => onReact(messageId, emoji)}>{emoji} {count}</button>)}
    </div>}
  </div>
}
