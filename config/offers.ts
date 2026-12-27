// The offers people can sign up for. One entry here = one page at /join/<slug>,
// one welcome email, and whatever follow-ups are listed.
//
// Adding an offer: add an entry, write content/emails/<welcome>.md, deploy.
// Point a Linktree button (or an Instagram bio link) at /join/<slug>.
//
// Follow-ups are deliberately few. Each one is either `afterDays` (counted
// from the sign-up) or `daysBefore` (counted back from `startsOn`). A
// follow-up due within 30 days is handed to Resend at sign-up time with a
// scheduled_at, so it goes out even if this app is asleep; further out, the
// daily cron hands it over once it comes within 30 days. An unsubscribe
// cancels anything still scheduled.

export type Field = 'name' | 'email' | 'note'

export type FollowUp = {
  /** content/emails/<template>.md */
  template: string
  /** Days after sign-up. */
  afterDays?: number
  /** Days before offer.startsOn. Ignored when startsOn is not set. */
  daysBefore?: number
}

export type Offer = {
  slug: string
  title: string
  /** Big line on the form page. */
  headline: string
  /** One or two short paragraphs under it. Plain text; blank line = new paragraph. */
  blurb: string
  buttonText: string
  fields: Field[]
  noteLabel?: string
  notePlaceholder?: string
  /** YYYY-MM-DD. Used by daysBefore follow-ups and the {{starts_on}} token. */
  startsOn?: string
  welcome: string
  followUps: FollowUp[]
  /** Extra {{tokens}} available to this offer's emails. Fill the bracketed ones in. */
  vars: Record<string, string>
  /** Sentence on the thank-you page. */
  thanks: string
}

export const offers: Record<string, Offer> = {
  'book-club': {
    slug: 'book-club',
    title: 'The Esoteric Book Club',
    headline: 'The Esoteric Book Club',
    blurb:
      'We start in January with The Kybalion. One book at a time, read slowly, discussed together.\n\n' +
      'Put your email below and the details come to you straight away: when we meet, where, and how to get the book for free.',
    buttonText: 'Send me the details',
    fields: ['name', 'email'],
    // SET THIS: the first meeting date. Drives the reminder and {{starts_on}}.
    startsOn: '2027-01-15',
    welcome: 'book-club-welcome',
    followUps: [{ template: 'book-club-reminder', daysBefore: 2 }],
    vars: {
      book_title: 'The Kybalion',
      // The 1908 text is public domain. This copy is free to read online.
      book_link: 'https://sacred-texts.com/eso/kyb/index.htm',
      // SET THESE before going live.
      meeting_schedule: '[DAY AND TIME, e.g. Sundays at 6pm Mountain]',
      meeting_link: '[LINK TO WHERE WE MEET]',
    },
    thanks: 'The details are on their way to your inbox. If nothing arrives in a few minutes, check spam and drag it to your inbox so the next one lands.',
  },

  mentorship: {
    slug: 'mentorship',
    title: '1-on-1 Mentorship',
    headline: 'Work with me one-on-one',
    blurb:
      'A few people at a time. We meet, we talk about where you actually are, and we work from there.\n\n' +
      'Tell me a little about what you are working through. I read every one and reply myself.',
    buttonText: 'Send my inquiry',
    fields: ['name', 'email', 'note'],
    noteLabel: 'What are you working through?',
    notePlaceholder: 'A few lines is plenty.',
    welcome: 'mentorship-welcome',
    // No automatic follow-up. He replies in person. Add one here if that changes.
    followUps: [],
    vars: {
      // SET THIS: how long until he replies, in his words.
      reply_window: 'a few days',
    },
    thanks: 'Got it. A note confirming I have your inquiry is on its way, and I will write back myself.',
  },

  workshops: {
    slug: 'workshops',
    title: 'Classes and Workshops',
    headline: 'Classes and workshops',
    blurb:
      'Live classes are coming. Leave your email and you will hear first when a date is set, before it goes anywhere public.',
    buttonText: 'Keep me posted',
    fields: ['name', 'email'],
    welcome: 'workshops-welcome',
    followUps: [],
    vars: {},
    thanks: 'You are on the list. One confirmation is on its way, and the next email you get from me about this will have a date in it.',
  },
}

export function getOffer(slugIn: string): Offer | null {
  const o = offers[slugIn]
  return o ?? null
}

export function offerList(): Offer[] {
  return Object.values(offers)
}
