import { useEffect, useState } from 'preact/hooks';
import type { DetectOnCurrentTabResponse } from '../shared/messages';
import { MSG } from '../shared/messages';
import { normalizeUrl } from '../shared/price';
import { setPausedByUser } from '../shared/storage';
import { applyTheme } from '../shared/theme-mode';
import { useCatalogSnapshot } from '../shared/use-catalog-snapshot';
import { isCheaperNow } from '../domain/predicates';
import { findTracked, isPriceOutdated } from '../domain/upsert-product';
import {
  EditIcon,
  MoreIcon,
  PauseIcon,
  PlayIcon,
  ReceiptIcon,
  RefreshIcon,
  SettingsIcon,
  TrashIcon,
} from '../ui/icons';
import { Menu } from '../ui/Menu';
import type { MenuItem } from '../ui/Menu';
import {
  checkAll,
  checkNow,
  dashboardUrl,
  pause,
  productHash,
  requestSiteAccess,
  resume,
} from '../ui/product-actions';
import { needsAttention } from '../ui/product-issue';
import { variantLabel } from '../ui/product-text';
import { stopTracking, useUndo } from '../ui/undo';
import { UndoBar } from '../ui/UndoBar';
import { DetectedView } from './DetectedView';
import { IdleView } from './IdleView';
import { TrackedView } from './TrackedView';

export function App() {
  const snapshot = useCatalogSnapshot();
  const [pageUrl, setPageUrl] = useState<string>();
  const [probe, setProbe] = useState<DetectOnCurrentTabResponse>();
  const [selectedId, setSelectedId] = useState<string>();
  const [isAddingOption, setIsAddingOption] = useState(false);
  const undo = useUndo();

  async function detect() {
    setProbe(undefined);
    const failed: DetectOnCurrentTabResponse = {
      ok: false,
      products: [],
      host: '',
      url: '',
      error: 'probe_failed',
    };
    const response: DetectOnCurrentTabResponse | undefined = await chrome.runtime
      .sendMessage({ type: MSG.DETECT_ON_CURRENT_TAB })
      .catch(() => undefined);
    setProbe(response ?? failed);
  }

  useEffect(() => {
    void chrome.runtime.sendMessage({ type: MSG.BADGE_CLEAR });
    void detect();
    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => setPageUrl(tab?.url ?? ''));
  }, []);

  const isLoaded = snapshot !== null;
  useEffect(() => {
    const observation = probe?.products[0]?.observation;
    const product = observation && snapshot && findTracked(observation, snapshot.products);
    if (!product || product.id in snapshot.activeChecks) return;
    if (isPriceOutdated(product, observation)) checkNow(product.id);
    // Once for each reading of the page: a check that keeps the saved price must not start another.
  }, [probe, isLoaded]);

  const theme = snapshot?.settings.theme;
  useEffect(() => applyTheme(theme), [theme]);

  if (!snapshot || pageUrl === undefined) {
    return (
      <div class="pop">
        <Header count={0} items={[]} />
      </div>
    );
  }

  const { products, settings } = snapshot;
  const page = normalizeUrl(pageUrl);
  const candidate = probe?.ok ? probe.products[0] : undefined;
  const observation = candidate?.observation;
  const trackedOption = observation && findTracked(observation, products);
  // The product may have been tracked under another address of the same page.
  const onPage = products.filter(
    (product) => product === trackedOption || normalizeUrl(product.url) === page
  );
  const tracked = onPage.find((product) => product.id === selectedId) ?? trackedOption ?? onPage[0];
  const optionName = variantLabel({ variantAttributes: observation?.variant.attributes });
  const canTrackOption =
    !trackedOption && optionName !== '' && onPage.some((product) => product.variantAttributes);
  const isTrackedShown = tracked && !(canTrackOption && isAddingOption);
  const tone = !isTrackedShown
    ? ''
    : needsAttention(tracked)
      ? ' is-attention'
      : isCheaperNow(tracked)
        ? ' is-lower'
        : '';

  // The page can be read without access. Later checks need it, so ask while there is a click.
  async function pickOnPage(type: typeof MSG.PICK_ELEMENT | typeof MSG.REPICK_ELEMENT) {
    await requestSiteAccess(pageUrl!);
    await chrome.runtime.sendMessage({ type });
    window.close();
  }
  const pick = () => void pickOnPage(MSG.PICK_ELEMENT);
  const repick = () => void pickOnPage(MSG.REPICK_ELEMENT);

  const isAnyRunning = products.some((product) => !product.pausedReason);
  const productItems: (MenuItem | null)[] = isTrackedShown
    ? [
        {
          label: 'History and details',
          icon: <ReceiptIcon />,
          onSelect: () => openDashboard(productHash(tracked.id)),
        },
        { label: 'Pick the price again', icon: <EditIcon />, onSelect: repick },
        tracked.pausedReason
          ? { label: 'Resume checks', icon: <PlayIcon />, onSelect: () => void resume(tracked) }
          : { label: 'Pause checks', icon: <PauseIcon />, onSelect: () => void pause(tracked) },
        {
          label: 'Stop tracking',
          icon: <TrashIcon />,
          isDanger: true,
          onSelect: () => void stopTracking(tracked.id),
        },
        null,
      ]
    : [];
  const items: (MenuItem | null)[] = [
    ...productItems,
    {
      label: 'Check all prices',
      icon: <RefreshIcon />,
      isDisabled: !isAnyRunning,
      onSelect: checkAll,
    },
    {
      label: isAnyRunning ? 'Pause all checks' : 'Resume all checks',
      icon: isAnyRunning ? <PauseIcon /> : <PlayIcon />,
      isDisabled: products.length === 0,
      onSelect: () => void setPausedByUser(isAnyRunning),
    },
    { label: 'Settings', icon: <SettingsIcon />, onSelect: () => openDashboard('settings') },
  ];

  return (
    <div class={`pop${tone}`}>
      <Header count={products.length} items={items} />
      {undo && <UndoBar key={undo.id} undo={undo} />}
      {isTrackedShown ? (
        <TrackedView
          key={tracked.id}
          product={tracked}
          options={onPage}
          snapshot={snapshot}
          newOption={
            canTrackOption
              ? { label: optionName, onOpen: () => setIsAddingOption(true) }
              : undefined
          }
          onSelectOption={setSelectedId}
          onRepick={repick}
        />
      ) : !probe ? (
        <main class="pop-main">
          <div class="flood on-bright">
            <p role="status">Looking for a price on this page…</p>
          </div>
        </main>
      ) : candidate ? (
        <DetectedView
          candidate={candidate}
          lists={snapshot.productLists}
          settings={settings}
          onBack={tracked && (() => setIsAddingOption(false))}
          onPick={pick}
        />
      ) : (
        <IdleView
          products={products}
          metas={snapshot.productMetas}
          stores={snapshot.storeProfiles}
          error={probe.error}
          onRetry={() => void detect()}
          onPick={pick}
        />
      )}
    </div>
  );
}

function openDashboard(hash: string) {
  void chrome.tabs.create({ url: dashboardUrl(hash) });
}

function Header({ count, items }: { count: number; items: (MenuItem | null)[] }) {
  return (
    <header class="pop-header on-bright">
      <img class="logo" src="icons/icon48.png" alt="" width="24" height="24" />
      <span class="pop-name">KeenSense</span>
      {count > 0 && (
        <a href={dashboardUrl('products')} target="_blank">
          All products ({count})
        </a>
      )}
      {items.length > 0 && (
        <Menu label="More actions" items={items}>
          <MoreIcon />
        </Menu>
      )}
    </header>
  );
}
