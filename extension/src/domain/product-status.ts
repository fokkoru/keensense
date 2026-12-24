import type { ExtractionMethod, TrackedProduct } from '../shared/types';
import { PERMISSION_REQUIRED_ERROR } from '../shared/types';
import { MAX_CONSECUTIVE_ERRORS, MAX_CONSECUTIVE_DOWNGRADES } from './constants';
import { isDowngrade } from './extraction-fidelity';
import { isPermissionBlocked } from './predicates';

type ProductStatus = TrackedProduct['status'];
type PausedReason = NonNullable<TrackedProduct['pausedReason']>;

export interface ProductState {
  status: ProductStatus;
  pausedReason?: PausedReason | undefined;
}

export type StatusEvent =
  | {
      type: 'check_succeeded';
      usedMethod: ExtractionMethod | null;
      expectedMethod: ExtractionMethod | null;
      consecutiveDowngrades: number;
    }
  | { type: 'error_incremented'; consecutiveErrors: number }
  | { type: 'page_not_found' }
  | { type: 'user_paused' }
  | { type: 'user_resumed' }
  | { type: 'stock_discontinued' }
  | { type: 'errors_cleared' }
  | { type: 'permission_blocked' }
  | { type: 'permission_granted' };

export function transitionStatus(current: ProductStatus, event: StatusEvent): ProductStatus {
  switch (event.type) {
    case 'page_not_found':
    case 'user_paused':
    case 'stock_discontinued':
    case 'user_resumed':
      return current;

    case 'errors_cleared':
      return current === 'error' ? 'active' : current;

    case 'permission_blocked':
      return 'error';

    case 'permission_granted':
      return 'active';

    case 'error_incremented':
      return event.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS ? 'error' : current;

    case 'check_succeeded': {
      const downgrade = isDowngrade(event.expectedMethod, event.usedMethod);
      if (!downgrade) return 'active';
      return event.consecutiveDowngrades >= MAX_CONSECUTIVE_DOWNGRADES ? 'degraded' : current;
    }

    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
}

export function transitionPausedReason(
  current: PausedReason | undefined,
  event: StatusEvent
): PausedReason | undefined {
  switch (event.type) {
    // The user may pause during a check. Resuming all products resumes only those the user paused.
    case 'page_not_found':
    case 'stock_discontinued':
      return current === 'user' ? current : event.type;
    case 'user_paused':
      return 'user';
    case 'user_resumed':
      return undefined;
    default:
      return current;
  }
}

/**
 * Single dispatch entry-point. Call sites should use this — never call
 * transitionStatus / transitionPausedReason directly in a mutator — so
 * status and pausedReason move together atomically.
 */
export function transitionProductState(current: ProductState, event: StatusEvent): ProductState {
  return {
    status: transitionStatus(current.status, event),
    pausedReason: transitionPausedReason(current.pausedReason, event),
  };
}

export function permissionBlocked(product: TrackedProduct): TrackedProduct {
  return {
    ...product,
    ...transitionProductState(product, { type: 'permission_blocked' }),
    errorMessage: PERMISSION_REQUIRED_ERROR,
  };
}

/** A product that failed before the pause gets a clean start: checks skip the `error` status. */
export function resumed(product: TrackedProduct): TrackedProduct {
  return {
    ...product,
    pausedReason: undefined,
    ...(product.status === 'error' &&
      !isPermissionBlocked(product) && {
        status: 'active',
        consecutiveErrors: 0,
        errorMessage: undefined,
      }),
  };
}

export function isPaused(product: Pick<TrackedProduct, 'pausedReason'>): boolean {
  return product.pausedReason != null;
}
