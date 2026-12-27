import Link from 'next/link'
import { allTags, listContacts } from '@/lib/os/contacts'
import { createContactAction } from '@/app/os/actions'
import { Notice, Pill, fmtWhen } from '@/app/os/ui'

export const dynamic = 'force-dynamic'

const PAGE = 50

export default async function Contacts({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string; page?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams
  const page = Math.max(Number(sp.page) || 1, 1)
  const [{ items, total }, tags] = await Promise.all([listContacts({ q: sp.q, tag: sp.tag, limit: PAGE, offset: (page - 1) * PAGE }), allTags()])
  const pages = Math.max(Math.ceil(total / PAGE), 1)
  const link = (p: number) => `/os/contacts?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.tag ? { tag: sp.tag } : {}), page: String(p) }).toString()}`

  return (
    <>
      <div className="topbar">
        <h1>Contacts <span className="sub">{total}</span></h1>
        <div className="actions">
          <Link className="btn ghost small" href="/os/contacts/import">Import a CSV</Link>
        </div>
      </div>
      <Notice sp={sp} />

      <div className="panel">
        <form method="get" action="/os/contacts" className="inline">
          <div>
            <label htmlFor="q">Search</label>
            <input type="text" id="q" name="q" defaultValue={sp.q ?? ''} placeholder="name, email or @handle" />
          </div>
          <div>
            <label htmlFor="tag">Tag</label>
            <select id="tag" name="tag" defaultValue={sp.tag ?? ''}>
              <option value="">any</option>
              {tags.map((t) => (
                <option key={t.tag} value={t.tag}>{t.tag} ({t.n})</option>
              ))}
            </select>
          </div>
          <button type="submit" className="ghost">Filter</button>
          {(sp.q || sp.tag) && <Link className="btn ghost" href="/os/contacts">Clear</Link>}
        </form>
      </div>

      <div className="panel">
        {items.length === 0 ? (
          <p className="muted">No contacts match.</p>
        ) : (
          <table className="data">
            <thead>
              <tr><th>Person</th><th>Signed up for</th><th>Tags</th><th>Status</th><th>Added</th></tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td className="wrapcell"><Link href={`/os/contacts/${c.id}`}>{c.name || c.email}</Link>{c.name ? <div className="muted">{c.email}</div> : null}{c.ig_username ? <div className="muted">@{c.ig_username}</div> : null}</td>
                  <td>{c.offers.length ? Array.from(new Set(c.offers)).join(', ') : <span className="muted">–</span>}</td>
                  <td>{(c.tags ?? []).map((t) => <span className="tag" key={t}>{t}</span>)}</td>
                  <td>{c.suppressed ? <Pill status="suppressed" label={c.suppressed === 'unsubscribe_link' ? 'unsubscribed' : c.suppressed.replace('resend_', '')} /> : <Pill status="active" label="ok" />}</td>
                  <td>{fmtWhen(c.created_at, false)}<div className="muted">{c.source}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {pages > 1 && (
          <p className="muted" style={{ marginTop: 12 }}>
            Page {page} of {pages}. {page > 1 && <Link href={link(page - 1)}>Previous</Link>} {page < pages && <Link href={link(page + 1)}>Next</Link>}
          </p>
        )}
      </div>

      <div className="panel">
        <h2>Add a person</h2>
        <p className="muted">Recorded only. Nothing is sent. To send the welcome, open the person afterwards and use "Send a template".</p>
        <form action={createContactAction} className="inline">
          <div><label htmlFor="email">Email</label><input type="email" id="email" name="email" required /></div>
          <div><label htmlFor="name">Name</label><input type="text" id="name" name="name" /></div>
          <div><label htmlFor="tags">Tags (comma separated)</label><input type="text" id="tags" name="tags" placeholder="dm, warm" /></div>
          <div style={{ minWidth: 260 }}><label htmlFor="about">About</label><input type="text" id="about" name="about" placeholder="how you met, what they asked" /></div>
          <button type="submit">Add</button>
        </form>
      </div>
    </>
  )
}
