import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Archive, ArrowLeft, Bell, BellOff, Check, CheckCheck, Clock3, ImagePlus, LogOut, MessageCircle, Plus, Send, Settings, Trash2, Users, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { disablePush, enablePush, pushSupported, setPushOptOut, syncPush } from '../lib/push'
import { MESSAGE_PAGE_SIZE, mergeNewest, olderThanFilter, prependOlder } from '../lib/messages'
import type { Message } from '../lib/messages'
import { watchSignedImageUrl } from '../lib/signed-image-url'
import { messageSeenByAnother, messageSeenCount } from '../lib/read-receipts'
import type { ReadPosition } from '../lib/read-receipts'
import type { Reaction, ReactionEmoji } from '../lib/reactions'
import { onlineStatusLabel } from '../lib/online-status'
import type { OnlineStatus } from '../lib/online-status'
import { MessageReactionBubble } from './MessageReactionBubble'

type Profile = { id: string; username: string; display_name: string; bio: string }
type Conversation = { id: string; kind: 'private' | 'group'; name: string | null; created_at: string }
type Member = ReadPosition & { role: 'admin' | 'member'; archived: boolean; last_read_at: string }
type Draft = { text: string; attachment: File | null }

const client = supabase!

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String(error.message) : 'Something went wrong.'
}

function initials(name: string) {
  return name.trim().slice(0, 2).toUpperCase()
}

