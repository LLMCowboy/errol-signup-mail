import Link from 'next/link'
import { notFound } from 'next/navigation'
import { offerList } from '@/config/offers'
import { isTemplateName, renderParts, resolveTemplate, unresolvedTokens } from '@/lib/email/template'
import { buildVars } from '@/lib/email/vars'
import { testRecipients } from '@/lib/env'
import { site } from '@/config/site'
import { saveTemplateAction, sendTestAction } from '@/app/os/actions'
import { Notice, Pill, fmtWhen } from '@/app/os/ui'

export const dynamic = 'force-dynamic'

const TOKENS = ['greeting', 'first_name', 'name', 'email', 'offer_title', 'starts_on', 'site_name', 'site_url', 'sender_name', 'reply_to', 'unsubscribe_url', 'postal_address', 'sequence_name']

export default async function Template({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ ok?: string; error?: string; offer?: string }> }) {
  const { key } = await params
  const sp = await searchParams
  if (!isTemplateName(key)) notFound()
  const t = await resolveTemplate(key)
  const offers = offerList()
  const previewOffer = offers.find((o) => o.slug === sp.offer) ?? offers.find((o) => key.startsWith(o.slug)) ?? null
  const sampleTo = [...testRecipients()][0] || site.replyTo() || 'reader@example.com'
  const vars = buildVars({ email: sampleTo, name: 'Errol', offer: previewOffer, extra: { sequence_name: 'Sample sequence' } })
  const offerKeys = previewOffer ? Object.keys(previewOffer.vars) : []
  const rendered = t ? await renderParts(t, vars).catch(() => null) : null
  const unresolved = rendered ? unresolvedTokens(`${rendered.subject}\n${rendered.text}`) : []

  return (
    <>
      <div className="topbar">
        <h1>{key} {t ? <Pill status={t.source === 'db' ? 'active' : 'draft'} label={t.source === 'db' ? `database${t.updated_at ? ` · ${fmtWhen(t.updated_at)}` : ''}` : 'from file'} /> : <Pill status="draft" label="new" />}</h1>
        <Link className="btn ghost small" href="/os/email">All email</Link>
      </div>
      <Notice sp={sp} />
      {unresolved.length > 0 && <div className="notice warn">Unresolved tokens in the preview: {unresolved.map((u) => `{{${u}}}`).join(' ')}. Either fix the spelling or give the preview an offer that defines them.</div>}

      <div className="grid2">
        <div className="panel">
          <h2>Text</h2>
          <form action={saveTemplateAction}>
            <input type="hidden" name="key" value={key} />
            <label htmlFor="subject">Subject</label>
            <input type="text" id="subject" name="subject" defaultValue={t?.subject ?? ''} required style={{ width: '100%' }} />
            <label htmlFor="preheader">Preview line (shown after the subject in most inboxes)</label>
            <input type="text" id="preheader" name="preheader" defaultValue={t?.preheader ?? ''} style={{ width: '100%' }} />
            <label htmlFor="body">Body (markdown)</label>
            <textarea id="body" name="body" className="code" defaultValue={t?.body ?? '{{greeting}}\n\n'} required />
            <div className="actions" style={{ marginTop: 10 }}>
              <button type="submit">Save</button>
            </div>
          </form>
          <h3>Tokens</h3>
          <p className="muted">
            {TOKENS.map((x) => <code key={x} style={{ marginRight: 6 }}>{`{{${x}}}`}</code>)}
            {offerKeys.length > 0 && <> and, for {previewOffer?.title}: {offerKeys.map((x) => <code key={x} style={{ marginRight: 6 }}>{`{{${x}}}`}</code>)}</>}
          </p>
          <p className="muted">The footer (postal address, why they got this, unsubscribe) is added automatically. Do not write a second one.</p>
        </div>

        <div className="panel">
          <h2>Preview</h2>
          <form method="get" action={`/os/email/templates/${key}`} className="inline" style={{ marginBottom: 10 }}>
            <div>
              <label htmlFor="offer">Preview as</label>
              <select id="offer" name="offer" defaultValue={previewOffer?.slug ?? ''}>
                <option value="">no offer</option>
                {offers.map((o) => <option key={o.slug} value={o.slug}>{o.title}</option>)}
              </select>
            </div>
            <button type="submit" className="ghost">Refresh</button>
          </form>
          {rendered ? (
            <>
              <div className="kv" style={{ marginBottom: 10 }}>
                <div className="k">Subject</div><div>{rendered.subject}</div>
                {rendered.preheader && <><div className="k">Preview line</div><div className="muted">{rendered.preheader}</div></>}
              </div>
              <iframe className="preview" title="preview" sandbox="" srcDoc={rendered.html} />
            </>
          ) : (
            <p className="muted">Save the template to see the preview.</p>
          )}
          {t && (
            <form action={sendTestAction} className="inline" style={{ marginTop: 12 }}>
              <input type="hidden" name="template" value={key} />
              <input type="hidden" name="back" value={`/os/email/templates/${key}${previewOffer ? `?offer=${previewOffer.slug}` : ''}`} />
              <div style={{ minWidth: 260 }}><label htmlFor="to">Send a test to</label><input type="email" id="to" name="to" defaultValue={sampleTo} /></div>
              <button type="submit" className="ghost">Send test</button>
            </form>
          )}
        </div>
      </div>
    </>
  )
}
