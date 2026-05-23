export interface StatCell {
  label: string;
  value: string;
  accent?: 'default' | 'drop';
  href?: string;
  onClick?: () => void;
}

interface StatsStripProps {
  cells: [StatCell, StatCell, StatCell];
  variant?: 'segmented' | 'cards';
}

export function StatsStrip({ cells, variant = 'segmented' }: StatsStripProps) {
  const className = variant === 'segmented' ? 'stats-strip' : 'stats-cards';

  return (
    <div class={className}>
      {cells.map((cell, i) => {
        const content = (
          <>
            <div class="stat-label">{cell.label}</div>
            <div class="stat-value">{cell.value}</div>
          </>
        );
        const cellClass = `stat-cell${cell.accent === 'drop' ? ' stat-cell--drop' : ''}`;
        if (cell.href) {
          return (
            <a key={i} class={cellClass} href={cell.href} target="_blank" rel="noopener">
              {content}
            </a>
          );
        }
        if (cell.onClick) {
          return (
            <button key={i} class={cellClass} onClick={cell.onClick} type="button">
              {content}
            </button>
          );
        }
        return (
          <div key={i} class={cellClass}>
            {content}
          </div>
        );
      })}
    </div>
  );
}