export function Messenger({ session }: { session: Session }) {
  const userId = session.user.id
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [reactions, setReactions] = useState<Reaction[]>([])
  const [reactionRevision, setReactionRevision] = useState(0)
  const [reactionBusy, setReactionBusy] = useState(false)
  const [hasMoreMessages, setHasMoreMessages] = useState(false)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [shareOnline, setShareOnline] = useState<boolean | null>(null)
  const [onlineStatuses, setOnlineStatuses] = useState<OnlineStatus[] | null>(null)
  const [onlineSettingBusy, setOnlineSettingBusy] = useState(false)
  const onlineSaving = useRef(false)
  const onlineRequest = useRef(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [panel, setPanel] = useState<'new' | 'profile' | 'members' | 'person' | null>(null)
  const [viewedProfileId, setViewedProfileId] = useState<string | null>(null)
  const [profileFromMembers, setProfileFromMembers] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [sending, setSending] = useState(false)
  const [pendingMessage, setPendingMessage] = useState<{ conversationId: string; body: string; hasImage: boolean } | null>(null)
  const [notificationPermission, setNotificationPermission] = useState(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  )
  const [pushActive, setPushActive] = useState(false)
  const pushActiveRef = useRef(false)
  pushActiveRef.current = pushActive
  const hasSelection = selected !== null
  // On phones the system Back gesture/button should return to the conversation list instead of leaving the app.
  useEffect(() => {
    if (!hasSelection) return
    if (!window.history.state?.chat) window.history.pushState({ ...window.history.state, chat: true }, '')
    const onPop = () => setSelected(null)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [hasSelection])
  function seenLabel(message: Message) {
    const count = messageSeenCount(message, members)
    if (count === 0) return 'Sent'
    return currentConversation?.kind === 'group' ? `Viewed by ${count} ${count === 1 ? 'member' : 'members'}` : 'Viewed by another member'
  }
  function closeConversation() {
    if (window.history.state?.chat) window.history.back()
    else setSelected(null)
  }
  const messageEnd = useRef<HTMLDivElement>(null)
  const messageList = useRef<HTMLDivElement>(null)
  const scrollRequest = useRef<{ kind: 'bottom' } | { kind: 'preserve'; height: number; top: number } | null>(null)
  const selectionVersion = useRef(0)
  const latestRequest = useRef(0)
  const historyInitialized = useRef(false)
  const selectedRef = useRef(selected)
  const lastSeenRequest = useRef<Record<string, string>>({})
  selectedRef.current = selected
  const currentProfile = profiles.find((p) => p.id === userId)
  const currentConversation = conversations.find((c) => c.id === selected)
  const otherMember = members.find((member) => member.conversation_id === selected && member.user_id !== userId)
  const otherProfile = profiles.find((profile) => profile.id === otherMember?.user_id)
  const ownMembership = members.find((m) => m.conversation_id === selected && m.user_id === userId)
  const draft = selected ? drafts[selected]?.text ?? '' : ''
  const attachment = selected ? drafts[selected]?.attachment ?? null : null

  const refreshOnline = useCallback(async () => {
    if (onlineSaving.current || document.visibilityState !== 'visible') return
    const request = ++onlineRequest.current
    try {
      const { data: enabled, error: heartbeatError } = await client.rpc('refresh_online_status')
      if (heartbeatError) throw heartbeatError
      if (request !== onlineRequest.current) return
      if (!enabled) { setShareOnline(false); setOnlineStatuses(null); return }
      const statuses: OnlineStatus[] = []
      for (let offset = 0; ; offset += 1000) {
        const { data, error: statusError } = await client.rpc('get_contacts_online_status').range(offset, offset + 999)
        if (statusError) throw statusError
        if (request !== onlineRequest.current) return
        statuses.push(...data as OnlineStatus[])
        if (data.length < 1000) break
      }
      if (request === onlineRequest.current) { setShareOnline(true); setOnlineStatuses(statuses) }
    } catch (onlineError) {
      if (request === onlineRequest.current) {
        setShareOnline(null); setOnlineStatuses(null)
        setError(`Could not update online status: ${messageOf(onlineError)}`)
      }
    }
  }, [])

  useEffect(() => {
    void refreshOnline()
    const interval = window.setInterval(() => { void refreshOnline() }, 30000)
    const onVisibilityChange = () => {
      onlineRequest.current += 1
      setOnlineStatuses(null)
      if (document.visibilityState === 'visible') void refreshOnline()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      onlineRequest.current += 1
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [userId, refreshOnline])

  async function changeOnlineSharing(enabled: boolean) {
    if (onlineSaving.current) return
    onlineSaving.current = true
    onlineRequest.current += 1
    setOnlineSettingBusy(true)
    setOnlineStatuses(null)
    try {
      const { error: settingError } = await client.rpc('set_online_status_sharing', { p_enabled: enabled })
      if (settingError) throw settingError
      setShareOnline(enabled)
    } catch (settingError) {
      setShareOnline(null)
      setError(`Could not confirm online status setting: ${messageOf(settingError)}`)
    } finally {
      onlineSaving.current = false
      setOnlineSettingBusy(false)
      void refreshOnline()
    }
  }

  function updateDraft(patch: Partial<Draft>) {
    if (!selected) return
    setDrafts((previous) => ({
      ...previous,
      [selected]: { text: previous[selected]?.text ?? '', attachment: previous[selected]?.attachment ?? null, ...patch },
    }))
  }

  const loadOverview = useCallback(async () => {
    const [conversationResult, memberResult] = await Promise.all([
      client.from('conversations').select('id, kind, name, created_at').order('created_at', { ascending: false }),
      client.from('conversation_members').select('conversation_id, user_id, role, archived, last_read_at, last_seen_message_at, last_seen_message_id'),
    ])
    const failure = conversationResult.error || memberResult.error
    if (failure) { setError(failure.message); setLoading(false); return }
    const ids = [...new Set([userId, ...memberResult.data.map((member) => member.user_id)])]
    const profileResult = await client.from('profiles').select('id, username, display_name, bio').in('id', ids)
    if (profileResult.error) { setError(profileResult.error.message); setLoading(false); return }
    setProfiles(profileResult.data)
    setConversations(conversationResult.data as Conversation[])
    setMembers(memberResult.data as Member[])
    setLoading(false)
  }, [userId])

  const loadMessages = useCallback(async (conversationId: string, initial = false) => {
    const version = selectionVersion.current
    const request = ++latestRequest.current
    const { data, error: loadError } = await client.from('messages')
      .select('id, conversation_id, sender_id, body, attachment_path, created_at')
      .eq('conversation_id', conversationId).order('created_at', { ascending: false })
      .order('id', { ascending: false }).limit(MESSAGE_PAGE_SIZE + 1)
    if (selectedRef.current !== conversationId || selectionVersion.current !== version || latestRequest.current !== request) return
    setLoadingMessages(false)
    if (loadError) { setError(loadError.message); return }
    if (!historyInitialized.current) {
      setHasMoreMessages(data.length > MESSAGE_PAGE_SIZE)
      historyInitialized.current = true
    }
    const list = messageList.current
    if (!scrollRequest.current && (initial || (list && list.scrollHeight - list.scrollTop - list.clientHeight < 120))) {
      scrollRequest.current = { kind: 'bottom' }
    }
    setMessages((previous) => mergeNewest(previous, (data.slice(0, MESSAGE_PAGE_SIZE) as Message[]).reverse(), conversationId))
  }, [])

  async function loadOlderMessages() {
    if (!selected || !messages.length || loadingOlder) return
    const conversationId = selected
    const version = selectionVersion.current
    setLoadingOlder(true)
    const { data, error: loadError } = await client.from('messages')
      .select('id, conversation_id, sender_id, body, attachment_path, created_at')
      .eq('conversation_id', conversationId).or(olderThanFilter(messages[0]))
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(MESSAGE_PAGE_SIZE + 1)
    if (selectedRef.current !== conversationId || selectionVersion.current !== version) return
    setLoadingOlder(false)
    if (loadError) { setError(loadError.message); return }
    setHasMoreMessages(data.length > MESSAGE_PAGE_SIZE)
    const list = messageList.current
    if (list) scrollRequest.current = { kind: 'preserve', height: list.scrollHeight, top: list.scrollTop }
    setMessages((previous) => prependOlder(previous, (data.slice(0, MESSAGE_PAGE_SIZE) as Message[]).reverse()))
  }

  useEffect(() => { void loadOverview() }, [loadOverview])
  useEffect(() => {
    selectionVersion.current += 1
    historyInitialized.current = false
    scrollRequest.current = null
    setHasMoreMessages(false)
    setLoadingOlder(false)
    setReactions([])
    if (!selected) { setMessages([]); return }
    setMessages([])
    setLoadingMessages(true)
    void loadMessages(selected, true)
    void client.rpc('update_conversation_state', { p_conversation: selected }).then(({ error: readError }) => {
      if (readError) setError(readError.message)
    })
  }, [selected, loadMessages])
  useEffect(() => {
    let active = true
    const ids = messages.filter((message) => message.conversation_id === selected).map((message) => message.id)
    if (!selected || !ids.length) { setReactions([]); return }
    void (async () => {
      try {
        const all: Reaction[] = []
        for (let offset = 0; offset < ids.length; offset += 20) {
          const { data, error: reactionError } = await client.from('message_reactions')
            .select('message_id, user_id, emoji').in('message_id', ids.slice(offset, offset + 20))
          if (!active) return
          if (reactionError) throw reactionError
          all.push(...data as Reaction[])
        }
        if (active) setReactions(all)
      } catch (reactionError) {
        if (active) setError(`Could not load reactions: ${messageOf(reactionError)}`)
      }
    })()
    return () => { active = false }
  }, [selected, messages, reactionRevision])
  useEffect(() => {
    if (!selected) return
    const channel = client.channel(`message-reactions-${selected}`, { config: { private: true } })
      .on('broadcast', { event: 'reaction_changed' }, () => setReactionRevision((revision) => revision + 1))
      .subscribe((status, realtimeError) => {
        if (status === 'SUBSCRIBED') setReactionRevision((revision) => revision + 1)
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError(`Live reaction updates unavailable${realtimeError ? `: ${realtimeError.message}` : '.'} Refresh to retry.`)
        }
      })
    return () => { void client.removeChannel(channel) }
  }, [selected])
  useEffect(() => {
    const channel = client.channel(`messages-${userId}`, { config: { private: true } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, (event) => {
        const row = event.new as Partial<Message>
        if (event.eventType === 'DELETE') {
          const removed = event.old as Partial<Message>
          if (removed.id) setMessages((previous) => previous.filter((message) => message.id !== removed.id))
        }
        if (selected) void loadMessages(selected)
        if (event.eventType === 'INSERT' && row.sender_id !== userId && document.hidden && !pushActiveRef.current &&
            typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification('New message', { body: 'You have a new message.' })
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members' }, () => { void loadOverview() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => { void loadOverview() })
      .subscribe((status, realtimeError) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError(`Live updates unavailable${realtimeError ? `: ${realtimeError.message}` : '.'} Refresh to retry.`)
        }
      })
    return () => { void client.removeChannel(channel) }
  }, [userId, selected, loadMessages, loadOverview])
  useLayoutEffect(() => {
    const request = scrollRequest.current
    const list = messageList.current
    if (request?.kind === 'preserve' && list) list.scrollTop = request.top + list.scrollHeight - request.height
    if (request?.kind === 'bottom') messageEnd.current?.scrollIntoView()
    scrollRequest.current = null
  }, [messages])

  const markVisibleMessagesSeen = useCallback(() => {
    const list = messageList.current
    if (!selected || !list || panel || document.visibilityState !== 'visible' || !document.hasFocus()) return
    const bounds = list.getBoundingClientRect()
    const visibleIds = new Set(
      Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]'))
        .filter((element) => {
          const rect = element.getBoundingClientRect()
          return rect.bottom > bounds.top && rect.top < bounds.bottom && rect.bottom > 0 && rect.top < window.innerHeight
        })
        .map((element) => element.dataset.messageId),
    )
    const latest = [...messages].reverse().find((message) =>
      message.conversation_id === selected && message.sender_id !== userId && visibleIds.has(message.id))
    if (!latest || lastSeenRequest.current[selected] === latest.id) return
    lastSeenRequest.current[selected] = latest.id
    void (async () => {
      try {
        const { error: seenError } = await client.rpc('mark_message_seen', { p_conversation: selected, p_message: latest.id })
        if (seenError) throw seenError
      } catch (seenError) {
        if (lastSeenRequest.current[selected] === latest.id) delete lastSeenRequest.current[selected]
        setError(`Could not update read status: ${messageOf(seenError)}`)
      }
    })()
  }, [messages, panel, selected, userId])

  useEffect(() => {
    const frame = requestAnimationFrame(markVisibleMessagesSeen)
    document.addEventListener('visibilitychange', markVisibleMessagesSeen)
    window.addEventListener('focus', markVisibleMessagesSeen)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', markVisibleMessagesSeen)
      window.removeEventListener('focus', markVisibleMessagesSeen)
    }
  }, [markVisibleMessagesSeen])

  function titleFor(conversation: Conversation) {
    if (conversation.kind === 'group') return conversation.name || 'Group'
    const other = members.find((m) => m.conversation_id === conversation.id && m.user_id !== userId)
    return profiles.find((p) => p.id === other?.user_id)?.display_name || 'Private conversation'
  }

  function statusFor(conversation: Conversation) {
    const other = members.find((member) => member.conversation_id === conversation.id && member.user_id !== userId)
    return onlineStatusLabel(shareOnline, onlineStatuses, other?.user_id)
  }

  function openPersonProfile(id: string, fromMembers = false) {
    setViewedProfileId(id)
    setProfileFromMembers(fromMembers)
    setPanel('person')
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault()
    if (!selected || sending || (!draft.trim() && !attachment)) return
    setSending(true)
    setError('')
    setPendingMessage({ conversationId: selected, body: draft.trim(), hasImage: Boolean(attachment) })
    let path: string | null = null
    try {
      if (attachment) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(attachment.type) || attachment.size > 10485760) {
          throw new Error('Choose a JPEG, PNG, WebP or GIF image under 10 MB.')
        }
        path = `${selected}/${userId}/${crypto.randomUUID()}`
        const { error: uploadError } = await client.storage.from('chat-images').upload(path, attachment, { contentType: attachment.type })
        if (uploadError) throw uploadError
      }
      const { error: insertError } = await client.from('messages').insert({
        conversation_id: selected, sender_id: userId, body: draft.trim(), attachment_path: path,
      })
      if (insertError) {
        if (path) {
          const { error: cleanupError } = await client.storage.from('chat-images').remove([path])
          if (cleanupError) throw new Error(`${insertError.message} Image cleanup also failed: ${cleanupError.message}`)
        }
        throw insertError
      }
      setPendingMessage(null)
      setDrafts((previous) => {
        const current = previous[selected]
        if (!current) return previous
        return {
          ...previous,
          [selected]: {
            text: current.text === draft ? '' : current.text,
            attachment: current.attachment === attachment ? null : current.attachment,
          },
        }
      })
      if (selectedRef.current === selected) scrollRequest.current = { kind: 'bottom' }
      await loadMessages(selected)
    } catch (sendError) { setError(`Message not confirmed as sent: ${messageOf(sendError)} Check the conversation before retrying.`) }
    finally { setPendingMessage(null); setSending(false) }
  }

  async function archiveConversation() {
    if (!selected) return
    const { error: archiveError } = await client.rpc('update_conversation_state', { p_conversation: selected, p_archived: !ownMembership?.archived })
    if (archiveError) { setError(archiveError.message); return }
    setSelected(null)
    await loadOverview()
  }

  async function deleteMessage(message: Message) {
    if (!window.confirm('Delete this message? This cannot be undone.')) return
    const { error: deleteError } = await client.from('messages').delete().eq('id', message.id)
    if (deleteError) { setError(deleteError.message); return }
    setMessages((previous) => previous.filter((item) => item.id !== message.id))
    if (message.attachment_path) {
      const { error: storageError } = await client.storage.from('chat-images').remove([message.attachment_path])
      if (storageError) setError(`Message deleted, but its image could not be removed: ${storageError.message}`)
    }
    if (selected) await loadMessages(selected)
  }

  async function reactToMessage(messageId: string, emoji: ReactionEmoji) {
    if (reactionBusy || !selected) return
    const conversationId = selected
    const ownReaction = reactions.find((reaction) => reaction.message_id === messageId && reaction.user_id === userId)
    setReactionBusy(true)
    try {
      const result = ownReaction?.emoji === emoji
        ? await client.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', userId)
        : await client.from('message_reactions').upsert({ message_id: messageId, user_id: userId, emoji })
      if (result.error) throw result.error
      if (selectedRef.current === conversationId) setReactionRevision((revision) => revision + 1)
    } catch (reactionError) {
      setError(`Could not save reaction: ${messageOf(reactionError)}`)
    } finally { setReactionBusy(false) }
  }

  async function enableNotifications() {
    if (typeof Notification === 'undefined') return
    try {
      if (pushSupported) {
        const permission = await enablePush(client)
        setNotificationPermission(permission)
        setPushActive(permission === 'granted')
      } else {
        setNotificationPermission(await Notification.requestPermission())
      }
    } catch (notificationError) { setError(messageOf(notificationError)) }
  }

  async function disableNotifications() {
    setPushOptOut(true)
    try { await disablePush(client); setPushActive(false) }
    catch (notificationError) { setError(messageOf(notificationError)) }
  }

  async function signOut() {
    try { await disablePush(client) } catch { /* signing out matters more than cleanup */ }
    const { error: signOutError } = await client.auth.signOut()
    if (signOutError) setError(signOutError.message)
  }

  useEffect(() => {
    syncPush(client).then(setPushActive).catch(() => setPushActive(false))
  }, [userId])

  // Opening a notification selects its conversation, whether the app was already open or not.
  useEffect(() => {
    const open = (id: string | null) => { if (id && conversations.some((c) => c.id === id)) { setSelected(id); setPanel(null); return true } return false }
    const wanted = new URLSearchParams(window.location.search).get('c')
    if (open(wanted)) window.history.replaceState(null, '', window.location.pathname)
    if (!('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => { if (event.data?.type === 'open-conversation') open(event.data.conversationId) }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [conversations])

  return (
    <div className={`messenger ${selected ? 'has-selection' : ''}`}>
      {error && <div className="error-banner" role="alert">{error}<button aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button></div>}
      <aside className="sidebar">
        <div className="sidebar-head">
          <div className="app-brand"><span className="app-logo"><MessageCircle size={20} /></span><strong>Conversations</strong></div>
          <button className="icon-button" title="New conversation" aria-label="New conversation" onClick={() => setPanel('new')}><Plus size={21} /></button>
        </div>
        <div className="sidebar-tabs">
          <button className={!showArchived ? 'active' : ''} onClick={() => setShowArchived(false)}>Chats</button>
          <button className={showArchived ? 'active' : ''} onClick={() => setShowArchived(true)}>Archived</button>
        </div>
        <div className="conversation-list">
          {loading && <p className="empty-list">Loading conversations…</p>}
          {!loading && conversations.filter((c) => members.find((m) => m.conversation_id === c.id && m.user_id === userId)?.archived === showArchived).length === 0 &&
            <p className="empty-list">{showArchived ? 'No archived conversations.' : 'No conversations yet. Start one with a username.'}</p>}
          {conversations.filter((c) => members.find((m) => m.conversation_id === c.id && m.user_id === userId)?.archived === showArchived).map((conversation) => (
            <button key={conversation.id} className={`conversation-item ${selected === conversation.id ? 'selected' : ''}`} onClick={() => { setSelected(conversation.id); setPanel(null) }}>
              <span className="avatar">{initials(titleFor(conversation))}</span>
              <span><strong>{titleFor(conversation)}</strong><small>{conversation.kind === 'group' ? 'Group conversation' : statusFor(conversation)}</small></span>
            </button>
          ))}
        </div>
        <div className="sidebar-footer">
          <span className="avatar small">{initials(currentProfile?.display_name || 'Me')}</span>
          <span className="account-name"><strong>{currentProfile?.display_name || 'Your profile'}</strong><small>@{currentProfile?.username || 'loading'}</small></span>
          {pushSupported && pushActive && <button className="icon-button" title="Notifications on – click to turn off" aria-label="Turn off notifications" onClick={() => { void disableNotifications() }}><Bell size={19} /></button>}
          {(notificationPermission === 'default' || (pushSupported && notificationPermission === 'granted' && !pushActive)) && <button className="icon-button" title="Notifications off – click to turn on" aria-label="Turn on notifications" onClick={() => { void enableNotifications() }}><BellOff size={19} /></button>}
          <button className="icon-button" title="Edit profile" aria-label="Edit profile" onClick={() => setPanel('profile')}><Settings size={19} /></button>
          <button className="icon-button" title="Sign out" aria-label="Sign out" onClick={() => { void signOut() }}><LogOut size={19} /></button>
        </div>
      </aside>
      <main className="chat-area">
        {currentConversation ? (
          <>
            <header className="chat-header">
              <button className="icon-button mobile-back" title="Back to conversations" aria-label="Back to conversations" onClick={closeConversation}><ArrowLeft size={20} /></button>
              {currentConversation.kind === 'private' && otherProfile ? (
                <button type="button" className="chat-profile-button" onClick={() => openPersonProfile(otherProfile.id)} aria-label={`View ${otherProfile.display_name}'s profile`}>
                  <span className="avatar">{initials(titleFor(currentConversation))}</span>
                  <span className="chat-profile-title"><strong>{titleFor(currentConversation)}</strong><small>{statusFor(currentConversation)}</small></span>
                </button>
              ) : <>
                <span className="avatar">{initials(titleFor(currentConversation))}</span>
                <div><h1>{titleFor(currentConversation)}</h1><p>{currentConversation.kind === 'group' ? `${members.filter((m) => m.conversation_id === selected).length} members` : statusFor(currentConversation)}</p></div>
              </>}
              <div className="header-actions">
                {currentConversation.kind === 'group' && <button className="icon-button" title="Group members" aria-label="Group members" onClick={() => setPanel('members')}><Users size={20} /></button>}
                <button className="icon-button" title={ownMembership?.archived ? 'Unarchive conversation' : 'Archive conversation'} aria-label={ownMembership?.archived ? 'Unarchive conversation' : 'Archive conversation'} onClick={() => { void archiveConversation() }}><Archive size={20} /></button>
              </div>
            </header>
            <div className="message-list" ref={messageList} onScroll={markVisibleMessagesSeen}>
              {hasMoreMessages && <button className="load-older" disabled={loadingOlder} onClick={() => { void loadOlderMessages() }}>{loadingOlder ? 'Loading…' : 'Load older messages'}</button>}
              {loadingMessages && <p className="empty-list">Loading messages…</p>}
              {!loadingMessages && messages.length === 0 && <p className="empty-list">No messages yet. Say hello.</p>}
              {messages.map((message) => (
                <article className={`message-row ${message.sender_id === userId ? 'mine' : ''}`} key={message.id} data-message-id={message.id}>
                  <MessageReactionBubble messageId={message.id} userId={userId} canReact={message.sender_id !== userId}
                    reactions={reactions} busy={reactionBusy} onReact={(id, emoji) => { void reactToMessage(id, emoji) }}>
                    {currentConversation.kind === 'group' && message.sender_id !== userId && <button type="button" className="message-author message-author-button" onPointerDown={(event) => event.stopPropagation()} onClick={() => openPersonProfile(message.sender_id)}>{profiles.find((profile) => profile.id === message.sender_id)?.display_name || 'Member'}</button>}
                    {message.attachment_path && <MessageImage path={message.attachment_path} onError={setError} />}
                    {message.body && <p>{message.body}</p>}
                    <div className="message-meta"><time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                      {message.sender_id === userId && <>
                        <span className="message-status" aria-label={seenLabel(message)} title={seenLabel(message)}>
                          {messageSeenByAnother(message, members) ? <CheckCheck size={15} /> : <Check size={15} />}
                          {currentConversation.kind === 'group' && messageSeenCount(message, members) > 0 && <span className="seen-count">{messageSeenCount(message, members)}</span>}
                        </span>
                        <button title="Delete message" aria-label="Delete message" onClick={() => { void deleteMessage(message) }}><Trash2 size={13} /></button>
                      </>}
                    </div>
                  </MessageReactionBubble>
                </article>
              ))}
              {pendingMessage?.conversationId === selected && <article className="message-row mine">
                <div className="message-bubble">
                  {pendingMessage.hasImage && <span className="muted">Image attachment</span>}
                  {pendingMessage.body && <p>{pendingMessage.body}</p>}
                  <div className="message-meta"><span className="message-status" aria-label="Sending" title="Sending"><Clock3 size={15} /></span></div>
                </div>
              </article>}
              <div ref={messageEnd} />
            </div>
            <form className="composer" onSubmit={(event) => { void sendMessage(event) }}>
              {attachment && <div className="attachment-label">{attachment.name}<button type="button" aria-label="Remove attachment" onClick={() => updateDraft({ attachment: null })}><X size={15} /></button></div>}
              <div className="composer-row">
                <label className="icon-button upload-button" title="Attach image"><ImagePlus size={21} /><span className="sr-only">Attach image</span><input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => { updateDraft({ attachment: e.target.files?.[0] || null }); e.target.value = '' }} /></label>
                <input value={draft} onChange={(e) => updateDraft({ text: e.target.value })} placeholder="Write a message..." maxLength={4000} aria-label="Message" />
                <button className="send-button" disabled={sending || (!draft.trim() && !attachment)} aria-label="Send message"><Send size={19} /></button>
              </div>
            </form>
          </>
        ) : (
          <div className="chat-welcome">
            <span className="welcome-icon"><MessageCircle size={42} /></span>
            <h1>Better conversations start here.</h1>
            <p>Choose a conversation or start a new one using a username.</p>
            <button className="primary-button" onClick={() => setPanel('new')}><Plus size={17} /> New conversation</button>
            <p className="privacy-note">Messages are not end-to-end encrypted.</p>
          </div>
        )}
      </main>
      {panel && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setPanel(null) }}>
        <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <button className="icon-button modal-close" aria-label="Close" onClick={() => setPanel(null)}><X size={20} /></button>
          {panel === 'profile' && currentProfile && <ProfileForm profile={currentProfile} shareOnline={shareOnline} onlineSettingBusy={onlineSettingBusy}
            onOnlineChange={(enabled) => { void changeOnlineSharing(enabled) }} onDone={() => { setPanel(null); void loadOverview() }} />}
          {panel === 'new' && <NewConversation userId={userId} onDone={(id) => { setPanel(null); setShowArchived(false); void loadOverview().then(() => setSelected(id)) }} />}
          {panel === 'members' && currentConversation && <GroupMembers conversation={currentConversation} members={members.filter((m) => m.conversation_id === selected)} profiles={profiles} userId={userId} shareOnline={shareOnline} onlineStatuses={onlineStatuses} onOpenProfile={(id) => openPersonProfile(id, true)} onDone={() => { setPanel(null); setSelected(null); void loadOverview() }} onChanged={() => { void loadOverview() }} />}
          {panel === 'person' && viewedProfileId && <PersonProfile userId={viewedProfileId} status={onlineStatusLabel(shareOnline, onlineStatuses, viewedProfileId)} onBack={profileFromMembers ? () => setPanel('members') : undefined} />}
        </section>
      </div>}
    </div>
  )
}

function MessageImage({ path, onError }: { path: string; onError: (message: string) => void }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const refresh = useRef<() => void>(() => {})
  useEffect(() => {
    let reported = false
    setUrl('')
    setFailed(false)
    const watcher = watchSignedImageUrl(
      async () => {
        const { data, error } = await client.storage.from('chat-images').createSignedUrl(path, 3600)
        if (error) throw error
        return data.signedUrl
      },
      (signedUrl) => { reported = false; setUrl(signedUrl); setFailed(false) },
      (error) => {
        setUrl('')
        setFailed(true)
        if (!reported) onError(`Image could not be loaded: ${messageOf(error)}`)
        reported = true
      },
    )
    refresh.current = watcher.refreshNow
    const refreshVisible = () => { if (document.visibilityState === 'visible') watcher.refreshIfDue() }
    document.addEventListener('visibilitychange', refreshVisible)
    window.addEventListener('focus', refreshVisible)
    return () => {
      watcher.stop()
      document.removeEventListener('visibilitychange', refreshVisible)
      window.removeEventListener('focus', refreshVisible)
    }
  }, [path, onError])
  if (url) return <a href={url} target="_blank" rel="noreferrer"><img className="message-image" src={url} alt="Shared attachment" onError={() => { setUrl(''); setFailed(true); onError('Image could not be displayed. Try loading it again.') }} /></a>
  if (failed) return <button className="text-button image-retry" type="button" onClick={() => refresh.current()}>Retry loading image</button>
  return <span className="muted">Loading image…</span>
}

function PersonProfile({ userId, status, onBack }: { userId: string; status: string; onBack?: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setProfile(null); setLoading(true); setError('')
    void (async () => {
      try {
        const { data, error: profileError } = await client.from('profiles')
          .select('id, username, display_name, bio').eq('id', userId).maybeSingle()
        if (profileError) throw profileError
        if (active) setProfile(data)
      } catch (profileError) {
        if (active) setError(`Could not load profile: ${messageOf(profileError)}`)
      } finally { if (active) setLoading(false) }
    })()
    return () => { active = false }
  }, [userId])
  return <>
    {onBack && <button type="button" className="profile-back" onClick={onBack}><ArrowLeft size={17} /> Back to members</button>}
    {loading ? <><h2 id="modal-title">Profile</h2><p className="muted">Loading profile…</p></>
      : error ? <><h2 id="modal-title">Profile unavailable</h2><p className="form-error" role="alert">{error}</p></>
      : !profile ? <><h2 id="modal-title">Profile unavailable</h2><p className="muted">This profile is no longer available.</p></>
      : <div className="person-profile">
      <span className="avatar person-avatar" aria-hidden="true">{initials(profile.display_name)}</span>
      <p className="eyebrow-text">PROFILE</p>
      <h2 id="modal-title">{profile.display_name}</h2>
      <p className="person-status">{status}</p>
      <dl className="profile-details">
        <div><dt>Username</dt><dd>@{profile.username}</dd></div>
        <div><dt>Bio</dt><dd>{profile.bio.trim() || 'No bio yet.'}</dd></div>
      </dl>
    </div>}
  </>
}

function ProfileForm({ profile, shareOnline, onlineSettingBusy, onOnlineChange, onDone }: {
  profile: Profile
  shareOnline: boolean | null
  onlineSettingBusy: boolean
  onOnlineChange: (enabled: boolean) => void
  onDone: () => void
}) {
  const [name, setName] = useState(profile.display_name)
  const [username, setUsername] = useState(profile.username)
  const [bio, setBio] = useState(profile.bio)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    const { error: updateError } = await client.from('profiles').update({ display_name: name.trim(), username: username.trim().toLowerCase(), bio: bio.trim() }).eq('id', profile.id)
    setBusy(false)
    if (updateError) setError(updateError.message)
    else onDone()
  }
  return <><p className="eyebrow-text">YOUR ACCOUNT</p><h2 id="modal-title">Edit profile</h2><p className="muted">Share your username so people can start a conversation with you.</p>
    <form className="form-stack" onSubmit={(e) => { void save(e) }}>
      <label>Display name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
      <label>Username<input value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={40} pattern="[a-z0-9_]+" title="Lowercase letters, numbers, and underscores only" /></label>
      <label>Bio<textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={240} rows={3} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
    </form>
    <div className="online-setting">
      <label className="online-setting-label"><input type="checkbox" checked={shareOnline === true}
        disabled={onlineSettingBusy || shareOnline === null} onChange={(event) => onOnlineChange(event.target.checked)} />
        <strong>Show my online status</strong></label>
      <p className="muted">When off, you also cannot see other people’s online status. Read receipts are separate.</p>
      {shareOnline === null && <p className="muted">Online status settings are unavailable. Try again when connected.</p>}
    </div>
    <DeleteAccount username={profile.username} /></>
}

