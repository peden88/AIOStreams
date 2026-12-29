import React from 'react';
import { t } from '@lingui/core/macro';
import { Button } from '@aiostreams/ui/button';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto, BaseItemDtoQueryResult } from '@/lib/jellyfin/types';
import { usePlaylistEdits, usePlaylists } from '@/lib/playlists';
import { toast } from '@/lib/toast';
import { collectionPrefix, potterIds, potterName } from './model';

export function CreateMovieCollection({
  box,
  onOpen,
}: {
  box?: BaseItemDto;
  onOpen(id: string): void;
}) {
  const { client, user } = useSession();
  const playlists = usePlaylists();
  const edits = usePlaylistEdits();
  const [busy, setBusy] = React.useState(false);
  const name = (collectionPrefix + (box?.Name ?? potterName)).slice(0, 200);
  const existing = playlists.data?.find((p) => p.Name === name);
  const create = async () => {
    if (busy) return;
    if (existing?.Id) return onOpen(existing.Id);
    setBusy(true);
    try {
      const get = (query: { ParentId: string } | { SearchTerm: string }) =>
        client.get<BaseItemDtoQueryResult>('/Items', {
          userId: user.Id,
          IncludeItemTypes: 'Movie',
          Fields: 'ProviderIds',
          Limit: 100,
          ...query,
        });
      let ids: string[] | null;
      if (box?.Id) {
        const { Items = [], TotalRecordCount } = await get({
          ParentId: box.Id,
        });
        ids = (Items ?? []).flatMap((item) =>
          item.Type === 'Movie' && item.Id ? [item.Id] : []
        );
        if (
          ids.length < 2 ||
          (TotalRecordCount != null && ids.length !== TotalRecordCount)
        ) {
          toast.error(t`Choose a box set with 2 to 100 available movies.`);
          return;
        }
      } else {
        ids = await potterIds(
          async (term) => (await get({ SearchTerm: term })).Items ?? []
        );
        if (!ids) {
          toast.error(
            t`Could not match all eight Harry Potter movies. Add the films individually instead.`
          );
          return;
        }
      }
      const id = await edits.create(name, ids);
      onOpen(id);
    } catch {
      toast.error(t`Could not create the movie collection.`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      intent="gray-outline"
      className="rounded-full"
      disabled={busy || !playlists.isSuccess}
      onClick={() => void create()}
    >
      {busy
        ? t`Loading…`
        : existing
          ? t`Open playlist`
          : box
            ? t`Save movies as a collection`
            : t`Create Harry Potter collection (8 films)`}
    </Button>
  );
}
