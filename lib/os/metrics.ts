// Social and list metrics: one number per platform, metric and day. Entered
// by hand on the Metrics page, logged by Claude through the admin API, or
// pulled by a connector when the keys exist (YouTube, Instagram). The email
// list size is logged by the daily cron on its own.
import { db, must, type MetricRow } from '@/lib/db'
import { env } from '@/lib/env'
import { slug } from '@/lib/util'

export type Preset = { platform: string; metric: string; label: string; auto?: string }

export const PRESETS: Preset[] = [
  { platform: 'instagram', metric: 'followers', label: 'Instagram followers', auto: 'IG_USER_ID + IG_ACCESS_TOKEN' },
  { platform: 'instagram', metric: 'posts', label: 'Instagram posts' },
  { platform: 'youtube', metric: 'subscribers', label: 'YouTube subscribers', auto: 'YOUTUBE_API_KEY + YOUTUBE_CHANNEL_ID' },
  { platform: 'youtube', metric: 'views', label: 'YouTube total views', auto: 'YOUTUBE_API_KEY + YOUTUBE_CHANNEL_ID' },
  { platform: 'substack', metric: 'subscribers', label: 'Substack subscribers' },
  { platform: 'podcast', metric: 'downloads', label: 'Podcast downloads (total)' },
  { platform: 'tiktok', metric: 'followers', label: 'TikTok followers' },
  { platform: 'email', metric: 'contacts', label: 'Email list (reachable contacts)', auto: 'logged daily by the app' },
]

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export async function logMetric(i: { day?: string; platform: string; metric: string; value: number | string; source?: string; note?: string | null }): Promise<MetricRow> {
  const platform = slug(i.platform, '', 40)
  const metric = slug(i.metric, '', 40)
  const value = typeof i.value === 'number' ? i.value : Number(String(i.value).replace(/[,\s]/g, ''))
  if (!platform || !metric) throw new Error('platform and metric are required')
  if (!Number.isFinite(value)) throw new Error('value must be a number')
  const day = (i.day ?? todayIso()).slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('day must be YYYY-MM-DD')
  return must(
    await db()
      .from('metrics')
      .upsert({ day, platform, metric, value, source: i.source ?? 'manual', note: i.note?.trim().slice(0, 500) || null }, { onConflict: 'day,platform,metric' })
      .select('*')
      .single(),
    'metrics upsert',
  ) as MetricRow
}

export async function deleteMetric(id: number): Promise<void> {
  const r = await db().from('metrics').delete().eq('id', id)
  if (r.error) throw new Error(`metrics delete: ${r.error.message}`)
}

export async function series(platform: string, metric: string, days = 90): Promise<MetricRow[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
  return must(
    await db().from('metrics').select('*').eq('platform', slug(platform)).eq('metric', slug(metric)).gte('day', since).order('day', { ascending: true }),
    'metrics read',
  ) as MetricRow[]
}

export async function recentEntries(limit = 60): Promise<MetricRow[]> {
  return must(await db().from('metrics').select('*').order('day', { ascending: false }).order('created_at', { ascending: false }).limit(limit), 'metrics read') as MetricRow[]
}

export type Latest = { platform: string; metric: string; label: string; value: number | null; day: string | null; delta7: number | null; delta30: number | null; spark: number[]; auto?: string }