function DeleteAccount({ username }: { username: string }) {
  const [open, setOpen] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function remove(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const { error: functionError } = await client.functions.invoke('delete-account', { method: 'POST' })
      if (functionError) throw functionError
      await client.auth.signOut({ scope: 'local' })
    } catch {
      setError('Your account could not be deleted. Nothing was removed if this message appears; please try again.')
      setBusy(false)
    }
  }
  if (!open) return <button type="button" className="danger-button" onClick={() => setOpen(true)}>Delete my account…</button>
  return <form className="form-stack danger-zone" onSubmit={(e) => { void remove(e) }}>
    <p className="muted">This permanently deletes your profile, your messages and images, and every private chat you are in. In groups you belong to, other members keep the chat. This cannot be undone.</p>
    <label>Type <strong>{username}</strong> to confirm<input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="off" /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="primary-button danger-confirm" disabled={busy || confirmation !== username}>{busy ? 'Deleting…' : 'Delete everything'}</button>
  </form>
}

async function lookupUsernames(input: string, userId: string): Promise<string[]> {
  const names = [...new Set(input.split(',').map((name) => name.trim().toLowerCase().replace(/^@/, '')).filter(Boolean))]
  if (!names.length) throw new Error('Enter at least one username.')
  const { data, error } = await client.from('profiles').select('id, username').in('username', names)
  if (error) throw error
  if (data.length !== names.length) throw new Error('One or more usernames were not found.')
  if (data.some((profile) => profile.id === userId)) throw new Error('Choose other members, not yourself.')
  return data.map((profile) => profile.id)
}

