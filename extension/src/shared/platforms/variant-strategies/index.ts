import { nativeSelectStrategy } from './native-select';
import { nativeRadioStrategy } from './native-radio';
import { ariaRadioStrategy } from './aria-radio';
import { ariaPressedStrategy } from './aria-pressed';
import { ariaListboxStrategy } from './aria-listbox';
import { dataSelectedStrategy } from './data-selected';
import { classBasedStrategy } from './class-based';
import type { VariantStrategy } from './types';

export const variantStrategies: VariantStrategy[] = [
  nativeSelectStrategy,
  nativeRadioStrategy,
  ariaRadioStrategy,
  ariaPressedStrategy,
  ariaListboxStrategy,
  dataSelectedStrategy,
  classBasedStrategy,
];

export type { VariantStrategy, VariantSignal, VariantStrategyContext } from './types';
