import React from 'react';
import { t } from '@lingui/core/macro';
import type { SidebarItem } from '@aiostreams/ui/shared/sidebar';
import { cn } from '@aiostreams/ui/core/styling';
import { BrandLogo } from '@/components/brand-logo';
import { GlassSurface } from '@/components/shell/glass-surface';
import type { RailNames } from '@/lib/settings';
import { currentHost } from '@/lib/hosts';
import { supportsVisualPolish } from '@/lib/performance/visual-polish';
import { ENTER_CURRENT, NavEntry, select } from './common';
import { YouIcon } from './account';

/** A TV's navigation down the side, with optional names. */
export function TvRail({
  items,
  footerItems,
  you,
  names,
  floating = false,
}: {
  items: SidebarItem[];
  footerItems: SidebarItem[];
  you: SidebarItem;
  names: RailNames;
  floating?: boolean;
}) {
  // The installed TV app's docked rail has fixed utility slots and a centred
  // group of user-selected pages. Other hosts and compact floating/corner
  // navigation retain their original presentation.
  const centered = !floating && supportsVisualPolish(currentHost().name);
  const closedMain = React.useRef<HTMLDivElement>(null);
  const syncMain: React.UIEventHandler<HTMLDivElement> = event => {
    if (closedMain.current) closedMain.current.scrollTop = event.currentTarget.scrollTop;
  };
  const open = names === 'always';
  const expand = names === 'auto';
  const label =
    names === 'never'
      ? 'sr-only'
      : expand && floating
        ? 'opacity-0 transition-opacity group-focus-within/rail:opacity-100'
        : undefined;
  // Shut, the clear panel is clipped to its icons; its buttons keep pointer events and the icons' width, which focus moves need.
  const reach =
    expand &&
    !floating &&
    'pointer-events-auto w-14 group-focus-within/rail:w-full';
  const entry = (item: SidebarItem) => {
    const Icon = item.iconType;
    return (
      <NavEntry
        key={item.id}
        item={item}
        icon={Icon && <Icon />}
        onClick={select(item)}
        labelClassName={label}
        className={cn('w-full', reach)}
      />
    );
  };
  const account = (
    <NavEntry
      aria-label={you.name}
      item={{ id: 'account', name: t`You` }}
      icon={<YouIcon />}
      onClick={select(you)}
      labelClassName={label}
      className={cn('w-full', reach)}
    />
  );
  const divider = <div className="mx-3 my-1 h-px flex-none bg-white/10" />;
  const shade = expand && (
    <div className="pointer-events-none fixed inset-y-0 start-0 -z-10 w-[36rem] bg-gradient-to-r from-black via-black/85 to-transparent rtl:bg-gradient-to-l opacity-0 transition-opacity duration-200 will-change-[opacity] group-focus-within/rail:opacity-100" />
  );
  if (floating) {
    return (
      <nav
        data-ui="tv-rail"
        data-shape="floating"
        data-nav-enter={ENTER_CURRENT}
        data-nav-back="start"
        // Open, it covers the page's first column.
        data-nav-exit="end"
        className="group/rail fixed inset-y-0 start-0 z-50 flex items-center ps-6"
      >
        {shade}
        <GlassSurface
          className={cn(
            'flex flex-col gap-1 rounded-[1.875rem] p-1.5 transition-[width] duration-200',
            open
              ? 'w-56'
              : cn(
                  'w-[calc(4rem+2px)]',
                  expand && 'group-focus-within/rail:w-56'
                )
          )}
        >
          {account}
          {divider}
          {items.map(entry)}
          {divider}
          {footerItems.map(entry)}
        </GlassSurface>
      </nav>
    );
  }
  const logo = (
    <BrandLogo className={cn('mx-3.5 w-6 flex-none object-contain', centered ? 'h-6' : 'mb-6 h-8')} />
  );
  const glyph = (
    item: Pick<SidebarItem, 'id' | 'isCurrent'>,
    icon: React.ReactNode
  ) => (
    <span
      key={item.id}
      className={cn(
        'flex h-12 flex-none items-center rounded-full px-3.5',
        item.isCurrent ? 'bg-white/10 text-white' : 'text-gray-400'
      )}
    >
      <span className="flex w-6 justify-center text-2xl">{icon}</span>
    </span>
  );
  return (
    <nav
      data-ui="tv-rail"
      data-centered={centered || undefined}
      style={centered ? { '--rail-item-count': Math.max(1, items.length) } as React.CSSProperties : undefined}
      data-nav-enter={ENTER_CURRENT}
      data-nav-back="start"
      // Open, it covers the page beside it, which can leave nothing in line.
      data-nav-exit="end"
      className={cn(
        'group/rail absolute inset-y-0 start-0',
        expand
          ? 'pointer-events-none w-64 focus-within:pointer-events-auto'
          : 'w-full'
      )}
    >
      {shade}
      {expand && (
        // The open panel fades in over these, as a changing width lays the page out every frame.
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-y-0 start-0 flex w-20 flex-col px-3 transition-opacity duration-200 will-change-[opacity] group-focus-within/rail:opacity-0',
            centered ? 'h-full py-2' : 'gap-1 py-8'
          )}
        >
          <RailSections
            centered={centered}
            logo={logo}
            account={glyph({ id: 'account' }, <YouIcon />)}
            divider={divider}
            mainRef={closedMain}
            main={items.map(item => glyph(item, item.iconType && <item.iconType />))}
            footer={footerItems.map(item => glyph(item, item.iconType && <item.iconType />))}
            mirror
          />
        </div>
      )}
      <div
        className={cn(
          'flex h-full flex-col px-3',
          centered ? 'py-2' : 'gap-1 py-8',
          expand &&
            'opacity-0 transition-opacity duration-200 will-change-[opacity] [clip-path:inset(0_calc(100%-5rem)_0_0)] group-focus-within/rail:opacity-100 group-focus-within/rail:[clip-path:none]'
        )}
      >
        <RailSections
          centered={centered}
          logo={logo}
          account={account}
          divider={divider}
          main={items.map(entry)}
          footer={footerItems.map(entry)}
          onScroll={syncMain}
        />
      </div>
    </nav>
  );
}

