import type { TrackedProduct } from '../shared/types';
import { AlertIcon, PauseIcon } from './icons';
import { checkNow, grantAndResume, resume } from './product-actions';
import { FIX_LABEL, productIssue } from './product-issue';

interface IssueNoticeProps {
  product: TrackedProduct;
  isChecking: boolean;
  /** The popup starts the picker on the page. The dashboard can only open that page. */
  repick: { label: string; run: () => void };
}

export function IssueNotice({ product, isChecking, repick }: IssueNoticeProps) {
  const issue = productIssue(product);
  if (!issue) return null;

  const { fix } = issue;
  const run = {
    grant: () => void grantAndResume(product),
    check: () => checkNow(product.id),
    resume: () => void resume(product),
    reopen: () => void resume(product),
    repick: repick.run,
  };

  return (
    <div class={`notice${issue.needsAttention ? ' is-attention on-bright' : ''}`} role="status">
      {issue.needsAttention ? <AlertIcon /> : <PauseIcon />}
      <div>
        <b>{issue.label}</b>
        <p>{issue.detail}</p>
      </div>
      {fix && (
        <button type="button" class="button is-small" disabled={isChecking} onClick={run[fix]}>
          {fix === 'repick' ? repick.label : FIX_LABEL[fix]}
        </button>
      )}
    </div>
  );
}
