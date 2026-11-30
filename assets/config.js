/* BJJ Shots: the settings the client will change. Edit here, not in the pages. */
window.BJJ_CONFIG = {
  email: 'info@bjjshots.net',
  whatsapp: '971585477521',          // digits only, used for wa.me links
  whatsappLabel: '+971 58 547 7521',
  instagram: 'bjj__shots',
  tiktok: 'bjjshots',
  youtube: 'BJJShotss',

  // The home page numbers: the hero's reach line, the scoreboard (views + posts roll up) and the follower line under it.
  // Text ("500+") is shown as written; a plain number (557) is replaced by the live Instagram count once the sync runs.
  stats: { views: '7M+', posts: '500+', followers: '5,800+' },   // the client's copy brief, 2026-11-29

  // Booking page: paste the payment link for competition bookings here when it exists
  // (Stripe Payment Link, Ziina, PayPal...). While it is null the page asks for a brief instead.
  bookingUrl: null,
  bookingLabel: 'Book & pay for competition coverage',

  // Photo gallery prices. While photoPrice is null the gallery says "Prices confirmed with your order".
  // photoPrice: per photo ("From AED 35 per photo"). photoAllEvent: one price for all of a buyer's photos from one event.
  currency: 'AED',
  photoPrice: null,
  photoAllEvent: null,
  // The payment link. Each event in data/gallery.json can have its own "payUrl"; this one is used for events without it.
  // As soon as a link exists the gallery shows "Pay & get my photos" and the client's pay-online wording;
  // until then visitors order on WhatsApp or by email.
  photoCheckoutUrl: null,
};
