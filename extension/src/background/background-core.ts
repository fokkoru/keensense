import { MSG } from '../shared/messages';
import type { Message, DetectOnCurrentTabResponse } from '../shared/messages';
import { hasNotifications, hasNotificationButtons } from '../shared/browser-capabilities';
import { getProducts, recoverStaleActiveChecks, getSettings } from '../shared/storage';
import { extractDomain } from '../shared/price';
import { runMigrations, CURRENT_SCHEMA_VERSION } from './migrations';
import { runStorageMigrations } from './storage-migrations';
import type { PlatformAdapter } from './platform';
import { recoverPendingStoreAnalysis, runStoreAnalysis } from './store-analysis';
import { handleElementSelected, handleTrackAvailability } from './product-handlers';
import {
  cleanupOrphanedTabChecks,
  checkOnePrice,
  checkAllPrices,
  resumePermittedProducts,
} from './check-runner';
import { createLogger } from '../shared/logger';

const log = createLogger('background-core');

const ALARM_NAME = 'keensense-price-check';

const probeResolvers = new Map<number, (response: DetectOnCurrentTabResponse) => void>();
const PROBE_TIMEOUT_MS = 3000;

export function registerBackground(adapter: PlatformAdapter) {
  chrome.runtime.onInstalled.addListener(async () => {
    const raw = await chrome.storage.local.get(['products', 'schemaVersion']);
    const products = raw.products ?? [];
    const version = raw.schemaVersion ?? 0;

    const { products: migratedProducts, changed } = runMigrations(products, version);
    if (changed) {
      await chrome.storage.local.set({ products: migratedProducts });
    }

    await runStorageMigrations(version);

    await chrome.storage.local.set({ schemaVersion: CURRENT_SCHEMA_VERSION });

    const settings = await getSettings();
    chrome.alarms.create(ALARM_NAME, {
      delayInMinutes: 1,
      periodInMinutes: settings.checkIntervalMin,
    });
    await cleanupOrphanedTabChecks();
    await recoverStaleActiveChecks();

    log.info('installed — alarm created');
  });

  chrome.runtime.onStartup.addListener(async () => {
    const alarm = await chrome.alarms.get(ALARM_NAME);
    if (!alarm) {
      const settings = await getSettings();
      chrome.alarms.create(ALARM_NAME, {
        delayInMinutes: 1,
        periodInMinutes: settings.checkIntervalMin,
      });
    }
    await cleanupOrphanedTabChecks();
    await recoverStaleActiveChecks();
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) {
      recoverPendingStoreAnalysis(adapter).catch((e) =>
        log.debug('store analysis recovery error', { error: String(e) })
      );
      checkAllPrices(adapter);
    }
  });

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.settings?.newValue) {
      const oldVal = changes.settings.oldValue;
      const newVal = changes.settings.newValue;
      if (!oldVal || oldVal.checkIntervalMin !== newVal.checkIntervalMin) {
        chrome.alarms.create(ALARM_NAME, {
          delayInMinutes: newVal.checkIntervalMin,
          periodInMinutes: newVal.checkIntervalMin,
        });
        log.info('updated check interval', { intervalMin: newVal.checkIntervalMin });
      }
    }
  });

  // Auto-resume blocked products the instant access is granted by any route
  // (in-app prompt OR chrome://extensions Site-access toggle).
  if (chrome.permissions?.onAdded?.addListener) {
    chrome.permissions.onAdded.addListener(() => {
      resumePermittedProducts(adapter).catch((e) =>
        log.debug('permission resume error', { error: String(e) })
      );
    });
  }

  chrome.runtime.onMessage.addListener((rawMsg, sender, sendResponse) => {
    recoverPendingStoreAnalysis(adapter).catch((e) =>
      log.debug('store analysis recovery error', { error: String(e) })
    );

    const msg = rawMsg as Message;

    switch (msg.type) {
      case MSG.BADGE_CLEAR: {
        chrome.action.setBadgeText({ text: '' });
        return false;
      }

      case MSG.PICK_ELEMENT: {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs[0]?.id) {
            chrome.scripting
              .executeScript({
                target: { tabId: tabs[0].id },
                files: ['content.js'],
                world: 'ISOLATED',
              })
              .catch(() => {});
          }
        });
        sendResponse({ ok: true });
        return false;
      }

      case MSG.REPICK_ELEMENT: {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          const tabId = tabs[0]?.id;
          if (!tabId) return;
          chrome.scripting
            .executeScript({
              target: { tabId },
              func: () => {
                document.documentElement.dataset.keensenseRepick = 'true';
              },
              world: 'ISOLATED',
            })
            .then(() =>
              chrome.scripting.executeScript({
                target: { tabId },
                files: ['content.js'],
                world: 'ISOLATED',
              })
            )
            .catch(() => {});
        });
        sendResponse({ ok: true });
        return false;
      }

      case MSG.ELEMENT_SELECTED: {
        void (async () => {
          const response = await handleElementSelected(msg, adapter);
          sendResponse(response);
        })();
        return true;
      }

      case MSG.TRACK_AVAILABILITY: {
        void (async () => {
          const response = await handleTrackAvailability(msg, adapter);
          sendResponse(response);
        })();
        return true;
      }

      case MSG.FORCE_CHECK: {
        void (async () => {
          try {
            await checkAllPrices(adapter, 'manual_all');
            sendResponse({ ok: true });
          } catch {
            sendResponse({ ok: false });
          }
        })();
        return true;
      }

      case MSG.FORCE_CHECK_ONE: {
        void (async () => {
          try {
            await checkOnePrice(msg.productId, adapter);
            sendResponse({ ok: true });
          } catch {
            sendResponse({ ok: false });
          }
        })();
        return true;
      }

      case MSG.REANALYZE_STORE: {
        void (async () => {
          try {
            const products = await getProducts();
            const productUrl =
              products.find((p) => extractDomain(p.url) === msg.domain)?.url ??
              `https://${msg.domain}`;
            await runStoreAnalysis(msg.domain, productUrl, null, adapter);
            sendResponse({ ok: true });
          } catch {
            sendResponse({ ok: false });
          }
        })();
        return true;
      }

      case MSG.DETECT_ON_CURRENT_TAB: {
        void (async () => {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          const tabId = tab?.id;
          const url = tab?.url ?? '';
          if (!tabId || !(url.startsWith('http://') || url.startsWith('https://'))) {
            sendResponse({
              ok: false,
              products: [],
              host: '',
              url,
              error: 'not_scriptable',
            } satisfies DetectOnCurrentTabResponse);
            return;
          }
          const host = new URL(url).hostname;
          const timer = setTimeout(() => {
            if (probeResolvers.delete(tabId)) {
              sendResponse({
                ok: false,
                products: [],
                host,
                url,
                error: 'probe_timeout',
              } satisfies DetectOnCurrentTabResponse);
            }
          }, PROBE_TIMEOUT_MS);
          probeResolvers.set(tabId, (payload) => {
            clearTimeout(timer);
            sendResponse(payload);
          });
          try {
            await chrome.scripting.executeScript({
              target: { tabId },
              files: ['detect-probe.js'],
              world: 'ISOLATED',
            });
          } catch {
            clearTimeout(timer);
            if (probeResolvers.delete(tabId)) {
              sendResponse({
                ok: false,
                products: [],
                host,
                url,
                error: 'probe_failed',
              } satisfies DetectOnCurrentTabResponse);
            }
          }
        })();
        return true;
      }

      case MSG.RESUME_PERMITTED: {
        void (async () => {
          try {
            await resumePermittedProducts(adapter);
            sendResponse({ ok: true });
          } catch {
            sendResponse({ ok: false });
          }
        })();
        return true;
      }

      case MSG.PROBE_RESULT: {
        const tabId = sender.tab?.id;
        if (tabId != null) {
          const resolver = probeResolvers.get(tabId);
          if (resolver) {
            probeResolvers.delete(tabId);
            resolver(msg.payload);
          }
        }
        return false;
      }

      case MSG.SCRAPE_PRICE:
      case MSG.ENRICH_PRODUCT:
      case MSG.ANALYZE_STORE:
      case MSG.ANALYZE_STORE_RESULT:
        return false;

      default:
        return assertNever(msg);
    }
  });

  if (hasNotifications) {
    if (hasNotificationButtons) {
      chrome.notifications.onButtonClicked.addListener(async (notificationId, buttonIndex) => {
        if (buttonIndex === 0) {
          const match = notificationId.match(
            /^(?:drop|stock|gone|appeared|discount|changed)-(.+)$/
          );
          const productId = match?.[1];
          if (productId) {
            const products = await getProducts();
            const product = products.find((p) => p.id === productId);
            if (product) chrome.tabs.create({ url: product.url });
          }
        }
      });
    }

    chrome.notifications.onClicked.addListener(async (notificationId) => {
      const match = notificationId.match(/^(?:drop|stock|gone|appeared|discount|changed)-(.+)$/);
      const productId = match?.[1];
      if (productId) {
        const products = await getProducts();
        const product = products.find((p) => p.id === productId);
        if (product) chrome.tabs.create({ url: product.url });
      }
    });
  }
}

function assertNever(_: never): false {
  return false;
}
