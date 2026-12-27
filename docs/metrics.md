# Metrics: followers, subscribers, list size

One number per platform, metric and day. Entered by hand on the Metrics page,
logged by you, or pulled by a connector. The point is the line over time, not
any single number.

## Logging by hand (you, from what Errol tells you)

    node scripts/os.mjs metrics log --platform instagram --metric followers --value 104200
    node scripts/os.mjs metrics log --platform youtube --metric subscribers --value 640 --day 2026-12-26
    node scripts/os.mjs metrics log --platform podcast --metric downloads --value 1850 --note "after episode 4"
    node scripts/os.mjs metrics latest
    node scripts/os.mjs metrics series --platform instagram --metric followers --days 90

Presets (shown first on the page): instagram followers and posts, youtube
subscribers and views, substack subscribers, podcast downloads, tiktok
followers, email contacts (automatic). Any other platform/metric pair is fine;
keep the spelling stable (`instagram`, not `IG` one day and `Instagram` the
next; the app lowercases and slugs, but `ig` and `instagram` stay two things).

Logging the same day and metric twice replaces the value.

## Automatic

- **Email list size** (`email/contacts`): logged every day by the cron. Nothing to set up.
- **YouTube**: a Data API v3 key and the channel id.
  1. console.cloud.google.com, a project, APIs & Services, Enable "YouTube Data API v3", Credentials, Create API key. Restrict it to that API.
  2. The channel id is the `UC...` string in the channel's Advanced settings, or from the channel URL.
  3. Vercel: `YOUTUBE_API_KEY`, `YOUTUBE_CHANNEL_ID`; redeploy. The daily run and "Pull now" then log subscribers, views and video count.
- **Instagram**: possible only for a creator or business account linked to a Facebook Page, through a Meta app and a long-lived access token (Instagram Graph API, `GET /{ig-user-id}?fields=followers_count,media_count`). It is an afternoon of Meta developer setup and the token expires every 60 days unless refreshed. Offer it once; if Errol would rather type the number weekly, that is a fine answer. Settings: `IG_USER_ID`, `IG_ACCESS_TOKEN`.
- **Substack, podcast hosts, TikTok**: no simple read API; type them in.

    node scripts/os.mjs metrics pull     # run the connectors now and see the report

## Reading them

The Metrics page shows each metric's latest value, the change over 7 and 30
days, and a 90-day sparkline. The dashboard shows the first four that have a
value. When Errol asks "how is Instagram doing", answer with the latest value,
the 7-day and 30-day change, and the date of the last entry; if the last entry
is old, say so and offer to log today's.
