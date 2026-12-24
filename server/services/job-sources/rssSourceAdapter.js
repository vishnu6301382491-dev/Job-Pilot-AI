import { XMLParser } from 'fast-xml-parser';
import { safeFetch } from '../../utils/urlValidator.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
});

export function parseRssFeedXml(xmlString, sourceName = 'RSS Job Feed') {
  const parsed = parser.parse(String(xmlString || ''));
  const items =
    parsed?.rss?.channel?.item ||
    parsed?.feed?.entry ||
    [];
  const list = Array.isArray(items) ? items : [items].filter(Boolean);

  return list.map((item, idx) => {
    const title = String(item.title?.['#text'] || item.title || `RSS Job #${idx + 1}`).trim();
    const link = String(
      item.link?.['@_href'] || item.link?.['#text'] || item.link || ''
    ).trim();
    const description = String(
      item.description || item.summary || item.content || title
    )
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const company = String(item['dc:creator'] || item.author?.name || item.company || sourceName).trim();
    const location = String(item.location || 'Remote').trim();

    return {
      externalJobId: String(item.guid?.['#text'] || item.guid || item.id || link || idx),
      title,
      company,
      location,
      description,
      originalUrl: link || 'https://example.com/rss-job',
      postedAt: item.pubDate || item.updated ? new Date(item.pubDate || item.updated) : new Date(),
      sourceType: 'rss_feed',
      sourceName,
      submissionSupport: {
        supported: false,
        method: 'none',
        adapterName: '',
        endpointUrl: '',
        requiredQuestions: [],
      },
    };
  });
}

export async function fetchJobsFromRssSource(feedUrl, sourceName = 'RSS Job Feed') {
  if (!feedUrl) throw new Error('RSS feed URL is required');
  const res = await safeFetch(feedUrl, {
    headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`RSS feed responded with HTTP ${res.status}`);
  }
  const xml = await res.text();
  return parseRssFeedXml(xml, sourceName);
}
