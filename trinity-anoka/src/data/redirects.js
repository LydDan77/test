/**
 * OLD ADDRESSES
 *
 * The pages of the old Google Sites website, and where each one should land on
 * the new site. People have these bookmarked and Google has them indexed, so
 * forwarding them keeps visitors (and search ranking) from hitting a dead end.
 *
 * The list was read off the old site's own menu in December 2026.
 *
 * After changing this list run `npm run build`: it rewrites vercel.json and
 * public/_redirects so the web host forwards them properly.
 */
export const redirects = {
  '/home': '/',

  '/services': '/worship/',
  '/services/liturgy': '/worship/',
  '/services/liturgy/seasons': '/worship/',
  '/services/liturgy/seasons/ordinary-time': '/worship/',
  '/services/bulletins': '/worship/',
  '/services/stations-of-the-cross': '/worship/',

  '/about-us': '/our-story/',
  '/about-us/our-history': '/our-story/',
  '/about-us/trinitys-history': '/our-story/',
  '/about-us/we-believe': '/our-story/#episco-what',
  '/about-us/episco-what': '/our-story/#episco-what',
  '/about-us/episcopal-church-in-minnesota': '/our-story/#episco-what',
  '/about-us/staff': '/our-story/#people',
  '/about-us/lay-leaders': '/our-story/#people',
  '/about-us/vestry': '/our-story/#people',
  '/about-us/children-youth': '/plan-your-visit/',
  '/about-us/community-life': '/neighbors/#community-life',
  '/about-us/community-life/ministries': '/neighbors/#community-life',
  '/about-us/community-life/mission': '/neighbors/',
  '/about-us/community-life/video-celebration-who-we-are': '/our-story/',

  '/current-news': '/events/',
  '/current-news/calendar': '/events/',
  '/current-news/events': '/events/',
  '/current-news/e-news': '/events/',

  '/contact-us': '/contact/',
  '/venmo': '/give/',
  '/privacy-policy': '/contact/',
  '/terms-conditions': '/contact/',
};
