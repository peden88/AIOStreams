import React from 'react';
import { Trans } from '@lingui/react/macro';
import { Button } from '@aiostreams/ui/button';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { useSession } from '@/lib/jellyfin/session';
import { settings, useSetting } from '@/lib/settings';
import { posterUrl, landscapeUrl } from '@/lib/artwork/urls';
import { itemTitle, itemSubtitle, progressOf } from '@/lib/format';
import { whenHomeIdle } from '@/lib/performance/home-idle';
import type { BaseItemDto } from '@/lib/jellyfin/types';

export function HybridBrowse({ items, title, select }: {
  items: readonly BaseItemDto[];
  title: string;
  select: (item: BaseItemDto) => void;
}) {
  const { client, user } = useSession();
  const [enabled] = useSetting(settings.cache.enabled);
  const [art] = useSetting(settings.cache.categories.artwork);
  const [home] = useSetting(settings.cache.categories.home);
  const [snapshots] = useSetting(settings.performance.snapshots);
  const shell = appBridge();
  const scope = JSON.stringify([client.base, user.Id]);
  const warm = enabled && home && snapshots;
  const pending = React.useRef<{
    request: string; ids: string[]; retry?: () => void;
  } | null>(null);

  // Build display data only when idle or on demand. No tokens, playback URLs or
  // actions are persisted in the native snapshot. Revisions never share IDs.
  const snapshot = React.useMemo(() => {
    const entries = items.filter(item => !!item.Id).slice(0, 100);
    const key = warm ? unique() : '';
    let prepared = false;
    const rows = () => entries.map(item => ({
      title: (itemTitle(item) || item.Name || '—').slice(0, 160),
      detail: (itemSubtitle(item) || '').slice(0, 160),
      overview: (item.Overview || '').slice(0, 500),
      progress: Math.round(progressOf(item) ?? 0),
      poster: posterUrl(client, item, { maxWidth: 184 }) ||
        landscapeUrl(client, item, { maxWidth: 184 }) || '',
    }));
    return {
      prepare() {
        if (!key || prepared || !entries.length || !shell) return;
        shell.send({ type: 'hybrid-warm', scope, key, rows: rows() });
        prepared = true;
      },
      open() {
        if (!shell || !entries.length) return;
        const previous = pending.current;
        if (previous) shell.send({ type: 'hybrid-close', request: previous.request });
        const request = unique();
        const message = { type: 'hybrid-open', request, heading: title, scope, key, cache: enabled && art };
        const sendRows = () => shell.send({ ...message, rows: rows() });
        pending.current = { request, ids: entries.map(item => item.Id!), retry: prepared ? sendRows : undefined };
        if (prepared) shell.send(message);
        else sendRows();
        prepared = !!key;
      },
    };
  }, [items, client, scope, warm, shell, title, enabled, art]);

  React.useEffect(() => {
    if (!warm) return;
    return whenHomeIdle(async () => snapshot.prepare(), true);
  }, [snapshot, warm]);
  React.useEffect(() => () => {
    const last = pending.current;
    pending.current = null;
    if (last) shell?.send({ type: 'hybrid-close', request: last.request });
  }, [shell, scope]);
  React.useEffect(() => shell?.subscribe(message => {
    const last = pending.current;
    if (message.type !== 'hybrid-selection' || !last || message.request !== last.request) return;
    if (message.index === -1 && last.retry) {
      const retry = last.retry;
      last.retry = undefined;
      retry();
      return;
    }
    pending.current = null;
    const id = last.ids[message.index];
    const item = id && items.find(candidate => candidate.Id === id);
    if (item && !document.hidden) select(item);
  }));

  return (
    <Button size="sm" intent="gray-subtle" className="rounded-full" onClick={snapshot.open}>
      <Trans>Quick browse</Trans>
    </Button>
  );
}

function unique() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
