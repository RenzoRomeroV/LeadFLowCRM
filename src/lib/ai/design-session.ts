/**
 * The AI designer's memory for one post: the brief, the whole chat and
 * the attached reference images. Saved on social_posts.design_session so
 * reopening the post (even days later) restores the conversation and the
 * designer continues from there. Pure: client and server.
 */
import { REFERENCE_ROLES, briefHasTexts, sanitizeBrief, type AdBrief, type AdReference, type ReferenceRole, MAX_REFERENCES } from './ad-brief'

export interface DesignTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface DesignSession {
  brief: AdBrief
  messages: DesignTurn[]
  references: AdReference[]
}

export const MAX_SESSION_MESSAGES = 60
const MAX_TURN_CHARS = 4000

/** Stored JSON → a valid session; null when it isn't one. Never throws. */
export function sanitizeDesignSession(raw: unknown): DesignSession | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const messages: DesignTurn[] = []
  if (Array.isArray(o.messages)) {
    for (const m of o.messages) {
      if (!m || typeof m !== 'object') continue
      const { role, content } = m as Record<string, unknown>
      if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' || !content.trim()) continue
      messages.push({ role, content: content.slice(0, MAX_TURN_CHARS) })
    }
  }
  const references: AdReference[] = []
  if (Array.isArray(o.references)) {
    for (const r of o.references) {
      if (references.length >= MAX_REFERENCES) break
      if (!r || typeof r !== 'object') continue
      const { path, role } = r as Record<string, unknown>
      if (typeof path !== 'string' || !path.startsWith('account-') || path.includes('..')) continue
      if (!REFERENCE_ROLES.includes(role as ReferenceRole)) continue
      references.push({ path, role: role as ReferenceRole })
    }
  }
  return { brief: sanitizeBrief(o.brief), messages: messages.slice(-MAX_SESSION_MESSAGES), references }
}

export function designSessionIsEmpty(s: DesignSession): boolean {
  return !s.messages.length && !s.references.length && !briefHasTexts(s.brief) && !s.brief.scene.trim()
}
