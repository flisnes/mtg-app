// User-facing changelog for the "What's changed" popup (WhatsNewModal.tsx).
// Short, plain-spoken entries — not the fuller writeups in CHANGELOG.md at the
// repo root. Only versions from 0.98.0 onward are listed: every install still
// in the wild is already past that point, so nothing older needs a place here.
//
// Add an entry here on every version bump, same as CHANGELOG.md (see
// CLAUDE.md's Conventions section) — otherwise the popup silently has nothing
// to say about that release. Always at the top of CHANGELOG_RECENT; when that
// list grows past about fifteen, move the tail into changelogArchive.ts.
import { isNewer } from './appUpdate.js';

export type ChangeKind = 'added' | 'changed' | 'fixed' | 'removed';

interface ChangelogChange {
  kind: ChangeKind;
  text: string;
}

export interface ChangelogEntry {
  version: string;
  changes: ChangelogChange[];
}

/**
 * The newest releases, bundled with the app. This is all the popup ever needs
 * from a device that updates normally: it only has to cover the gap between
 * the version a phone last saw and this one.
 *
 * Everything older lives in changelogArchive.ts and is fetched on demand, so
 * a changelog that grows every week stops growing the chunk every phone
 * downloads on first load.
 */
export const CHANGELOG_RECENT: ChangelogEntry[] = [
  {
    version: '0.202.11',
    changes: [
      {
        kind: 'changed',
        text: 'Signing in on a device that holds only deck folders, card rules or history now asks before your account replaces them. It used to download the account without asking and keep the old rows where no other device saw them.',
      },
    ],
  },
  {
    version: '0.202.10',
    changes: [
      {
        kind: 'fixed',
        text: 'Signing in again after "Delete all my data" now brings your collection back from your account. It used to stay empty.',
      },
      {
        kind: 'fixed',
        text: 'A sign-in that loses its connection half way leaves you signed out with your cards untouched. It no longer offers to replace everything on this device.',
      },
      {
        kind: 'changed',
        text: 'If the server ends your session, the app now shows you as signed out and says so, with a red dot on the account button. Sign in again to keep syncing.',
      },
    ],
  },
  {
    version: '0.202.9',
    changes: [
      {
        kind: 'fixed',
        text: 'A card data update now shows up in a search you already have open and on the Spoilers page, without retyping or leaving the page.',
      },
      {
        kind: 'fixed',
        text: 'Pressing Check now in Settings while an update is already downloading no longer fetches everything twice.',
      },
    ],
  },
  {
    version: '0.202.8',
    changes: [
      {
        kind: 'fixed',
        text: 'A damaged Cardmarket or CardTrader order file can no longer freeze the app. Order files are read in the background, and a bad one gets a short message.',
      },
    ],
  },
  {
    version: '0.202.7',
    changes: [
      {
        kind: 'fixed',
        text: 'Typing a search term like mv>= or pow<= no longer empties the list for a keystroke while the number is still missing.',
      },
    ],
  },
  {
    version: '0.202.6',
    changes: [
      {
        kind: 'fixed',
        text: 'The value of a deck now matches between its header, the Decks list and its value chart. The list and the chart used to count the Considering pile.',
      },
      {
        kind: 'fixed',
        text: 'Quick-add buttons on search results only offer zones the card can go to: +Cmdr for a card that can be your commander, +Token for tokens.',
      },
    ],
  },
  {
    version: '0.202.5',
    changes: [
      {
        kind: 'fixed',
        text: 'A reply from the server that is not what it should be (a Wi-Fi sign-in page answering in its place, say) now shows one clear message instead of a raw error or a broken screen. Sync keeps your changes and retries.',
      },
    ],
  },
  {
    version: '0.202.4',
    changes: [
      {
        kind: 'changed',
        text: 'A failed startup now says which part failed (storage, card data or settings), with Retry and Copy diagnostics.',
      },
      {
        kind: 'fixed',
        text: 'Tapping Download twice during first setup no longer starts the download twice.',
      },
    ],
  },
  {
    version: '0.202.3',
    changes: [
      {
        kind: 'changed',
        text: "The scanner's text reader now ships with the app instead of loading from the trade server. After the first scan it also works offline.",
      },
      {
        kind: 'changed',
        text: "An old 23 MB copy of the reader's data is cleared from this device's storage.",
      },
    ],
  },
  {
    version: '0.202.2',
    changes: [
      {
        kind: 'fixed',
        text: 'A screen that hits an error no longer takes the whole app down: the search bar and the tabs keep working, and leaving the screen clears it.',
      },
      {
        kind: 'fixed',
        text: "Startup no longer sticks on \"Checking for card data…\" when the browser's storage will not open. You get the error and a Retry button.",
      },
      {
        kind: 'changed',
        text: 'The app asks the browser not to clear its storage when the device runs low on space. Firefox asks you first.',
      },
    ],
  },
  {
    version: '0.202.1',
    changes: [
      {
        kind: 'fixed',
        text: 'A badly formed message can no longer stop the trade server and drop the trades in progress.',
      },
      {
        kind: 'fixed',
        text: 'A card copy with an unknown language code no longer breaks the screen it appears on.',
      },
    ],
  },
  {
    version: '0.202.0',
    changes: [
      {
        kind: 'added',
        text: 'A server admin panel behind Settings, visible to the operator account only: accounts as metadata, live trade sessions, and the health of the price archive.',
      },
    ],
  },
  {
    version: '0.201.5',
    changes: [
      {
        kind: 'changed',
        text: 'The app now looks up the trade and sync server address when it starts instead of carrying it inside the app, so a server move no longer needs an app update.',
      },
    ],
  },
  {
    version: '0.201.4',
    changes: [
      {
        kind: 'added',
        text: 'Settings → Prices → "Show prices on grid tiles" puts a small price chip on every tile, next to the copy count. Off by default.',
      },
    ],
  },
  {
    version: '0.201.3',
    changes: [
      {
        kind: 'changed',
        text: "A copy's traits read the same way everywhere now (condition, Foil, language, Signed), deck search results name the zone like the deck page does, deleting a container asks the same question from its page and its list, and the goblin-mode card back and history event sheets have a close button.",
      },
    ],
  },
];

/**
 * Can the bundled slice alone answer "what changed since `seen`"? False for a
 * device that skipped back past its oldest entry, and for one with no baseline
 * at all — both need the archive.
 */
export function recentCovers(seen: string | undefined): boolean {
  const oldest = CHANGELOG_RECENT.at(-1);
  return seen !== undefined && oldest !== undefined && !isNewer(oldest.version, seen);
}

/**
 * Every entry, newest first, pulling the archive chunk in. Only worth calling
 * for the full history (the About page) or for a device that skipped so many
 * releases that CHANGELOG_RECENT can't cover the gap.
 */
export async function loadChangelog(): Promise<ChangelogEntry[]> {
  const { CHANGELOG_ARCHIVE } = await import('./changelogArchive.js');
  return [...CHANGELOG_RECENT, ...CHANGELOG_ARCHIVE];
}