function NewConversation({ userId, onDone }: { userId: string; onDone: (id: string) => void }) {
  const [group, setGroup] = useState(false)
  const [names, setNames] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function create(event: FormEvent) {
    event.preventDefault(); setError(''); setBusy(true)
    try {
      const ids = await lookupUsernames(names, userId)
      if (!group && ids.length !== 1) throw new Error('A private conversation needs exactly one other person.')
      const { data, error: createError } = await client.rpc('create_conversation', { p_members: ids, p_name: group ? title.trim() : null })
      if (createError) throw createError
      onDone(data as string)
    } catch (createError) { setError(messageOf(createError)) }
    finally { setBusy(false) }
  }
  return <><p className="eyebrow-text">START SOMETHING GOOD</p><h2 id="modal-title">New conversation</h2><p className="muted">Ask people for their usernames to connect.</p>
    <form className="form-stack" onSubmit={(e) => { void create(e) }}>
      <label className="checkbox-label"><input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} /> Create a group</label>
      {group && <label>Group name<input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} /></label>}
      <label>{group ? 'Usernames (comma separated)' : 'Username'}<input value={names} onChange={(e) => setNames(e.target.value)} required placeholder={group ? '@alex, sam' : '@alex or alex'} aria-describedby="new-username-hint" /><span id="new-username-hint" className="field-hint">Enter a username with or without @. {group && 'Separate usernames with commas.'}</span></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button" disabled={busy}>{busy ? 'Creating…' : 'Start conversation'}</button>
    </form></>
}

