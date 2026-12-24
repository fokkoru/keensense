import { useState, useEffect, useRef } from 'preact/hooks';
import {
  removeProduct,
  updateProduct,
  saveProducts,
  updateProductList,
  getSettings,
} from '../shared/storage';
import { MSG } from '../shared/messages';
import type { DetectOnCurrentTabResponse } from '../shared/messages';
import { normalizeUrl } from '../shared/price';
import { TrackedProductView } from './components/TrackedProductView';
import { HubView } from './components/HubView';
import { PopupEmptyView } from './components/PopupEmptyView';
import { PopupDetectedView } from './components/PopupDetectedView';
import { PopupMulti } from './components/PopupMulti';
import type { DetectedProduct } from '../shared/messages';
import { HeaderLockup } from './components/HeaderLockup';
import { ListPickerPopover } from './components/shared/ListPickerPopover';
import { useCatalogSnapshot } from '../shared/use-catalog-snapshot';
import { applyDisplaySettings } from '../shared/apply-display-settings';
import { isChromeAiAvailable } from '../shared/chrome-ai';
import { hasDroppedBelowBaseline, isLlmActive } from '../domain/predicates';
import {
  RefreshIcon,
  PlayIcon,
  PauseIcon,
  StarIcon,
  ExternalLinkIcon,
} from './components/shared/icons';

const MenuIcon = (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="5" r="1.5"></circle>
    <circle cx="12" cy="12" r="1.5"></circle>
    <circle cx="12" cy="19" r="1.5"></circle>
  </svg>
);

