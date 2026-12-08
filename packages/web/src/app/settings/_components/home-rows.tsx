import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { LuArrowDown, LuArrowUp, LuCheck } from 'react-icons/lu';
import { BasicField } from '@aiostreams/ui/basic-field';
import { Button, IconButton } from '@aiostreams/ui/button';
import { cn } from '@aiostreams/ui/core/styling';
import { focusOn } from '@/lib/input';
import { settings, useSetting } from '@/lib/settings';
import { formatHomeRows, moveHomeRow, parseHomeRows, showHomeRow, type HomeRow } from '@/lib/home-rows';

function rowName(id: HomeRow) {
  switch (id) {
    case 'resume': return t`Continue watching`;
    case 'next-up': return t`Next up`;
    case 'pinned-shows': return t`Pinned Shows`;
    case 'premieres': return t`Premieres`;
    case 'live': return t`Live TV`;
    case 'upcoming': return t`Upcoming`;
  }
}

export function HomeRows() {
  const [stored, setStored] = useSetting(settings.interface.homeRows);
  const value = React.useMemo(() => parseHomeRows(stored), [stored]);
  const moving = React.useRef<HTMLButtonElement | null>(null);
  React.useLayoutEffect(() => {
    const button = moving.current;
    moving.current = null;
    if (button?.isConnected && (document.activeElement === document.body || document.activeElement === button))
      focusOn(button);
  }, [stored]);
  const move = (index: number, by: -1 | 1, e: React.MouseEvent<HTMLButtonElement>) => {
    const next = moveHomeRow(value, index, by);
    if (next === value) return;
    if (document.activeElement === e.currentTarget) moving.current = e.currentTarget;
    setStored(formatHomeRows(next));
  };
  return (
    <BasicField
      label={t`Home rows`}
      help={t`Choose which built-in rows appear and use the arrows to change their order. Rows still follow availability, merge and premiere placement settings. Catalogs remain below them.`}
    >
      <ol data-ui="home-row-settings" className="space-y-1">
        {value.order.map((id, index) => {
          const name = rowName(id);
          const shown = !value.hidden.includes(id);
          const first = index === 0;
          const last = index === value.order.length - 1;
          return (
            <li key={id} data-name={id} className="flex items-center gap-2 rounded-xl bg-[--subtle] py-1 ps-3 pe-1">
              <button
                type="button" role="checkbox" aria-checked={shown}
                onClick={() => setStored(formatHomeRows(showHomeRow(value, id, !shown)))}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60"
              >
                <span aria-hidden className={cn('flex size-6 flex-none items-center justify-center rounded-md border text-lg', shown ? 'border-brand-500 bg-brand-500 text-white' : 'border-gray-500 bg-gray-700')}>
                  {shown && <LuCheck />}
                </span>
                <span className="min-w-0 text-sm">{name}</span>
              </button>
              <IconButton size="sm" intent="gray-subtle" className={cn('size-9 rounded-full', first && 'opacity-40')}
                icon={<LuArrowUp />} aria-label={t`Move ${name} up`} aria-disabled={first || undefined}
                onClick={e => move(index, -1, e)} />
              <IconButton size="sm" intent="gray-subtle" className={cn('size-9 rounded-full', last && 'opacity-40')}
                icon={<LuArrowDown />} aria-label={t`Move ${name} down`} aria-disabled={last || undefined}
                onClick={e => move(index, 1, e)} />
            </li>
          );
        })}
      </ol>
      <Button intent="gray-outline" size="sm" className="w-full rounded-full sm:w-auto" onClick={() => setStored('')}>
        <Trans>Reset Home rows</Trans>
      </Button>
    </BasicField>
  );
}
