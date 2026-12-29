/* BJJ Shots: the settings the client will change. Edit here, not in the pages. */
window.BJJ_CONFIG = {
  // the address is joined here when the page runs, so spam bots reading the files can't pick it up
  email: ['info', 'bjjshots.net'].join('@'),
  whatsapp: '971585477521',          // digits only, used for wa.me links
  whatsappLabel: '+971 58 547 7521',
  instagram: 'bjj__shots',
  tiktok: 'bjjshots',
  youtube: 'BJJShotss',

  // The home page numbers: the hero's reach line, the scoreboard (views + posts roll up) and the follower line under it.
  // Text ("500+") is shown as written; a plain number (557) is replaced by the live Instagram count once the sync runs.
  stats: { views: '10M+', posts: '600+', followers: '5,800+' },   // the client, 2026-12-23 (was 7M+ / 500+)

  // Athlete competition packages (the client's prices, 2026-12-17), shown on the booking page.
  // Paste each package's payment link (Stripe Payment Link) into its payUrl: the button then says "Book & pay".
  // While payUrl is null the button opens the brief with that package picked.
  athletePackages: [
    { name: 'Match',    price: 700,  includes: 'Full match coverage and a highlight video', payUrl: 'https://buy.stripe.com/eVq6oA4hh6mO1KS1XF0oM01' },
    { name: 'Podium',   price: 800,  includes: 'Full match coverage, highlight video, interview and podium photo', payUrl: 'https://buy.stripe.com/00wdR25ll7qS75c7hZ0oM02' },
    { name: 'Same day', price: 1000, includes: 'Full match coverage, highlight video, podium photo and interview, posted the same day', payUrl: 'https://buy.stripe.com/00weV65llfXoahodGn0oM03' },
  ],

  // Events: events.html, our own list (in place of fluxpodium.com/events, the client 2026-12-23), from data/events.json,
  // which tools/events-sync.mjs refreshes every 6 hours from the UAEJJF (KBMZ), AJP and Smoothcomp calendars.
};
