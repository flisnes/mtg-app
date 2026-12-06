import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { forceUpdate, initPwa } from './pwa.js';
import { advertisesUpdate } from './appUpdate.js';
import { onManifest } from './cardDb/manifest.js';
import { APP_VERSION } from './version.js';
import { useCardDbUpdate } from './cardDb/useCardDbUpdate.js';
import { getSetting, setSetting } from './db/settings.js';
import { Onboarding } from './components/Onboarding.js';
import { ToastProvider, useToast } from './components/Toast.js';
import { UpdatePrompt } from './components/UpdatePrompt.js';
import { useWhatsNew, WhatsNewModal } from './components/WhatsNewModal.js';
import { AppHotkeys } from './components/AppHotkeys.js';
import { GlobalSearchProvider } from './search/searchContext.js';
import { GlobalSearchBar } from './search/SearchBar.js';
import { CollectionSnapshotProvider, useCollectionSnapshot } from './db/collectionSnapshot.js';
import { Collection } from './routes/Collection.js';
import { Wishlist } from './routes/Wishlist.js';
import { Tradelist } from './routes/Tradelist.js';
import { ContainerDetail } from './routes/ContainerDetail.js';
import { More } from './routes/More.js';
import { maybeFetchMatches } from './account/notifications.js';
import { initSyncEngine } from './sync/engine.js';
import { initAgentBridge } from './agent/status.js';
import { recordCollectionPrices } from './price/tracking.js';
import { recordSealedPrices } from './price/sealedTracking.js';
import { ensureRates } from './price/rates.js';
import { startImageCacheUpkeep } from './util/imageCache.js';
import { afterPaint } from './util/afterPaint.js';
import { runChores } from './util/chores.js';
import { requestPersistentStorage, STORAGE_PERSIST_ASKED_KEY } from './util/persistStorage.js';
import { clearLegacyOcrCache } from './scan/ocrLegacyCache.js';
import { readLocal, writeLocal } from './util/localStore.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { logError } from './errorLog.js';

// Third-party notices carry ~26KB of verbatim licence text. Lazy so that
// weight lands in its own chunk instead of the bundle everyone downloads.
const Licenses = lazy(() => import('./routes/Licenses.js').then((m) => ({ default: m.Licenses })));
// The two dev harnesses below aren't in the nav and nobody but us opens them,
// so they have no business in the chunk every phone downloads. Lazy keeps them
// a URL away without the weight.
const ScanTest = lazy(() => import('./routes/ScanTest.js').then((m) => ({ default: m.ScanTest })));
const AvatarLab = lazy(() => import('./routes/AvatarLab.js').then((m) => ({ default: m.AvatarLab })));
// The two heaviest destinations. Trade brings the relay protocol and its whole
// flow; the analysis page brings the sim engine and every panel. Both are
// entered deliberately, never on boot, so they load when someone goes there.
const Trade = lazy(() => import('./routes/Trade.js').then((m) => ({ default: m.Trade })));
const DeckAnalysisPage = lazy(() =>
  import('./routes/DeckAnalysisPage.js').then((m) => ({ default: m.DeckAnalysisPage })),
);
// Secondary destinations: every one is a tap or two away from the first
// screen, never the screen itself, so each loads when someone goes there.
const SealedProducts = lazy(() => import('./routes/SealedProducts.js').then((m) => ({ default: m.SealedProducts })));
const Containers = lazy(() => import('./routes/Containers.js').then((m) => ({ default: m.Containers })));
const History = lazy(() => import('./routes/History.js').then((m) => ({ default: m.History })));
const PriceMovers = lazy(() => import('./routes/PriceMovers.js').then((m) => ({ default: m.PriceMovers })));
const Spoilers = lazy(() => import('./routes/Spoilers.js').then((m) => ({ default: m.Spoilers })));
const About = lazy(() => import('./routes/About.js').then((m) => ({ default: m.About })));
const Settings = lazy(() => import('./routes/Settings.js').then((m) => ({ default: m.Settings })));
const Admin = lazy(() => import('./routes/Admin.js').then((m) => ({ default: m.Admin })));
const Community = lazy(() => import('./routes/Community.js').then((m) => ({ default: m.Community })));
const Profile = lazy(() => import('./routes/Profile.js').then((m) => ({ default: m.Profile })));
const ProfileDeck = lazy(() => import('./routes/ProfileDeck.js').then((m) => ({ default: m.ProfileDeck })));
const EditHistory = lazy(() => import('./routes/EditHistory.js').then((m) => ({ default: m.EditHistory })));
const FilingConflicts = lazy(() => import('./routes/FilingConflicts.js').then((m) => ({ default: m.FilingConflicts })));
const Import = lazy(() => import('./routes/Import.js').then((m) => ({ default: m.Import })));
const Export = lazy(() => import('./routes/Export.js').then((m) => ({ default: m.Export })));
import { Icon, type IconName } from './components/icons.js';
import { tabFor, type Tab } from './nav.js';

