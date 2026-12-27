# Contacts: how to work the list

A contact is anyone who gave Errol an email: through a sign-up page, a
ManyChat flow, an import, or by hand. A sign-up is a contact's interest in one
offer. Tags are free words on a contact (and on a sign-up) that let you find a
group later.

## Common tasks

Find someone

    node scripts/os.mjs contacts search --q jane
    node scripts/os.mjs contacts get --email jane@example.com

The detail (`contacts get`) returns the contact, their sign-ups, every send
with its delivery status, notes, enrolments and any suppression. Read it
before answering "did she get the email?": the `sends` list says so.

Add a person Errol met in the DMs

    node scripts/os.mjs contacts create --email jane@example.com --name "Jane Doe" --tags dm,warm --about "asked about the Kybalion club on 27 Dec"

That records only. To send her the book-club welcome as a real sign-up:

    node scripts/os.mjs signup --offer book-club --email jane@example.com --name "Jane Doe" --tags dm

(`signup` is the same thing the public form does: sign-up row, welcome now,
reminder scheduled.)

Leave a note after a conversation

    node scripts/os.mjs contacts note --id <uuid> --body "Replied on IG. Wants the audiobook link. Follow up after the first meeting."

Tag and untag

    node scripts/os.mjs contacts tag --id <uuid> --add warm --remove cold
    node scripts/os.mjs contacts tags           # every tag in use, with counts

Import a list without sending anything

    node scripts/os.mjs contacts import ...     # or, simpler, from a CSV:
    npm run import -- data/list.csv --offer book-club --source gmass --tag never-received

Stop mail to someone who asked by DM

    node scripts/os.mjs suppress --email jane@example.com --reason "asked by DM 27 Dec"

Who signed up this week

    node scripts/os.mjs stats        # signups_per_offer is all time; for the week, use the dashboard or:
    node scripts/os.mjs contacts search --limit 50   # newest first; read created_at

## Reading a contact's status

- No suppression: can receive mail.
- `unsubscribe_link`: they clicked unsubscribe. Final, unless they sign up again themselves (a fresh sign-up lifts it).
- `resend_bounce`: the address did not accept mail. Usually a typo. Errol can remove it in the OS if he knows the right address; you cannot.
- `resend_complaint`: they marked it spam. Never contact again.
- `manual`: Errol or you suppressed them on request.

## In the OS

Contacts page: search box, tag filter, add-a-person form, import link. Each
person's page: details and tags, notes with delete, send any template now,
enrol in a sequence, mail on/off, and the full timeline of sign-ups,
sequences and emails with open and click marks.
