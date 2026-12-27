// Small shared pieces for the OS pages. Server-safe (no hooks).
import { env } from '@/lib/env'

export function tz(): string {
  return env('OWNER_TZ') ?? 'America/Denver'
}

export function fmtWhen(iso: string | null | undefined, withTime = true): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', withTime ? { timeZone: tz(), month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } : { timeZone: tz(), month: 'short', day: 'numeric', year: 'numeric' })
}

export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–'
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(n)
}

export function fmtDelta(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return ''
  if (n === 0) return '±0'
  return `${n > 0 ? '+' : '−'}${fmtNum(Math.abs(n))}`
}

export function pct(part: number, whole: number): string {
  if (!whole) return '–'
  return `${Math.round((part / whole) * 1000) / 10}%`
}

const PILL: Record<string, string> = {
  sent: 'ok',
  delivered: 'ok',
  active: 'ok',
  completed: 'info',
  scheduled: 'info',
  queued: 'info',
  draft: '',
  paused: 'warn',
  held: 'warn',
  delayed: 'warn',
  failed: 'bad',
  refused: 'bad',
  bounced: 'bad',
  complained: 'bad',
  cancelled: '',
  stopped: '',
  archived: '',
  suppressed: 'bad',
}

export function Pill({ status, label }: { status: string | null | undefined; label?: string }) {
  const s = status ?? ''
  return <span className={`pill ${PILL[s] ?? ''}`}>{label ?? s}</span>
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" />
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 26}`).join(' ')
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="#c9a86a" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** Reads ?ok= / ?error= / ?warn= from a page's searchParams and shows one line. */
export function Notice({ sp }: { sp: { ok?: string; error?: string; warn?: string } }) {
  if (sp.error) return <div className="notice bad">{sp.error}</div>
  if (sp.warn) return <div className="notice warn">{sp.warn}</div>
  if (sp.ok) return <div className="notice">{sp.ok}</div>
  return null
}