const PRIMARY_NAV: { to: Tab; label: string; icon: IconName }[] = [
  { to: '/', label: 'Collection', icon: 'collection' },
  { to: '/decks', label: 'Decks', icon: 'decks' },
  { to: '/trade', label: 'Trade', icon: 'trade' },
  { to: '/more', label: 'More', icon: 'more' },
];

/**
 * Ask the browser not to evict this origin's storage. Waits for onboarding: a
 * brand-new visitor has nothing to lose yet, and Firefox shows a prompt.
 */
async function keepStorage(): Promise<void> {
  if (!(await getSetting<boolean>('onboardingComplete'))) return;
  await requestPersistentStorage(navigator.storage, {
    read: () => readLocal(STORAGE_PERSIST_ASKED_KEY),
    write: (v) => writeLocal(STORAGE_PERSIST_ASKED_KEY, v),
  });
}

const logChoreError = (name: string, err: unknown): void =>
  logError(`chore:${name}`, err instanceof Error ? err.message : String(err), err instanceof Error ? err.stack : undefined);

export function App() {
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const [bootError, setBootError] = useState<Error | null>(null);

  useEffect(() => {
    getSetting<boolean>('onboardingComplete').then(
      (v) => setOnboarded(!!v),
      // Without the flag there is nothing to render. Hand the failure to the
      // root error screen instead of leaving a blank page up forever.
      (err: unknown) => setBootError(err instanceof Error ? err : new Error(String(err))),
    );
    // Everything below reads the same IndexedDB the first screen is querying,
    // so it waits for the browser to go idle — see util/afterPaint.ts. Each
    // chore stands alone: one that throws does not take the others with it.
    afterPaint(() =>
      runChores(
        [
          // Record today's price for every unopened product on the sealed shelf
          // (the cards' half waits on the snapshot: DailyPriceRecorder below).
          ['sealed-prices', recordSealedPrices],
          // Top up today's exchange rates if the display currency needs any
          // (no-op when prices are shown in the currency Scryfall already quotes).
          ['rates', ensureRates],
          // Signed-in: start the sync engine (live push + outbox drain), then
          // refresh trade-match notifications (throttled).
          ['sync', initSyncEngine],
          ['matches', maybeFetchMatches],
          // Agent connections (Settings): no-op unless the pref is on.
          ['agent-bridge', initAgentBridge],
          // Trim the card-image cache back to this device's budget (Settings →
          // Card images); the service worker only enforces the build-time ceiling.
          ['image-cache', startImageCacheUpkeep],
          ['keep-storage', keepStorage],
          // Once per device: drop the trained data older versions cached.
          ['ocr-legacy-cache', clearLegacyOcrCache],
        ],
        logChoreError,
      ),
    );
  }, []);

  if (bootError) throw bootError;
  if (onboarded === null) return null; // brief: waiting on the onboarding flag
  if (!onboarded) {
    return (
      <Onboarding
        onDone={() => {
          void setSetting('onboardingComplete', true);
          // Stamped here, not lazily in useWhatsNew: this is the one moment
          // that unambiguously means "brand-new install, nothing to catch up
          // on" (see WhatsNewModal.tsx for the other half of this).
          void setSetting('lastSeenAppVersion', APP_VERSION);
          setOnboarded(true);
        }}
      />
    );
  }

  // AppShell lives inside the providers so it can use toasts for the card-data
  // update feedback (ToastProvider must be an ancestor of useToast).
  // CollectionSnapshotProvider is the one shared read of the user's own tables —
  // every ownership badge, placement pill, header value and the bell derive
  // from it (see db/collectionSnapshot.tsx).
  return (
    <ToastProvider>
      <GlobalSearchProvider>
        <CollectionSnapshotProvider>
          <AppShell />
          <DailyPriceRecorder />
        </CollectionSnapshotProvider>
      </GlobalSearchProvider>
    </ToastProvider>
  );
}

