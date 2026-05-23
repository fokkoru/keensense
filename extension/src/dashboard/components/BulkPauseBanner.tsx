import { PauseIcon, PlayIcon } from '../../popup/components/shared/icons';

interface BulkPauseBannerProps {
  count: number;
  onResumeAll: () => void;
}

export function BulkPauseBanner({ count, onResumeAll }: BulkPauseBannerProps) {
  return (
    <div class="bulk-pause">
      <span class="bulk-pause-glyph">
        <PauseIcon size={13} />
      </span>
      <div class="bulk-pause-text">
        <strong>
          All {count} {count === 1 ? 'tracker' : 'trackers'} paused
        </strong>
        <div class="bulk-pause-sub">
          No background checks until you resume. Notifications are silenced.
        </div>
      </div>
      <button type="button" class="bulk-pause-resume" onClick={onResumeAll}>
        <PlayIcon size={10} /> Resume all
      </button>
    </div>
  );
}
