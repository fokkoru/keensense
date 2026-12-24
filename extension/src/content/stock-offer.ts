import { MSG } from '../shared/messages';
import type { StockStatus } from '../shared/types';
import { STOCK_LABEL } from '../ui/product-text';
import { startPicker } from './element-picker';
import { gatherProductObservation } from './gather-observation';
import { getPageMeta } from './page-extraction';
import { openSession, save, showPanel } from './panel';

/** For a product without a price: tracks its stock instead. */
export function offerStock(status: StockStatus, selector: string | null) {
  showPanel(STOCK_LABEL[status], 'KeenSense can tell you when it is back.', [
    {
      label: 'Track the stock',
      run: async () => {
        const session = openSession();
        const observation = await gatherProductObservation(document, location.href, {
          title: getPageMeta().title,
          availabilityText: status,
          availabilitySelector: selector,
        });
        observation.availability.classified = status;
        await save(
          MSG.TRACK_AVAILABILITY,
          observation,
          'Tracking the stock',
          'You get a message when it is back.',
          session
        );
      },
    },
    { label: 'Pick a price', run: startPicker },
  ]);
}