export function App() {
  const [nextCheckMin, setNextCheckMin] = useState<number | null>(null);
  const [currentTabUrl, setCurrentTabUrl] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [listPickerOpen, setListPickerOpen] = useState(false);
  const [confirmingMenuRemove, setConfirmingMenuRemove] = useState(false);
  const [probe, setProbe] = useState<DetectOnCurrentTabResponse | null>(null);
  const [probeDone, setProbeDone] = useState(false);
  const [detectedOverride, setDetectedOverride] = useState<DetectedProduct | null>(null);
  const [skippedMulti, setSkippedMulti] = useState(false);
  const [chromeAiAvailable, setChromeAiAvailable] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { snapshot, loading } = useCatalogSnapshot();

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  useEffect(() => {
    chrome.runtime.sendMessage({ type: MSG.BADGE_CLEAR });
    loadNextAlarm();
    loadCurrentTab();
    isChromeAiAvailable().then(setChromeAiAvailable);
  }, []);

  async function loadNextAlarm() {
    const alarm = await chrome.alarms.get('keensense-price-check');
    if (alarm) {
      const min = Math.max(0, Math.round((alarm.scheduledTime - Date.now()) / 60000));
      setNextCheckMin(min);
    }
  }

  function loadCurrentTab() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.url) {
        setCurrentTabUrl(tabs[0].url);
      }
    });
  }

  useEffect(() => {
    if (!menuOpen) {
      setConfirmingMenuRemove(false);
    }
  }, [menuOpen]);

  useEffect(() => {
    if (!confirmingMenuRemove) return;
    const timer = setTimeout(() => setConfirmingMenuRemove(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmingMenuRemove]);

  useEffect(() => {
    let cancelled = false;
    getSettings().then((settings) => {
      if (cancelled) return;
      applyDisplaySettings(settings);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const isTrackable = currentTabUrl?.startsWith('http://') || currentTabUrl?.startsWith('https://');

  async function handleTrackPrice() {
    if (currentTabUrl) {
      try {
        const host = new URL(currentTabUrl).origin + '/*';
        const granted = await chrome.permissions.request({ origins: [host] });
        if (!granted) return;
      } catch {
        // Non-http URL or other error
      }
    }
    await chrome.runtime.sendMessage({ type: MSG.PICK_ELEMENT });
    window.close();
  }

  async function handleRepickElement() {
    if (currentTabUrl) {
      try {
        const host = new URL(currentTabUrl).origin + '/*';
        const granted = await chrome.permissions.request({ origins: [host] });
        if (!granted) return;
      } catch {
        // Non-http URL or other error
      }
    }
    await chrome.runtime.sendMessage({ type: MSG.REPICK_ELEMENT });
    window.close();
  }

  async function handleGrantPermission(productUrl: string) {
    try {
      const host = new URL(productUrl).origin + '/*';
      const granted = await chrome.permissions.request({ origins: [host] });
      // Trigger a resume directly: permissions.onAdded does NOT fire when the origin
      // was already granted, which would otherwise leave the product stuck.
      if (granted) await chrome.runtime.sendMessage({ type: MSG.RESUME_PERMITTED });
    } catch {
      // Non-http URL or other error — checks also auto-resume via the onAdded listener
    }
  }

  async function handleRemove(id: string) {
    await removeProduct(id);
  }

  function handleRefresh(id: string) {
    chrome.runtime.sendMessage({ type: MSG.FORCE_CHECK_ONE, productId: id });
  }

  async function handleTogglePause(id: string) {
    const p = products.find((prod) => prod.id === id);
    if (!p) return;
    await updateProduct(id, { pausedReason: p.pausedReason ? undefined : 'user' });
  }

  async function handleToggleList(listId: string) {
    if (!currentProduct) return;
    const list = productLists.find((l) => l.id === listId);
    if (!list) return;
    const hasProduct = list.productIds.includes(currentProduct.id);
    const newIds = hasProduct
      ? list.productIds.filter((id) => id !== currentProduct.id)
      : [...list.productIds, currentProduct.id];
    await updateProductList(listId, { productIds: newIds });
  }

  async function handleTogglePauseAll() {
    if (products.length === 0) return;
    const nextReason: 'user' | undefined = allPaused ? undefined : 'user';
    const updated = products.map((p) => ({ ...p, pausedReason: nextReason }));
    await saveProducts(updated);
  }

  function handleForceCheck() {
    chrome.runtime.sendMessage({ type: MSG.FORCE_CHECK }).catch(() => {
      // Service worker may have been suspended
    });
  }

  const normalizedCurrent = currentTabUrl ? normalizeUrl(currentTabUrl) : null;
  const products = snapshot?.products ?? [];
  const productLists = snapshot?.productLists ?? [];
  const enrichments = snapshot?.enrichments ?? {};
  const productMetas = snapshot?.productMetas ?? {};
  const allPaused = products.length > 0 && products.every((p) => p.pausedReason != null);
  const activeCheckIds = new Set(Object.keys(snapshot?.activeChecks ?? {}));
  const isAnyCheckRunning = activeCheckIds.size > 0;

  const currentProduct = normalizedCurrent
    ? (products.find((p) => normalizeUrl(p.url) === normalizedCurrent) ?? null)
    : null;

  const currentMeta = currentProduct ? (productMetas[currentProduct.id] ?? null) : null;
  const currentEnrichment = currentProduct ? (enrichments[currentProduct.id] ?? null) : null;

  const recentDropCount = products.filter(hasDroppedBelowBaseline).length;

  const isInAnyList = currentProduct
    ? productLists.some((l) => l.productIds.includes(currentProduct.id))
    : false;

  const isViewerState = !!currentProduct;

  useEffect(() => {
    if (loading || currentTabUrl === null) return;
    if (currentProduct) {
      setProbeDone(true);
      return;
    }
    if (!isTrackable) {
      setProbe({
        ok: false,
        products: [],
        host: '',
        url: currentTabUrl ?? '',
        error: 'not_scriptable',
      });
      setProbeDone(true);
      return;
    }

    let cancelled = false;
    setProbeDone(false);
    chrome.runtime
      .sendMessage({ type: MSG.DETECT_ON_CURRENT_TAB })
      .then((response: DetectOnCurrentTabResponse) => {
        if (cancelled) return;
        setProbe(response);
        setProbeDone(true);
      })
      .catch(() => {
        if (cancelled) return;
        setProbe(null);
        setProbeDone(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loading, currentTabUrl, currentProduct?.id, isTrackable]);

  const subtitle = loading
    ? 'Scanning this page…'
    : currentProduct
      ? `Tracking ${products.length} items${recentDropCount > 0 ? ` · ${recentDropCount} dropped` : ''}`
      : probe?.ok && probe.products.length >= 1
        ? 'Product detected on this page'
        : products.length === 0
          ? 'Start tracking prices'
          : 'Nothing to track on this page';

  const aiEnabled = !!(
    isLlmActive(snapshot?.llmSettings) ||
    (snapshot?.llmSettings?.chromeAiEnabled && chromeAiAvailable)
  );

  if (loading) {
    return (
      <div class="app-container popup-wrap">
        <div class="pop-header">
          <HeaderLockup subtitle={subtitle} showAiChip={aiEnabled} />
        </div>
        <div class="main-content">
          <div class="loading-skeleton">
            <div class="skeleton-block skeleton-identity" />
            <div class="skeleton-block skeleton-hero" />
            <div class="skeleton-block skeleton-stats" />
          </div>
        </div>
      </div>
    );
  }

  const popupPausedClass = currentProduct?.pausedReason ? ' popup is-paused' : '';

  return (
    <div class={`app-container popup-wrap${popupPausedClass}`}>
      <div class="pop-header">
        <HeaderLockup subtitle={subtitle} showAiChip={aiEnabled} />

        <div class="pop-actions">
          {/* Star button — viewer state only */}
          {isViewerState && (
            <div class="header-star-wrap">
              <button
                class={`icon-btn${isInAnyList ? ' active' : ''}`}
                onClick={() => setListPickerOpen(!listPickerOpen)}
                aria-label="Lists"
                title="Add to list"
              >
                <StarIcon filled={isInAnyList} size={16} />
              </button>
              {listPickerOpen && (
                <ListPickerPopover
                  productId={currentProduct.id}
                  lists={productLists}
                  onToggle={handleToggleList}
                  onClose={() => setListPickerOpen(false)}
                />
              )}
            </div>
          )}

          {/* Pause / Resume button — viewer state only */}
          {isViewerState && (
            <button
              class={`icon-btn${currentProduct.pausedReason != null ? ' is-pause-active' : ''}`}
              onClick={() => handleTogglePause(currentProduct.id)}
              aria-label={currentProduct.pausedReason ? 'Resume tracking' : 'Pause tracking'}
              title={currentProduct.pausedReason ? 'Resume tracking' : 'Pause tracking'}
            >
              {currentProduct.pausedReason != null ? (
                <PlayIcon size={15} />
              ) : (
                <PauseIcon size={15} />
              )}
            </button>
          )}

          {/* Refresh button */}
          <button
            class="icon-btn"
            onClick={() => (isViewerState ? handleRefresh(currentProduct.id) : handleForceCheck())}
            disabled={
              isViewerState
                ? activeCheckIds.has(currentProduct.id)
                : isAnyCheckRunning || products.length === 0
            }
            aria-label={isViewerState ? 'Check latest price' : 'Check all prices'}
            title={isViewerState ? 'Check latest price' : 'Check all prices'}
          >
            <RefreshIcon
              spinning={isViewerState ? activeCheckIds.has(currentProduct.id) : isAnyCheckRunning}
            />
          </button>

          {/* Menu button */}
          <div class="header-menu-wrap" ref={menuRef}>
            <button
              class={`icon-btn${menuOpen ? ' active' : ''}`}
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="Menu"
              title="Menu"
            >
              {MenuIcon}
            </button>

            {menuOpen && (
              <div class="dropdown-menu">
                {isViewerState ? (
                  <>
                    {/* Pause / Resume */}
                    <button
                      class="dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        handleTogglePause(currentProduct.id);
                      }}
                    >
                      {currentProduct.pausedReason != null ? (
                        <>
                          <PlayIcon size={16} />
                          Resume tracking
                        </>
                      ) : (
                        <>
                          <PauseIcon size={16} />
                          Pause tracking
                        </>
                      )}
                    </button>

                    {/* Re-pick element */}
                    <button
                      class="dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        handleRepickElement();
                      }}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 20h9"></path>
                        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                      </svg>
                      Re-pick element
                    </button>

                    {/* Open product page */}
                    <a
                      class="dropdown-item"
                      href={currentProduct.url}
                      target="_blank"
                      rel="noopener"
                      onClick={() => setMenuOpen(false)}
                    >
                      <ExternalLinkIcon size={16} />
                      Open product page
                    </a>

                    <div class="dropdown-divider" />

                    {/* Navigate group */}
                    <div class="dropdown-group-label">Navigate</div>
                    <a
                      class="dropdown-item"
                      href={chrome.runtime.getURL('dashboard.html')}
                      target="_blank"
                      rel="noopener"
                      onClick={() => setMenuOpen(false)}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="3" y="3" width="7" height="9"></rect>
                        <rect x="14" y="3" width="7" height="5"></rect>
                        <rect x="14" y="12" width="7" height="9"></rect>
                        <rect x="3" y="16" width="7" height="5"></rect>
                      </svg>
                      Dashboard
                    </a>
                    <button
                      class="dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        chrome.runtime.openOptionsPage();
                      }}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="3"></circle>
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                      </svg>
                      Settings
                    </button>

                    <div class="dropdown-divider" />

                    {/* Remove */}
                    <button
                      class="dropdown-item dropdown-item--destructive"
                      onClick={() => {
                        if (confirmingMenuRemove) {
                          setMenuOpen(false);
                          handleRemove(currentProduct.id);
                        } else {
                          setConfirmingMenuRemove(true);
                        }
                      }}
                    >
                      {confirmingMenuRemove ? 'Remove? Confirm' : 'Remove'}
                    </button>
                  </>
                ) : (
                  <>
                    {/* Hub state menu */}
                    {products.length > 0 && (
                      <>
                        <button
                          class="dropdown-item"
                          onClick={() => {
                            setMenuOpen(false);
                            handleForceCheck();
                          }}
                          disabled={isAnyCheckRunning}
                        >
                          <RefreshIcon spinning={isAnyCheckRunning} size={16} />
                          {isAnyCheckRunning ? 'Checking\u2026' : 'Check all prices'}
                        </button>
                        <button
                          class="dropdown-item"
                          onClick={() => {
                            setMenuOpen(false);
                            handleTogglePauseAll();
                          }}
                        >
                          {allPaused ? (
                            <>
                              <PlayIcon size={16} />
                              Resume all
                            </>
                          ) : (
                            <>
                              <PauseIcon size={16} />
                              Pause all
                            </>
                          )}
                        </button>
                        <div class="dropdown-divider" />
                      </>
                    )}

                    {/* Navigate group */}
                    <div class="dropdown-group-label">Navigate</div>
                    <a
                      class="dropdown-item"
                      href={chrome.runtime.getURL('dashboard.html')}
                      target="_blank"
                      rel="noopener"
                      onClick={() => setMenuOpen(false)}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="3" y="3" width="7" height="9"></rect>
                        <rect x="14" y="3" width="7" height="5"></rect>
                        <rect x="14" y="12" width="7" height="9"></rect>
                        <rect x="3" y="16" width="7" height="5"></rect>
                      </svg>
                      Dashboard
                    </a>
                    <button
                      class="dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        chrome.runtime.openOptionsPage();
                      }}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="3"></circle>
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                      </svg>
                      Settings
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div class="main-content">
        {currentProduct ? (
          <TrackedProductView
            product={currentProduct}
            meta={currentMeta}
            enrichment={currentEnrichment}
            onRepickElement={handleRepickElement}
            onGrantPermission={handleGrantPermission}
            onResume={() => handleTogglePause(currentProduct.id)}
            onRemove={() => handleRemove(currentProduct.id)}
            onRecheck={() => handleRefresh(currentProduct.id)}
            lists={productLists.filter((l) => l.productIds.includes(currentProduct.id))}
          />
        ) : !probeDone ? (
          <div class="loading-skeleton">
            <div class="skeleton-block skeleton-identity" />
            <div class="skeleton-block skeleton-hero" />
          </div>
        ) : probe?.ok && probe.products.length > 1 && !detectedOverride && !skippedMulti ? (
          <PopupMulti
            candidates={probe.products}
            onSelect={(p) => setDetectedOverride(p)}
            onSkip={() => setSkippedMulti(true)}
          />
        ) : probe?.ok && probe.products.length >= 1 ? (
          <PopupDetectedView
            candidate={detectedOverride ?? probe.products[0]}
            probe={probe}
            lists={productLists}
            onClose={() => window.close()}
            onPickManually={handleTrackPrice}
          />
        ) : products.length === 0 ? (
          <HubView
            products={products}
            productMetas={productMetas}
            recentDropCount={recentDropCount}
            nextCheckMin={nextCheckMin}
            currentTabUrl={currentTabUrl}
            isTrackable={!!isTrackable}
            onTrackPrice={handleTrackPrice}
            onOpenProduct={(p) => {
              chrome.tabs.create({ url: p.url });
            }}
          />
        ) : (
          <PopupEmptyView
            products={products}
            productMetas={productMetas}
            recentDropCount={recentDropCount}
            isTrackable={!!isTrackable}
            onPickManually={handleTrackPrice}
          />
        )}
      </div>
    </div>
  );
}
