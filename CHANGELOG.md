# Changelog

Notable changes, newest first. The full history is in `git log`; this starts
where the product began taking payments.

## 2026-12-26 (later)

The news watch reads the papers of the business's own country.

**Changed**

- Every search went to the American edition of Google News, so a bakery in
  Lyon was shown American papers. A business's searches now go to the
  edition of the country on its record: France in French, Germany, Austria
  and Switzerland in German, Spain and Mexico in Spanish, Brazil and
  Portugal in Portuguese, Turkey, Russia, Japan, China, Taiwan and Hong
  Kong in their own languages, Egypt, the Emirates and Saudi Arabia in
  Arabic, and the United Kingdom, Ireland, Canada, Australia, India and
  Pakistan in their own English-language papers. India is asked in Hindi
  when the trade is typed in Hindi.
- Google publishes no Urdu edition, so a business in Pakistan gets
  Pakistan's English-language papers. A country with no edition, or no
  country at all, keeps the search it had. Italy and the Netherlands keep it
  too, although Google has editions for both: the tragedy check has no
  Italian or Dutch list, and a headline it cannot read would arrive with a
  "Draft a post" button.
- The panel says which papers were searched: "From Google News for France,
  in French."
- Growth Studio's latest news, the Telegram bot and the founder's own
  research search as before.

**Fixed**

