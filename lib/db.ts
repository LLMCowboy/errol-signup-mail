// One Supabase client, service role, server side only.
//
// Row Level Security is ON for every table and there are no policies, so the
// anon key can read nothing. The service role bypasses RLS, which is why it
// must never reach a browser: it is only ever read here, on the server.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env, requireEnv } from '@/lib/env'

let client: SupabaseClient | null = null

export function dbConfigured(): boolean {
  return !!env('SUPABASE_URL') && !!env('SUPABASE_SERVICE_ROLE_KEY')
}

export function db(): SupabaseClient {
  if (!client) {
    client = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }
  return client
}

export type ContactRow = {
  id: string
  email: string
  name: string | null
  first_name: string | null
  source: string | null
  ig_username: string | null
  tags: string[]
  about: string | null
  created_at: string
  updated_at?: string
}

export type ContactNoteRow = {
  id: string
  contact_id: string
  body: string
  author: string
  created_at: string
}

export type SignupRow = {
  id: string
  contact_id: string
  offer: string
  source: string | null
  note: string | null
  tags: string[] | null
  created_at: string
}

export type SendStatus =
  | 'queued'     // waiting for the daily dispatcher (follow-up more than 30 days out, or a sequence step not yet due)
  | 'held'       // the send gate is closed; released by /api/admin/release
  | 'scheduled'  // handed to Resend with a future scheduled_at
  | 'sent'       // handed to Resend for immediate delivery
  | 'failed'     // Resend refused or errored; retried by the dispatcher
  | 'refused'    // we declined: suppressed address, missing postal address
  | 'cancelled'  // a scheduled send cancelled after an unsubscribe or bounce

export type SendKind = 'welcome' | 'follow_up' | 'broadcast' | 'test' | 'sequence'

export type SendRow = {
  id: string
  email: string
  contact_id: string | null
  signup_id: string | null
  offer: string | null
  template: string
  kind: SendKind
  campaign: string | null
  idempotency_key: string
  status: SendStatus
  delivery_status: string | null
  due_at: string | null
  provider_id: string | null
  subject: string | null
  error: string | null
  vars: Record<string, string> | null
  attempts: number
  sequence_id: string | null
  enrollment_id: string | null
  step_number: number | null
  opened_at: string | null
  clicked_at: string | null
  sent_at: string | null
  created_at: string
}

export type TemplateRow = {
  key: string
  subject: string
  preheader: string | null
  body_md: string
  updated_by: string | null
  created_at: string
  updated_at: string
}

export type SequenceStatus = 'draft' | 'active' | 'paused' | 'archived'

export type SequenceRow = {
  id: string
  key: string
  name: string
  description: string | null
  status: SequenceStatus
  created_at: string
  updated_at: string
}

export type SequenceStepRow = {
  id: string
  sequence_id: string
  step_number: number
  template: string
  delay_days: number
}

export type EnrollmentRow = {
  id: string
  sequence_id: string
  contact_id: string
  status: 'active' | 'completed' | 'stopped'
  stopped_reason: string | null
  started_at: string
  completed_at: string | null
}

export type MetricRow = {
  id: number
  day: string
  platform: string
  metric: string
  value: number
  source: string
  note: string | null
  created_at: string
}

/** Throw a readable error for a PostgREST failure. */
export function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`)
  if (r.data === null) throw new Error(`${what}: no data`)
  return r.data
}
