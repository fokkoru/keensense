interface HeaderLockupProps {
  subtitle: string;
  showAiChip?: boolean;
}

export function HeaderLockup({ subtitle, showAiChip = false }: HeaderLockupProps) {
  return (
    <div class="pop-brand">
      <div class="pop-mark">
        <img src="/icons/icon128.png" alt="" width="26" height="26" />
      </div>
      <div>
        <div class="pop-name">
          KeenSense
          {showAiChip && <span class="pop-ai-chip">AI</span>}
        </div>
        <div class="pop-tag">{subtitle}</div>
      </div>
    </div>
  );
}
