import React from 'react';
import { t } from '@lingui/core/macro';
import { useInfiniteQuery } from '@tanstack/react-query';
import { PageBody, PageHeader } from '@/components/shell/page';
import { useSession } from '@/lib/jellyfin/session';
import { appBridge, ask } from '@/lib/hosts/shell/bridge';
import { settings, useSetting } from '@/lib/settings';
import { listYouTube, type YouTubeCard } from './catalogue';

const button = 'rounded bg-white/10 px-4 py-2 focus-visible:outline';
export function YouTubePage() {
  const { client, user } = useSession();
  const [enabled] = useSetting(settings.interface.youtube);
  const scope = JSON.stringify([client.base, user.Id]);
  if (!enabled || !user.Id || appBridge()?.platform !== 'android') return null;
  return <Account key={scope} scope={scope} />;
}

let sequence = 0;
const account = (scope: string, op: string) => {
  const request = String(++sequence);
  return ask({ type: 'youtube-account', scope, op, request }, 'youtube-account-result', {
    timeoutMs: 35000, matches: answer => answer.request === request,
  });
};

function Account({ scope }: { scope: string }) {
  const [turn, setTurn] = React.useState(0);
  const [linked, setLinked] = React.useState(false);
  const [busy, setBusy] = React.useState(true);
  const [prompt, setPrompt] = React.useState('');
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      setBusy(true); setPrompt(''); setError('');
      if (!turn) {
        const result = await account(scope, 'access');
        if (live) {
          setLinked(!!result.token);
          if (!result.token && !['signed_out','invalid_grant'].includes(result.status ?? '')) throw Error();
        }
        return;
      }
      const login = await account(scope, 'begin');
      if (!live) return;
      if (!login.code || !login.address) throw Error();
      setPrompt(login.address + '   ' + login.code);
      const deadline = Date.now() + (login.expires ?? 600) * 1000;
      let wait = Math.max(5, login.interval ?? 5);
      while (live && Date.now() < deadline) {
        await new Promise<void>(resolve => { timer = setTimeout(resolve, wait * 1000); });
        if (!live) return;
        const result = await account(scope, 'poll');
        if (!live) return;
        if (result.token) { setLinked(true); setPrompt(''); return; }
        if (result.status === 'slow_down') wait += 5;
        else if (result.status !== 'authorization_pending') throw Error();
      }
      if (live) throw Error();
    };
    void run().catch(() => { if (live) setError(t`YouTube sign-in failed. Please try again.`); })
      .finally(() => { if (live) { setBusy(false); setPrompt(''); } });
    return () => { live = false; clearTimeout(timer); if (turn) void account(scope, 'cancel').catch(() => {}); };
  }, [scope, turn]);
  return <PageBody><PageHeader title="YouTube" />
    {linked ? <Catalogue scope={scope} signOut={async () => {
      const result = await account(scope, 'forget');
      if (result.status) throw Error();
      setLinked(false); setTurn(0);
    }} /> : <div className="space-y-4 p-4">
      {prompt && <p aria-live="polite">{prompt}</p>}
      {error && <p role="alert">{error}</p>}
      <button className={button} disabled={busy} onClick={() => setTurn(n => n + 1)}>{t`Sign in to YouTube`}</button>
      {prompt && <button className={button} onClick={() => setTurn(0)}>{t`Cancel`}</button>}
    </div>}
  </PageBody>;
}

type List = Parameters<typeof listYouTube>[0];
function Catalogue({ scope, signOut }: { scope: string; signOut(): Promise<void> }) {
  const [list, setList] = React.useState<List>({ kind: 'subscriptions' });
  const [term, setTerm] = React.useState('');
  const [error, setError] = React.useState('');
  const query = useInfiniteQuery({
    queryKey: ['youtube-tv', scope, list], initialPageParam: '',
    gcTime: 0, retry: false,
    queryFn: async ({ pageParam, signal }) => {
      const auth = await account(scope, 'access');
      if (!auth.token) throw Error();
      return listYouTube(list, auth.token, signal, pageParam);
    },
    getNextPageParam: page => page.next,
  });
  const open = (card: YouTubeCard) => {
    if (card.kind === 'video') {
      appBridge()?.send({ type: 'youtube-watch', id: card.id });
    } else setList({ kind: card.kind, id: card.id });
  };
  return <div className="space-y-4 p-4">
    <form className="flex gap-3" onSubmit={e => { e.preventDefault(); if (term.trim()) setList({ kind:'search', query:term.trim() }); }}>
      <input className="rounded bg-white/10 p-2" aria-label={t`Search YouTube`} value={term} onChange={e => setTerm(e.target.value)} />
      <button className={button}>{t`Search`}</button>
    </form>
    <div className="flex gap-3">
      <button className={button} onClick={() => setList({kind:'subscriptions'})}>{t`Subscriptions`}</button>
      <button className={button} onClick={() => setList({kind:'playlists'})}>{t`Playlists`}</button>
      <button className={button} onClick={() => void signOut().catch(() => setError(t`Sign-out failed.`))}>{t`Sign out`}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {query.isError && <button className={button} onClick={() => void query.refetch()}>{t`YouTube could not load this list. Retry`}</button>}
    {query.isFetching && <p aria-live="polite">{t`Loading…`}</p>}
    <div className="grid grid-cols-4 gap-4">{query.data?.pages.flatMap(p => p.cards).map((card, i) =>
      <button className={button} key={card.id + i} onClick={() => open(card)}>
        {card.picture && <img loading="lazy" referrerPolicy="no-referrer" alt="" src={card.picture} className="aspect-video w-full object-contain" />}
        {card.title}
      </button>)}</div>
    {query.isSuccess && !query.data.pages.some(p => p.cards.length) && <p>{t`No results`}</p>}
    {query.hasNextPage && <button className={button} disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>{t`Show more`}</button>}
  </div>;
}
