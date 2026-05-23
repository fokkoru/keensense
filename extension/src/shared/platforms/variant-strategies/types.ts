import type { VariantAction } from '../../types';

export interface VariantSignal {
  axis: string;
  value: string;
  /**
   * true  = currently-selected element is available
   * false = currently-selected element matches a high-confidence OOS marker
   * null  = unknown / no availability signal on this element
   */
  available: boolean | null;
  action: VariantAction;
}

export interface VariantStrategyContext {
  doc: Document;
  root: Element | Document;
  knownAxes?: string[];
}

export interface VariantStrategy {
  name:
    | 'native_select'
    | 'native_radio'
    | 'aria_radio'
    | 'aria_pressed'
    | 'aria_listbox'
    | 'data_selected'
    | 'class_based';

  /** Optional gate: skip the strategy entirely when this returns false. */
  canRun?: (ctx: VariantStrategyContext, prior: VariantSignal[]) => boolean;

  detect: (ctx: VariantStrategyContext) => VariantSignal[];
}