/**
 * Record today's price for every card in the collection and on the wishlist,
 * once the snapshot has read those tables (so the recorder doesn't read them
 * again). Once per launch; the recorder itself skips a day already done.
 */
function DailyPriceRecorder() {
  const { entries, wishes } = useCollectionSnapshot();
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || !entries || !wishes) return;
    ran.current = true;
    afterPaint(() => void recordCollectionPrices(entries, wishes));
  }, [entries, wishes]);
  return null;
}

function AppShell() {
  const [updateReload, setUpdateReload] = useState<(() => void) | null>(null);
  const [beaconUpdate, setBeaconUpdate] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const toast = useToast();
  const { pathname } = useLocation();
  const activeTab = tabFor(pathname);
  const {
    prompt: dataPrompt,
    downloading: updatingData,
    progress: dataProgress,
    epoch,
    applyUpdate: applyData,
    dismiss: dismissData,
  } = useCardDbUpdate();
  const whatsNew = useWhatsNew();

  useEffect(() => {
    initPwa({
      onNeedRefresh: (reload) => setUpdateReload(() => reload),
      onOfflineReady: () => setOfflineReady(true),
    });
  }, []);

  // Version beacon: the card-DB update check fetches the manifest on launch and
  // whenever the app returns to the foreground (PWAs resume from background for
  // days); it carries the latest app version. Nudge the SW too.
  useEffect(
    () =>
      onManifest((manifest) => {
        if (advertisesUpdate(manifest)) {
          setBeaconUpdate(true);
          void navigator.serviceWorker?.getRegistration().then((r) => r?.update());
        }
      }),
    [],
  );

  // A completed background card-data update bumps epoch. Just say so — the
  // run announces one whole-database change when it finishes (cardDb/sync.ts),
  // which re-fires every mounted live query, and anything cached refreshes on
  // the next query. No remount: the user may be mid-edit when the update lands.
  useEffect(() => {
    if (epoch > 0) toast('Card data updated');
  }, [epoch, toast]);

  const showUpdate = !!updateReload || beaconUpdate;
  // Beacon-only state means the new SW may not be installed yet — a plain
  // reload can't apply anything, so forceUpdate walks the full SW handshake.
  const applyUpdate = () => {
    setUpdating(true);
    if (updateReload) updateReload();
    else void forceUpdate();
  };
  const mb = (n: number) => Math.max(1, Math.round(n / 1e6));

  return (
    <div className="app-shell">
      {whatsNew && <WhatsNewModal entries={whatsNew.entries} onClose={whatsNew.dismiss} />}
      <GlobalSearchBar />
      {showUpdate && (
        <div className="banner banner-update" role="status">
          <span>A new version is available.</span>
          <button onClick={applyUpdate} disabled={updating}>
            {updating ? 'Updating…' : 'Update now'}
          </button>
        </div>
      )}
      {dataPrompt && !showUpdate && (
        <UpdatePrompt
          message={
            dataPrompt.kind === 'prices'
              ? `Updated card prices available (~${mb(dataPrompt.sizeBytes)} MB).`
              : `Card data update available (~${mb(dataPrompt.sizeBytes)} MB).`
          }
          busy={updatingData}
          progress={dataProgress}
          onAccept={applyData}
          onDecline={dismissData}
        />
      )}
      {updatingData && !dataPrompt && !showUpdate && (
        <div className="banner banner-syncing" role="status">
          <span className="banner-syncing-label">{dataProgress?.label ?? 'Updating card data…'}</span>
          <div className="progress">
            <div
              className="progress-bar"
              style={{ width: `${Math.round((dataProgress?.fraction ?? 0) * 100)}%` }}
            />
          </div>
        </div>
      )}
      {offlineReady && !showUpdate && !dataPrompt && (
        <div className="banner banner-offline" role="status" onAnimationEnd={() => setOfflineReady(false)}>
          Ready to work offline.
        </div>
      )}

      <AppHotkeys />

      <main className="app-main">
        {/* A screen that throws is replaced by an error panel in here; the
            search bar above and the tab bar below stay usable. */}
        <ErrorBoundary screen resetKey={pathname}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<Collection />} />
            <Route path="/collection" element={<Collection />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/tradelist" element={<Tradelist />} />
            <Route path="/sealed" element={<SealedProducts />} />
            <Route path="/import" element={<Import />} />
            <Route path="/export" element={<Export />} />
            {/* Decks, binders and boxes: one screen, three segments (they're all
                rows of the decks table — see deck/containers.ts). */}
            <Route path="/decks" element={<Containers kind="deck" />} />
            <Route path="/decks/:id" element={<ContainerDetail kind="deck" />} />
            <Route path="/decks/:id/analysis" element={<DeckAnalysisPage />} />
            <Route path="/binders" element={<Containers kind="binder" />} />
            <Route path="/binders/:id" element={<ContainerDetail kind="binder" />} />
            <Route path="/boxes" element={<Containers kind="box" />} />
            <Route path="/boxes/:id" element={<ContainerDetail kind="box" />} />
            <Route path="/trade" element={<Trade />} />
            <Route path="/history" element={<History />} />
            <Route path="/movers" element={<PriceMovers />} />
            <Route path="/spoilers" element={<Spoilers />} />
            <Route path="/about" element={<About />} />
            <Route path="/licenses" element={<Licenses />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/admin" element={<Admin />} />
            {/* /account was the old combined page; Settings absorbed it. */}
            <Route path="/account" element={<Navigate to="/settings" replace />} />
            <Route path="/community" element={<Community />} />
            <Route path="/community/:username" element={<Community />} />
            <Route path="/profile/:username" element={<Profile />} />
            <Route path="/profile/:username/deck/:deckId" element={<ProfileDeck />} />
            <Route path="/more" element={<More />} />
            <Route path="/edit-history" element={<EditHistory />} />
            <Route path="/conflicts" element={<FilingConflicts />} />
            {/* Dev harness for card scanning (S2) — deliberately not in the nav. */}
            <Route path="/scan-test" element={<ScanTest />} />
            {/* Curator for the starting-avatar list — also not in the nav. */}
            <Route path="/avatar-lab" element={<AvatarLab />} />
            <Route path="*" element={<Collection />} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>

      <nav className="tab-bar" aria-label="Primary">
        {PRIMARY_NAV.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={item.to === activeTab ? 'tab tab-active' : 'tab'}
            aria-current={item.to === activeTab ? 'page' : undefined}
          >
            <span className="tab-icon" aria-hidden>
              <Icon name={item.icon} size={22} />
            </span>
            <span className="tab-label">{item.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
