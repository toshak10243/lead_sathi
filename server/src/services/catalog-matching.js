const MEDIA_REQUEST = /\b(show|send|photo|photos|pic|pics|picture|image|images|video|videos|catalog|catalogue|pdf|design|dikha|dikhao|dikhaiye|bhejo|bhej)\b/i;
const VIDEO_REQUEST = /\b(video|videos)\b/i;
const DOCUMENT_REQUEST = /\b(catalog|catalogue|pdf)\b/i;
const STOP_WORDS = new Set(['show', 'send', 'photo', 'photos', 'pic', 'pics', 'picture', 'image', 'images', 'video', 'videos', 'catalog', 'catalogue', 'pdf', 'design', 'dikha', 'dikhao', 'dikhaiye', 'bhejo', 'bhej', 'me', 'mujhe', 'please', 'the', 'a', 'an', 'for', 'under', 'below', 'less', 'than', 'upto', 'up', 'to', 'with', 'in', 'of', 'and', 'or', 'price', 'cost', 'rupees', 'rs']);

export function requestedMaxPrice(text) {
  const match = String(text || '').toLowerCase().match(/(?:under|below|less than|up to|upto|within|budget(?: of)?|se kam|tak)\s*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)\s*(k|thousand|lakh)?/i)
    || String(text || '').toLowerCase().match(/(?:₹|rs\.?\s*)([\d,]+(?:\.\d+)?)\s*(k|thousand|lakh)?\s*(?:ke neeche|se kam|tak)/i);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(amount)) return null;
  const suffix = (match[2] || '').toLowerCase();
  return amount * (suffix === 'k' || suffix === 'thousand' ? 1000 : suffix === 'lakh' ? 100000 : 1);
}

export function rankCatalogForKnowledge(text, items, limit = 50) {
  const tokens = String(text || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(token => token.length > 2 && !STOP_WORDS.has(token));
  if (!tokens.length) return (items || []).slice(0, limit);
  return (items || []).map((item, index) => {
    const searchable = [item.name, item.category, item.collection, item.description, ...(item.tags || [])]
      .join(' ').toLowerCase().normalize('NFKD');
    return { item, index, score: tokens.reduce((score, token) => score + (searchable.includes(token) ? 1 : 0), 0) };
  }).sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit).map(({ item }) => item);
}

export function selectCatalogMedia(text, items, rules = {}) {
  const query = String(text || '');
  const maxImages = Math.max(0, Math.min(10, Number(rules.max_images_per_reply ?? 3)));
  if (!MEDIA_REQUEST.test(query)) return [];
  const normalizedQuery = query.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if ((items || []).some(item => item.stock_status === 'out_of_stock' && item.name?.trim().length > 2 &&
    ` ${normalizedQuery} `.includes(` ${item.name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()} `))) return [];
  const wantsDocument = DOCUMENT_REQUEST.test(query);
  const wantsVideo = VIDEO_REQUEST.test(query);

  const tokens = query.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(token => token.length > 2 && !STOP_WORDS.has(token));
  const maxPrice = requestedMaxPrice(query);
  const candidates = (items || [])
    .filter(item => item.stock_status === 'in_stock')
    .map(item => {
      const searchable = [item.name, item.category, item.collection, item.description, ...(item.tags || [])]
        .join(' ').toLowerCase().normalize('NFKD');
      const score = tokens.reduce((sum, token) => sum + (searchable.includes(token) ? 1 : 0), 0);
      return { item, score };
    })
    .filter(({ item, score }) => (score > 0 || !tokens.length) &&
      (maxPrice === null || (item.price_min != null && Number(item.price_min) <= maxPrice)))
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));

  const selected = [];
  for (const { item } of candidates) {
    const assets = item.media || [];
    const requestedMedia = wantsDocument
      ? assets.filter(asset => asset.media_type === 'document').slice(0, 1)
      : wantsVideo
        ? assets.filter(asset => asset.media_type === 'video').slice(0, 1)
        : assets.filter(asset => asset.media_type === 'image').slice(0, maxImages);
    if (requestedMedia.length) {
      selected.push({ item, media: requestedMedia });
      break;
    }
  }
  return selected;
}

export function formatCatalogKnowledge(items, sharePrices = true) {
  return (items || []).map(item => {
    const inStock = item.stock_status === 'in_stock';
    const price = item.price_min == null ? 'Price not provided' :
      item.price_max != null && Number(item.price_max) !== Number(item.price_min)
        ? `${item.price_min}–${item.price_max}` : String(item.price_min);
    return `- ${item.name} | category: ${item.category || 'unspecified'} | collection: ${item.collection || 'none'} | ${sharePrices && inStock ? `price: ${price}` : 'price: do not disclose'} | description: ${item.description || 'none'} | tags: ${(item.tags || []).join(', ') || 'none'} | stock: ${inStock ? 'in stock' : 'OUT OF STOCK — never offer'}`;
  }).join('\n');
}

export function sanitizeCatalogReply(reply, items, sharePrices = true, additionalKnowledge = '') {
  const words = value => String(value || '').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const replyWords = new Set(words(reply));
  const replyText = words(reply).join(' ');
  const inStockWords = new Set((items || []).filter(item => item.stock_status === 'in_stock').flatMap(item => words(item.name)));
  const inStockNames = (items || []).filter(item => item.stock_status === 'in_stock').map(item => words(item.name).join(' '));
  const unavailable = (items || []).find(item => {
    if (item.stock_status !== 'out_of_stock' || !item.name?.trim()) return false;
    const nameWords = words(item.name).filter(word => word.length > 2);
    if (nameWords.length && nameWords.every(word => replyWords.has(word))) return true;
    for (let index = 0; index < nameWords.length - 1; index++) {
      const phrase = `${nameWords[index]} ${nameWords[index + 1]}`;
      if (replyText.includes(phrase) && !inStockNames.some(name => name.includes(phrase))) return true;
    }
    const distinct = nameWords.filter(word => !inStockWords.has(word));
    return distinct.some(word => replyWords.has(word)) && nameWords.filter(word => replyWords.has(word)).length >= 2;
  });
  if (unavailable) return 'That item is currently out of stock. I can help you find an available alternative.';
  if (!sharePrices) {
    let sanitized = reply
      .replace(/(?:₹|rs\.?\s*)[\d,]+(?:\.\d+)?/gi, 'the price')
      .replace(/\b[\d,]+(?:\.\d+)?\s*(?:rupees|rs\.?)\b/gi, 'the price');
    const knownPrices = new Set();
    for (const item of items || []) {
      for (const value of [item.price_min, item.price_max]) {
        if (value == null || !Number.isFinite(Number(value))) continue;
        const number = Number(value);
        knownPrices.add(String(number));
        knownPrices.add(number.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
      }
    }
    for (const match of String(additionalKnowledge).matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/gi)) {
      const number = Number(match[1].replace(/,/g, ''));
      if (!Number.isFinite(number)) continue;
      knownPrices.add(String(number));
      knownPrices.add(number.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
    }
    for (const price of [...knownPrices].sort((a, b) => b.length - a.length)) {
      const escaped = price.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      sanitized = sanitized.replace(new RegExp(`(?<![\\d])${escaped}(?![\\d])`, 'g'), 'the price');
    }
    return sanitized;
  }
  return reply;
}
