import { env } from '@/lib/env'
import { PRESETS, latestAll, recentEntries, todayIso } from '@/lib/os/metrics'
import { deleteMetricAction, logMetricAction, pullMetricsAction } from '@/app/os/actions'
import { Notice, Sparkline, fmtDelta, fmtNum } from '@/app/os/ui'

export const dynamic = 'force-dynamic'

export default async function Metrics({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams
  const [latest, recent] = await Promise.all([latestAll(), recentEntries(60)])
  const yt = !!env('YOUTUBE_API_KEY') && !!env('YOUTUBE_CHANNEL_ID')
  const ig = !!env('IG_USER_ID') && !!env('IG_ACCESS_TOKEN')

  return (
    <>
      <div className="topbar">
        <h1>Metrics</h1>
        <form action={pullMetricsAction}><button type="submit" className="ghost small">Pull now</button></form>
      </div>
      <Notice sp={sp} />

      <div className="cards">
        {latest.map((m) => (
          <div className="stat" key={`${m.platform}/${m.metric}`}>
            <div className="k">{m.label}</div>
            <div className="v">{m.value === null ? '–' : fmtNum(m.value)}</div>
            <div className={`d ${m.delta7 && m.delta7 > 0 ? 'up' : m.delta7 && m.delta7 < 0 ? 'down' : ''}`}>
              {m.value === null ? 'not logged yet' : `${m.delta7 !== null ? `${fmtDelta(m.delta7)} / 7d` : ''}${m.delta30 !== null ? ` · ${fmtDelta(m.delta30)} / 30d` : ''}${m.delta7 === null && m.delta30 === null ? `as of ${m.day}` : ''}`}
            </div>
            <Sparkline values={m.spark} />
          </div>
        ))}
      </div>

      <div className="grid2">
        <div className="panel">
          <h2>Log a number</h2>
          <p className="muted">Open the app, read the number, type it here. Once a day is plenty; once a week still draws a line. Same day and metric twice replaces the value.</p>
          <form action={logMetricAction}>
            <label htmlFor="preset">What</label>
            <select id="preset" name="preset" defaultValue="instagram/followers">
              {PRESETS.filter((p) => p.platform !== 'email').map((p) => <option key={`${p.platform}/${p.metric}`} value={`${p.platform}/${p.metric}`}>{p.label}</option>)}
              <option value="">something else (fill the two boxes below)</option>
            </select>
            <div className="grid2">
              <div><label htmlFor="platform">Platform (if other)</label><input type="text" id="platform" name="platform" placeholder="patreon" style={{ width: '100%' }} /></div>
              <div><label htmlFor="metric">Metric (if other)</label><input type="text" id="metric" name="metric" placeholder="members" style={{ width: '100%' }} /></div>
            </div>
            <div className="grid2">
              <div><label htmlFor="value">Value</label><input type="text" id="value" name="value" inputMode="numeric" required placeholder="103400" style={{ width: '100%' }} /></div>
              <div><label htmlFor="day">Day</label><input type="date" id="day" name="day" defaultValue={todayIso()} style={{ width: '100%' }} /></div>
            </div>
            <label htmlFor="note">Note (optional)</label>
            <input type="text" id="note" name="note" placeholder="after the Kybalion reel" style={{ width: '100%' }} />
            <div className="actions" style={{ marginTop: 10 }}><button type="submit">Log it</button></div>
          </form>
          <h3>Automatic pulls</h3>
          <ul className="muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Email list size: logged by the app every day.</li>
            <li>YouTube: {yt ? 'on (daily, and on "Pull now")' : 'off. Add YOUTUBE_API_KEY and YOUTUBE_CHANNEL_ID to turn it on; see docs/metrics.md.'}</li>
            <li>Instagram: {ig ? 'on (daily, and on "Pull now")' : 'off. Needs a creator or business account and a Meta token; see docs/metrics.md. Until then, type the number.'}</li>
          </ul>
        </div>

        <div className="panel">
          <h2>Recent entries</h2>
          {recent.length === 0 ? <p className="muted">Nothing logged yet.</p> : (
            <table className="data">
              <thead><tr><th>Day</th><th>What</th><th className="num">Value</th><th>Source</th><th></th></tr></thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td>{r.day}</td>
                    <td>{r.platform} {r.metric}{r.note ? <div className="muted">{r.note}</div> : null}</td>
                    <td className="num">{fmtNum(Number(r.value))}</td>
                    <td className="muted">{r.source}</td>
                    <td>
                      <form action={deleteMetricAction}>
                        <input type="hidden" name="id" value={r.id} />
                        <button type="submit" className="ghost small">delete</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  )
}