function GroupMembers({ conversation, members, profiles, userId, shareOnline, onlineStatuses, onOpenProfile, onDone, onChanged }: { conversation: Conversation; members: Member[]; profiles: Profile[]; userId: string; shareOnline: boolean | null; onlineStatuses: OnlineStatus[] | null; onOpenProfile: (id: string) => void; onDone: () => void; onChanged: () => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const admin = members.some((m) => m.user_id === userId && m.role === 'admin')
  async function add(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const ids = await lookupUsernames(name, userId)
      if (ids.length !== 1) throw new Error('Add one member at a time.')
      const { error: addError } = await client.rpc('add_group_member', { p_conversation: conversation.id, p_user: ids[0] })
      if (addError) throw addError
      setName(''); onChanged()
    } catch (addError) { setError(messageOf(addError)) }
    finally { setBusy(false) }
  }
  async function leave() {
    if (!window.confirm('Leave this group?')) return
    setBusy(true)
    const { error: leaveError } = await client.rpc('leave_group', { p_conversation: conversation.id })
    setBusy(false)
    if (leaveError) setError(leaveError.message)
    else onDone()
  }
  return <><p className="eyebrow-text">GROUP DETAILS</p><h2 id="modal-title">{conversation.name}</h2>
    <ul className="member-list">{members.map((member) => {
      const profile = profiles.find((p) => p.id === member.user_id)
      const details = <>{profile?.display_name || 'Member'} {profile && <small>@{profile.username}</small>}{member.user_id !== userId && <small className="member-online-status">{onlineStatusLabel(shareOnline, onlineStatuses, member.user_id)}</small>}</>
      return <li key={member.user_id}>{profile && member.user_id !== userId ? <button type="button" className="member-profile-button" onClick={() => onOpenProfile(profile.id)} aria-label={`View ${profile.display_name}'s profile`}>{details}</button> : <span>{details}</span>}<small>{member.role}</small></li>
    })}</ul>
    {admin && <form className="form-stack" onSubmit={(e) => { void add(e) }}><label>Add member by username<input value={name} onChange={(e) => setName(e.target.value)} required placeholder="@alex or alex" aria-describedby="member-username-hint" /><span id="member-username-hint" className="field-hint">Enter a username with or without @.</span></label><button className="primary-button" disabled={busy}>Add member</button></form>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="danger-button" disabled={busy} onClick={() => { void leave() }}>Leave group</button>
  </>
}
