import { useState } from 'preact/hooks';

const DISMISSED_KEY = 'chess-coach:home-screen-tip';
const REMIND_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

/** True when the app runs from the iPhone Home Screen (its own window, not a Safari tab). */
export function isHomeScreenApp(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

function isIPhoneSafari(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * Safari deletes a website's saved data after 7 days without a visit; apps added to the
 * Home Screen are exempt. This explains how to move the games there safely.
 */
export function HomeScreenTip(props: { hasGames: boolean }) {
  const [hidden, setHidden] = useState(() => {
    const at = Number(localStorage.getItem(DISMISSED_KEY) ?? 0);
    return Date.now() - at < REMIND_AFTER_MS;
  });
  if (hidden || isHomeScreenApp() || !isIPhoneSafari()) return null;

  function dismiss() {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    setHidden(true);
  }

  return (
    <div class="tip">
      <div class="label brass">Keep your games safe</div>
      <p>
        Safari deletes this site's saved games if you don't open it for 7 days. Apps on your Home Screen are kept. Tap the Share button,
        then <b>Add to Home Screen</b>, and use Chess Coach from there.
      </p>
      {props.hasGames && (
        <p class="muted">
          The Home Screen app has its own storage, so first make a backup (More → Back up all games), then open the new app and
          use More → Restore a backup.
        </p>
      )}
      <div class="tip-actions">
        {props.hasGames && (
          <a class="btn primary" href="#/more">
            Back up first
          </a>
        )}
        <button type="button" class="btn" onClick={dismiss}>
          Remind me later
        </button>
      </div>
    </div>
  );
}
