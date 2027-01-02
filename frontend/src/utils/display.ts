/** What kind of screen this page is on. */

/** The browser of kiosk mode, on a display plugged into the pFMS computer
 *  (src/kioskFiles.ts starts it with this). */
export const IS_WIRED = new URLSearchParams(window.location.search).get('display') === 'wired';

/** A TV nobody can click on: the admin page's list of displays sets it. */
export const IS_DISPLAY = !!window.__isCastReceiver || IS_WIRED;
