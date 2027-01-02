import React from 'react';
import { cn } from '@aiostreams/ui/core/styling';
import { settings, useSetting, type PosterSize } from '@/lib/settings';
import { ScrollRoot } from '@/hooks/use-in-view';
import { useMarkOutOfView } from '@/hooks/use-mark-out-of-view';
import { useCardScale } from '@/lib/performance/use-card-scale';
import { scaledGridColumns } from '@/lib/performance/card-scale';
import type { RowShape } from './media-row/slide';

const GRID_COLUMNS: Record<PosterSize, { poster: string; wide: string }> = {
  small: {
    poster:
      'grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-9 2xl:grid-cols-12',
    wide: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6',
  },
  medium: {
    poster:
      'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-10',
    wide: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5',
  },
  large: {
    poster:
      'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8',
    wide: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4',
  },
};

export function CardGrid({
  shape = 'poster',
  scaleCards = true,
  children,
}: {
  shape?: RowShape;
  scaleCards?: boolean;
  children: React.ReactNode;
}) {
  const [size] = useSetting(settings.interface.posterSize);
  const savedScale = useCardScale();
  const scale = scaleCards ? savedScale : 100;
  const classes = shape === 'wide' ? GRID_COLUMNS[size].wide : GRID_COLUMNS[size].poster;
  const scaled = React.useMemo(() => scale === 100 ? undefined : scaledGridColumns(classes, scale), [classes, scale]);
  const grid = React.useRef<HTMLDivElement>(null);
  // Half a screen past each edge, so the next row down is still weighed.
  useMarkOutOfView(
    grid,
    `${React.Children.count(children)}:${scale}:${size}:${shape}`,
    React.useContext(ScrollRoot),
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a root margin
    '50% 0px'
  );
  return (
    <div
      ref={grid}
      data-ui="card-grid"
      data-shape={shape}
      data-size={size}
      data-card-scale={scaled ? scale : undefined}
      style={scaled as React.CSSProperties | undefined}
      data-nav-group
      data-nav-wrap
      className={cn(
        'grid gap-4',
        classes
      )}
    >
      {children}
    </div>
  );
}
