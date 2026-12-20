/** The signed-in session: a short-lived access token plus the shop being worked on. The refresh token is an httpOnly cookie. */
const TOKEN = "dk_token";
const WORKSPACE = "dk_ws";

type Listener = () => void;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((l) => l());

const read = (key: string) => (typeof window === "undefined" ? null : window.localStorage.getItem(key));
const write = (key: string, value: string | null) => {
  if (value) window.localStorage.setItem(key, value);
  else window.localStorage.removeItem(key);
};

export const auth = {
  token: () => read(TOKEN),
  workspaceId: () => read(WORKSPACE),
  /** Save a new access token without telling the screens: they keep working with the same login. */
  renew(token: string) {
    write(TOKEN, token);
  },
  signIn(token: string, workspaceId: string) {
    write(TOKEN, token);
    write(WORKSPACE, workspaceId);
    notify();
  },
  clear() {
    write(TOKEN, null);
    write(WORKSPACE, null);
    notify();
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
      // Signing out (or in) in another tab.
      if (e.key === TOKEN || e.key === WORKSPACE || e.key === null) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  },
  isSignedIn: () => Boolean(read(TOKEN) && read(WORKSPACE)),
};