- The tragedy check let fires through in most languages. Run on real
  headlines for the first time, searched for bad news on purpose, it passed
  "Feu dans une boulangerie", "Arde la panadería", "сгорела пекарня",
  "बेकरी में लगी आग", "餐厅爆燃致17死3伤" and their like: the lists held
  the dictionary's word for a fire and the papers use others. The words the
  papers used are in, in ten of the twelve languages, each fenced where it
  also means something ordinary (bread baked "au feu de bois", a "crème
  brûlée", a stew "a fuego lento", a "rebrand", Turkish "kazandı"). Of
  sixty headlines from a search for a bakery fire, the Spanish list let 11
  through before and none after, the French 10 and 1 (the one is not about
  a fire), the Hindi 26 and 3, the Turkish 5 and 2. It is still a word list
  and still misses: a car driven into a café with nobody named as hurt, for
  one.
- A German headline is now read as German because it came from a German
  edition, not because it happens to contain a word the check recognises.
  "Brand in Eisbergen" was let through, and "Restaurants, die am Heiligen
  Abend offen haben" was refused for an English "die".

## 2026-12-26

Leads in from a file, the tragedy check in every language Titan writes in,
and a plain count of the week on the Dashboard.

**Added**

- Import on the Leads Pipeline, beside the CSV button. It reads the file the
  CSV button writes and an ordinary sheet with a name column and an email,
  phone or note beside it (comma, semicolon or tab; first and last name in
  two columns is fine). Nothing is saved until you have seen the preview:
  how many rows are new, how many are already in your list, how many repeat
  inside the file, how many have no name, and which columns were not used.
- A row counts as already there when the name matches and the contact is the
  same, or the two share an email address or a phone number, however the
  number is spaced. Importing the same file twice adds nothing.
- A file over 200 KB or 500 rows, or with no name column, is refused whole
  with the reason. Imports are limited to ten an hour, and a file that adds
  nothing does not use one up. A cell the download wrote as text to stop a
  formula comes back as it was typed. Status, the date added and a drafted
  first message survive the round trip.
- "This week" on the subscriber's Dashboard: leads added, posts queued,
  orders logged and expenses logged in the last seven days. Each is a count
  of rows the account saved. A zero reads "nothing yet". There is no score,
  no trend and no estimate, and the demo account gets no counts.

**Changed**

- The check that stops a post being drafted on a headline about people
  being hurt now reads twelve languages, the ones Titan writes posts in:
  English, Urdu, Hindi, Arabic, Spanish, French, German, Chinese, Japanese,
  Turkish, Portuguese and Russian. It is a word list, not understanding: it
  catches the plain words for death, injury, fire, blast, attack and
  disaster, and ordinary trade headlines in each language are tested to pass.
- In the news list, such a headline is shown with "No post on this" in place
  of the draft button, and the line under it no longer suggests posting
  about it.

**Fixed**

- English "die" and "war" are German for "the" and "was", and German "Brand"
  and "Tote" are an English label and bag. Each pair is read only in the
  language the headline is written in.

## 2026-12-23 (later)

The two gaps left over, and what a new subscriber meets first.

**Added**

- News for each business, on the Clients tab, for subscribers as well as the
  founder: headlines that name the business, news from its city and news
  from its trade, from public feeds. A headline that only shares the
  business's name is labelled "Names the business", not called a mention,
  because another business can have the same name.
- "Draft a post" on a city or trade headline writes the business's own take
  on it and leaves it in the Next Post card for approval. The headline goes
  to the model fenced as somebody else's text, the business is kept out of
  the story, and nothing is drafted on a headline about people being hurt.
  There is no draft button on a name match.
- Getting started: a five-step card that ticks itself off from what the
  account really holds (a business, a lead, a queued post, a market scan, an
  order or expense) and leaves when all five are done.
- "Download my data" in the account panel: one file with everything held
  about the account. No password, no token, and nobody else's rows.
- A CSV button on the Leads Pipeline. A cell that starts like a formula is
  written as text, so a lead's name cannot run in a spreadsheet.

**Fixed**

- The founder's queued and published posts were lost when the server
  restarted. They are written down when queued and read back at start.
- News snapshots are kept across a restart and removed with their business.
- A post topic has a length limit.

## 2026-12-23

What the audit left unbuilt.

**Added**

- A plan now unlocks what its price list says, and nothing below it does:
  PDF reports and content in other languages from Student, around-the-clock
  monitoring and the lead finder from Individual, a client's own logo from
  Agency. A refused click says which plan has the feature and what it costs,
  and the account panel lists what the current plan includes.
- An Agency subscriber sets each client's logo themselves, from the Clients
  tab. The report fetches a logo through the same address check as every
  other address a customer types.
- Fix site: a subscriber connects their WordPress site from the Clients tab,
  reads each proposed change beside what is live now, and approves, applies
  or undoes it. The routes existed; there was no screen.
- Research on each lead in the CRM: audits the lead's own site and drafts a
  first message from what it found. Titan sends nothing.
- The Student plan asks for a school or university address at checkout.
- `/llms.txt`, written from the plan table.

**Fixed**

- Opening a checkout is rate limited.
- The automation secret is compared in constant time.
- An email sign-in tries the subscriber door first; it used to cost every
  subscriber a refused attempt at the owner's door.
- 3D scenes hold still, and the 3D opening is skipped, when the device asks
  for reduced motion.
- Nineteen inputs that had only a placeholder are named for screen readers.

## 2026-12-22

A full audit of the app, and what it found.

**Fixed**

- Two subscribers' leads could share an id, so the second replaced the first.
- A cancellation for one Paddle subscription ended a different, paid one.
- A PDF download crawled the site again each time, uncharged; it is now built
  from the audit on file. A business named in a non-Latin script downloads.
- Researching a lead now spends an audit, like every other crawl.
- An AI call that returns nothing is no longer counted against the plan, and
  a debate nobody answered is no longer filed as a decision.
- Outreach drafted for a subscriber was signed with the founder's name.
- The old guest demo showed lines from the founder's own activity feed.
- Rate limits trusted an address header any caller could write; with
  `TITAN_EDGE_SECRET` set, only the Worker's stamp is believed. The business
  portal login is rate limited like the other two.
- Redirects are checked hop by hop before a site is fetched.
- Signing up now opens the cockpit; it used to return to the sign-in page.
- An expired session returns to sign-in instead of an empty cockpit.
- A plan limit, a rate limit or a validation error no longer crashes a screen.
- Ids and a subscriber's queued posts survive a restart.

**Changed**

- The front door has a Sign in button at the top, and Sign out sits in the
  cockpit header. The header's plan pill opens usage and a password change.
- Content is written in any of the 12 languages the voice assistant speaks.
- Site history is kept for as long as the plan says (30, 180 or 365 days, or
  two years), not the last 40 checks.
- Plans no longer list priority model routing, API access or custom branding:
  nothing delivered them.
- Fits a 320 px phone: two button rows wrap, and the page cannot slide
  sideways.

## 2026-09-28

**Every subscriber gets the whole cockpit.** Signing up now opens the same
sixteen-tab cockpit the founder uses, scoped to the subscriber's own data and
served through `/api/me`:

- Private workspaces; Clients, SEO and CRM for their own businesses.
- Voice sessions and Ask Titan, owned by whoever started them.
- Finance, Customers (their won leads) and an Executive report of their own.
- War Room, Growth Studio, next post and publishing, written for their own
  business. Nothing is posted or sent for them.
- Telegram through Titan's own bot, linked by a one-time code; Job Radar from
  the profile they write.
- The public demo is now that cockpit, on a read-only demo account.

**Fixed**

- The founder's live figures (`/api/voice-report`) and his AI quota
  (`/api/assistant`) were reachable without signing in.
- The period report named every business on the platform and counted every
  account's leads.
- Signup gave a paid plan before any payment; paid plans now come only from a
  confirmed payment.
- Voice: the first "thinking" of a conversation was never measured, and a
  reloaded page left its session "live" for ever.
- Negative money read "$-12".

**Pricing:** Student $5 (3-day trial), Individual $10 (7 days), Enterprise $20
(30 days) and a new Agency plan at $50.

## 2026-09-27

- Paddle checkout end to end in sandbox: a free customer can upgrade, and
  webhooks set the plan.
- Refund policy linked from every page, as Paddle's review requires.

## 2026-09-26

- A customer could pay and stay on Free; the webhook now applies the plan.
- Terms of service published for Paddle's review.
