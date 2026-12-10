import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAccount } from '../account/useAccount.js';
import { useOwnAvatar } from '../account/ownProfile.js';
import { Avatar } from './Avatar.js';
import { Icon, type IconName } from './icons.js';
import { usePopover } from './usePopover.js';
import { plural } from '../util/format.js';

// The header avatar is the front door to everything "about you": your public
// Profile, your Settings (account, sync, data, preferences), and the About
// page. Clicking it opens this little menu instead of jumping straight to one
// page — Profile used to be buried two taps deep in Community.

export function AccountMenu() {
  const { session, phase, ended, pendingChanges, sync } = useAccount();
  const signedIn = !!session;
  const username = session?.username;
  const ownAvatar = useOwnAvatar(session);

  // Subtle sync indicator on the account button: green = synced, amber =
  // syncing or changes waiting (or the join-account decision pending, or a
  // first sync not finished), red = sync error. Signed out shows no dot at
  // all, unless the session was ended for the user: then it is red, because a
  // device that stopped syncing without saying so is the thing to avoid.
  const syncTone =
    sync.phase === 'error' ? 'err' : sync.phase === 'syncing' || pendingChanges > 0 || phase !== 'ready' ? 'busy' : 'ok';
  const syncLabel =
    sync.phase === 'error'
      ? 'sync problem'
      : sync.phase === 'syncing'
        ? 'syncing…'
        : pendingChanges > 0
          ? `${pendingChanges} ${plural(pendingChanges, 'change')} waiting to sync`
          : phase === 'deciding'
            ? 'sync setup pending'
            : phase !== 'ready'
              ? 'first sync not finished'
              : 'synced';
  const endedLabel = ended && !signedIn ? `signed out of ${ended.username}, sign in again to sync` : null;

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  usePopover(ref, open, () => setOpen(false));

  function go(to: string) {
    setOpen(false);
    navigate(to);
  }

  const items: { label: string; icon: IconName; to: string }[] = [
    ...(signedIn && username
      ? [{ label: 'Profile', icon: 'account' as IconName, to: `/profile/${encodeURIComponent(username)}` }]
      : []),
    { label: 'Settings', icon: 'settings', to: '/settings' },
    { label: 'About', icon: 'about', to: '/about' },
  ];

  return (
    <div className="account-menu" ref={ref}>
      <button
        className={signedIn && ownAvatar ? 'header-account header-account-avatar' : 'header-account'}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={
          signedIn
            ? `Account menu: signed in as ${username} (${syncLabel})`
            : endedLabel
              ? `Account menu: ${endedLabel}`
              : 'Account menu'
        }
        title={signedIn ? `Signed in as ${username} (${syncLabel})` : endedLabel ? `Account: ${endedLabel}` : 'Account'}
      >
        {signedIn && ownAvatar ? (
          <Avatar avatar={ownAvatar} username={username ?? ''} size={28} />
        ) : (
          <Icon name="account" size={22} />
        )}
        {signedIn && <span className={`header-account-dot header-account-dot-${syncTone}`} aria-hidden />}
        {endedLabel && <span className="header-account-dot header-account-dot-err" aria-hidden />}
      </button>
      {open && (
        <div className="options-pop account-menu-pop" role="menu" aria-label="Account menu">
          {signedIn && (
            <div className="account-menu-head">
              <span className="account-menu-name">{username}</span>
              <span className={`account-menu-sync account-menu-sync-${syncTone}`}>{syncLabel}</span>
            </div>
          )}
          {endedLabel && ended && (
            <div className="account-menu-head">
              <span className="account-menu-name">{ended.username}</span>
              <span className="account-menu-sync account-menu-sync-err">signed out, sign in again to sync</span>
            </div>
          )}
          {items.map((it) => (
            <button key={it.to} role="menuitem" className="options-item" onClick={() => go(it.to)}>
              <span className="options-icon" aria-hidden>
                <Icon name={it.icon} size={18} />
              </span>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
