import { isStatedUnavailable } from '../domain/predicates';
import { observedAmount } from '../shared/price';
import { startPicker } from './element-picker';
import { gatherProductObservation } from './gather-observation';
import { closeEarlierRun } from './panel';
import { offerStock } from './stock-offer';

async function start() {
  closeEarlierRun();
  const { dataset } = document.documentElement;
  const isRepick = dataset.keensenseRepick === 'true';
  delete dataset.keensenseRepick;
  if (isRepick) return startPicker();

  const observation = await gatherProductObservation(document, location.href, {
    runStructuredExtraction: true,
  });
  const { classified, selector } = observation.availability;
  if (observedAmount(observation) === null && isStatedUnavailable(classified)) {
    offerStock(classified, selector);
  } else startPicker();
}

start();
