/** Read-only catalogue for a signed-in YouTube viewer. Each screen owns its request signal. */
interface Snippet {
  title: string;
  thumbnails?: Record<string, { url: string }>;
  resourceId?: { videoId?: string; channelId?: string };
}
interface Entry {
  id: string | { videoId?: string };
  snippet: Snippet;
}
interface Page {
  nextPageToken?: string;
  items: Entry[];
}
export interface YouTubeCard {
  id: string;
  title: string;
  picture?: string;
  kind: 'video' | 'playlist' | 'channel';
}
type List =
  | { kind: 'search'; query: string }
  | { kind: 'subscriptions' | 'playlists' }
  | { kind: 'playlist'; id: string }
  | { kind: 'channel'; id: string };

export async function listYouTube(
  list: List, token: string, signal: AbortSignal, pageToken?: string
): Promise<{ cards: YouTubeCard[]; next?: string }> {
  const params = new URLSearchParams({ part: 'snippet', maxResults: '24' });
  if (pageToken) params.set('pageToken', pageToken);
  let route: string;
  let kind: YouTubeCard['kind'] = 'video';
  switch (list.kind) {
    case 'search':
      route = 'search';
      params.set('q', list.query);
      params.set('type', 'video');
      break;
    case 'channel':
      route = 'search';
      params.set('channelId', list.id);
      params.set('type', 'video');
      params.set('order', 'date');
      break;
    case 'playlist':
      route = 'playlistItems';
      params.set('playlistId', list.id);
      break;
    default:
      route = list.kind;
      kind = list.kind === 'subscriptions' ? 'channel' : 'playlist';
      params.set('mine', 'true');
  }
  const response = await fetch(`https://www.googleapis.com/youtube/v3/${route}?${params}`, {
    signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`YouTube HTTP ${response.status}`);
  const page: Page = await response.json();
  const cards = page.items.flatMap(({ id, snippet }): YouTubeCard[] => {
    const target = kind === 'channel' ? snippet.resourceId?.channelId
      : kind === 'playlist' && typeof id === 'string' ? id
      : snippet.resourceId?.videoId ?? (typeof id === 'object' ? id.videoId : undefined);
    if (!target) return [];
    const images = snippet.thumbnails;
    return [{ kind, id: target, title: snippet.title,
      picture: images?.medium?.url ?? images?.default?.url }];
  });
  return { cards, next: page.nextPageToken };
}