/** The latest value of every metric, with the change over 7 and 30 days and a 90-day sparkline. Presets first, then anything else logged. */
export async function latestAll(): Promise<Latest[]> {
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10)
  const rows = must(await db().from('metrics').select('*').gte('day', since).order('day', { ascending: true }), 'metrics read') as MetricRow[]
  const groups = new Map<string, MetricRow[]>()
  for (const r of rows) {
    const k = `${r.platform}/${r.metric}`
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  const keys = [...PRESETS.map((p) => `${p.platform}/${p.metric}`), ...[...groups.keys()].filter((k) => !PRESETS.some((p) => `${p.platform}/${p.metric}` === k))]
  const out: Latest[] = []
  for (const k of keys) {
    const [platform, metric] = k.split('/')
    const preset = PRESETS.find((p) => p.platform === platform && p.metric === metric)
    const g = groups.get(k) ?? []
    const last = g[g.length - 1]
    const at = (daysAgo: number): number | null => {
      if (!last) return null
      const target = new Date(new Date(`${last.day}T00:00:00Z`).getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10)
      const before = g.filter((r) => r.day <= target)
      return before.length ? Number(before[before.length - 1].value) : null
    }
    const v7 = at(7)
    const v30 = at(30)
    out.push({
      platform,
      metric,
      label: preset?.label ?? `${platform} ${metric}`,
      value: last ? Number(last.value) : null,
      day: last?.day ?? null,
      delta7: last && v7 !== null ? Number(last.value) - v7 : null,
      delta30: last && v30 !== null ? Number(last.value) - v30 : null,
      spark: g.slice(-90).map((r) => Number(r.value)),
      auto: preset?.auto,
    })
  }
  return out
}

/** Reachable list size: contacts not suppressed. */
export async function emailListSize(): Promise<number> {
  const c = await db().from('contacts').select('id', { count: 'exact', head: true })
  const s = await db().from('suppressions').select('email', { count: 'exact', head: true })
  return Math.max((c.count ?? 0) - (s.count ?? 0), 0)
}

export type ConnectorReport = Record<string, string>

/** Pull whatever the keys allow and log today's values. Never throws; reports per connector. */
export async function pullConnectors(): Promise<ConnectorReport> {
  const report: ConnectorReport = {}

  try {
    const n = await emailListSize()
    await logMetric({ platform: 'email', metric: 'contacts', value: n, source: 'system' })
    report.email = `contacts ${n}`
  } catch (err) {
    report.email = `error: ${err instanceof Error ? err.message : String(err)}`
  }

  const ytKey = env('YOUTUBE_API_KEY')
  const ytChannel = env('YOUTUBE_CHANNEL_ID')
  if (ytKey && ytChannel) {
    try {
      const res = await fetch(`https://www.googleapis.com/youtube/v3/channels?part=statistics&id=${encodeURIComponent(ytChannel)}&key=${encodeURIComponent(ytKey)}`)
      const j = (await res.json()) as { items?: Array<{ statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string } }>; error?: { message?: string } }
      const st = j.items?.[0]?.statistics
      if (!res.ok || !st) throw new Error(j.error?.message ?? `no statistics for channel ${ytChannel}`)
      if (st.subscriberCount) await logMetric({ platform: 'youtube', metric: 'subscribers', value: st.subscriberCount, source: 'api' })
      if (st.viewCount) await logMetric({ platform: 'youtube', metric: 'views', value: st.viewCount, source: 'api' })
      if (st.videoCount) await logMetric({ platform: 'youtube', metric: 'videos', value: st.videoCount, source: 'api' })
      report.youtube = `subscribers ${st.subscriberCount ?? '?'}, views ${st.viewCount ?? '?'}`
    } catch (err) {
      report.youtube = `error: ${err instanceof Error ? err.message : String(err)}`
    }
  } else report.youtube = 'not configured (YOUTUBE_API_KEY, YOUTUBE_CHANNEL_ID)'

  const igUser = env('IG_USER_ID')
  const igToken = env('IG_ACCESS_TOKEN')
  if (igUser && igToken) {
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(igUser)}?fields=followers_count,media_count&access_token=${encodeURIComponent(igToken)}`)
      const j = (await res.json()) as { followers_count?: number; media_count?: number; error?: { message?: string } }
      if (!res.ok || typeof j.followers_count !== 'number') throw new Error(j.error?.message ?? 'no followers_count in response')
      await logMetric({ platform: 'instagram', metric: 'followers', value: j.followers_count, source: 'api' })
      if (typeof j.media_count === 'number') await logMetric({ platform: 'instagram', metric: 'posts', value: j.media_count, source: 'api' })
      report.instagram = `followers ${j.followers_count}`
    } catch (err) {
      report.instagram = `error: ${err instanceof Error ? err.message : String(err)}`
    }
  } else report.instagram = 'not configured (IG_USER_ID, IG_ACCESS_TOKEN; needs a creator or business account)'

  return report
}