/** Equal-height outer sections put the actual midpoint of the menu (not the
 * midpoint of the leftover space) at the middle of the screen. The centre
 * gets smaller entries only when the enabled pages would otherwise collide
 * with the utility buttons. Extremely short viewports can scroll just that
 * group; the collapsed glyphs follow the same scroll position. */
function RailSections({
  centered, logo, account, divider, main, footer, mainRef, onScroll, mirror,
}: {
  centered: boolean;
  logo: React.ReactNode;
  account: React.ReactNode;
  divider: React.ReactNode;
  main: React.ReactNode;
  footer: React.ReactNode;
  mainRef?: React.Ref<HTMLDivElement>;
  onScroll?: React.UIEventHandler<HTMLDivElement>;
  mirror?: boolean;
}) {
  if (!centered) {
    return (
      <>
        {logo}
        {account}
        {divider}
        {main}
        <div className="mt-auto flex flex-col gap-1">{footer}</div>
      </>
    );
  }
  return (
    <>
      <div data-ui="tv-rail-top" className="flex min-h-[var(--rail-anchor-space)] flex-1 basis-0 flex-col gap-1 [&>*:last-child]:h-9">
        {logo}
        {account}
      </div>
      <div
        ref={mainRef}
        onScroll={onScroll}
        data-ui="tv-rail-main"
        className={cn(
          'flex max-h-[calc(100%-2*var(--rail-anchor-space))] flex-none flex-col gap-1 overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          mirror ? 'overflow-y-hidden' : 'overflow-y-auto'
        )}
      >
        {main}
      </div>
      <div data-ui="tv-rail-bottom" className="flex min-h-[var(--rail-anchor-space)] flex-1 basis-0 flex-col justify-end gap-1">
        {footer}
      </div>
    </>
  );
}
