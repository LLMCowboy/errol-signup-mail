import Link from 'next/link'
import { offerList } from '@/config/offers'
import { importCsvAction } from '@/app/os/actions'
import { Notice } from '@/app/os/ui'

export const dynamic = 'force-dynamic'

export default async function Import({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams
  const offers = offerList()
  return (
    <>
      <div className="topbar">
        <h1>Import a CSV</h1>
        <Link className="btn ghost small" href="/os/contacts">Back to contacts</Link>
      </div>
      <Notice sp={sp} />
      <div className="panel">
        <p>
          A CSV with a header row that has an <code>email</code> column. A <code>name</code> column, or <code>first name</code> and <code>last name</code> columns, are used when present. Everyone lands as a contact; with an offer chosen they also count as a sign-up for it (no welcome is sent). A tag lets you find exactly these people later, for a sequence or a broadcast.
        </p>
        <p className="muted">Nothing is sent by an import. Up to 5 MB per file; the same person twice is merged, never duplicated.</p>
        <form action={importCsvAction} encType="multipart/form-data">
          <label htmlFor="file">File</label>
          <input type="file" id="file" name="file" accept=".csv,text/csv" required />
          <div className="grid2">
            <div>
              <label htmlFor="offer">Count as a sign-up for</label>
              <select id="offer" name="offer" defaultValue="">
                <option value="">nothing, just contacts</option>
                {offers.map((o) => <option key={o.slug} value={o.slug}>{o.title}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="tag">Tag everyone with</label>
              <input type="text" id="tag" name="tag" placeholder="never-received" style={{ width: '100%' }} />
            </div>
          </div>
          <label htmlFor="source">Where this list came from</label>
          <input type="text" id="source" name="source" placeholder="gmass-export" style={{ width: '100%' }} />
          <div className="actions" style={{ marginTop: 16 }}>
            <button type="submit">Import</button>
          </div>
        </form>
      </div>
    </>
  )
}
