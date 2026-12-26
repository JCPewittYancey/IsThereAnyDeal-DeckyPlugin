import { ServerAPI } from "decky-frontend-lib"
import { CACHE } from "../utils/Cache"


/*
 * Works out which game's store page is open, so PriceComparison can show its deal.
 *
 * The old version asked Steam's CEF debugger (localhost:8080/json) for a tab whose
 * URL contained store.steampowered.com. Since late 2026 SteamOS no longer lists the
 * store under that URL (it reports https://steamloopback.host/index.html), so the
 * plugin never found a store page. See issues #20 and #22.
 *
 * This version listens to Steam's own store browser instead:
 * SteamUIStore.WindowStore.GamepadUIMainWindowInstance.m_StoreBrowser exposes
 * StartLoadingCallbacks and FinishedRequestCallbacks, which are called with the
 * real store URL first on every navigation (links, steam://openurl, Back).
 * Approach taken from Unifideck's store ribbon, verified on-device 2026-10-02.
 *
 * Steam creates the store browser lazily and rebuilds it (and the window) after a
 * UI restart, so a once-a-second check re-attaches when either object changes.
 */

type CallbackList<Args extends unknown[]> = {
    Register: (callback: (...args: Args) => void) => { Unregister: () => void }
}

type StoreBrowser = {
    m_URL?: string
    FinishedRequestCallbacks?: CallbackList<[string, string]>
    StartLoadingCallbacks?: CallbackList<[string, boolean]>
}

type RouterHistory = {
    location?: { pathname?: string }
    listen?: (listener: (update: unknown) => void) => (() => void) | undefined
}

type MainWindow = {
    m_StoreBrowser?: StoreBrowser
    m_history?: RouterHistory
}

const STORE_ROUTE = "/steamweb"
const STORE_APP_URL_RE = /^https:\/\/store\.steampowered\.com\/app\/(\d+)(?:[/?#]|$)/
const ATTACH_CHECK_MS = 1000

function mainWindow(): MainWindow | undefined {
    try {
        return (window as any).SteamUIStore?.WindowStore?.GamepadUIMainWindowInstance ?? undefined
    } catch {
        return undefined
    }
}

function pathnameOf(update: unknown): string {
    const u = update as { pathname?: string; location?: { pathname?: string } } | undefined
    return u?.location?.pathname ?? u?.pathname ?? ""
}

function appIdFromUrl(url: unknown): string {
    if (typeof url !== "string") return ""
    const match = STORE_APP_URL_RE.exec(url)
    return match ? match[1] : ""
}

// serverApi is kept in the signature so index.tsx does not change.
export function patchStore(_serverApi: ServerAPI): () => void {
    let win: MainWindow | undefined
    let browser: StoreBrowser | undefined
    let registrations: Array<{ Unregister: () => void }> = []
    let stopHistoryListener: (() => void) | undefined
    let inStore = false

    const setAppId = (appId: string) => CACHE.setValue(CACHE.APP_ID_KEY, appId)

    const onStoreNavigate = (url: unknown) => {
        // Ignore late callbacks after leaving the store, so the bar never shows elsewhere
        if (!inStore) {
            setAppId("")
            return
        }
        setAppId(appIdFromUrl(url))
    }

    const unregisterBrowser = () => {
        for (const registration of registrations) {
            try { registration.Unregister() } catch { /* browser already gone */ }
        }
        registrations = []
        browser = undefined
    }

    const ensureBrowserRegistered = () => {
        const next = win?.m_StoreBrowser
        if (!next || next === browser) return
        unregisterBrowser()
        browser = next

        if (typeof next.StartLoadingCallbacks?.Register === "function") {
            registrations.push(next.StartLoadingCallbacks.Register((url) => onStoreNavigate(url)))
        }
        if (typeof next.FinishedRequestCallbacks?.Register === "function") {
            registrations.push(next.FinishedRequestCallbacks.Register((url) => onStoreNavigate(url)))
        }
        if (registrations.length === 0) {
            console.warn("[IsThereAnyDeal] Steam's store browser has no navigation callbacks; store detection is off")
        }
        // A store page that was already open before we registered
        if (inStore) onStoreNavigate(next.m_URL)
    }

    const onRoute = (pathname: string) => {
        if (pathname.startsWith(STORE_ROUTE)) {
            inStore = true
            ensureBrowserRegistered()
            onStoreNavigate(browser?.m_URL)
        } else {
            inStore = false
            setAppId("")
        }
    }

    const ensureAttached = () => {
        const current = mainWindow()
        if (!current) return
        if (current !== win) {
            stopHistoryListener?.()
            stopHistoryListener = undefined
            unregisterBrowser()
            win = current
            const history = current.m_history
            if (typeof history?.listen === "function") {
                stopHistoryListener = history.listen((update) => onRoute(pathnameOf(update))) ?? undefined
            }
            onRoute(history?.location?.pathname ?? "")
        }
        else if (!stopHistoryListener) {
            // No history listener available: fall back to polling the route
            const pathname = current.m_history?.location?.pathname ?? ""
            if (pathname.startsWith(STORE_ROUTE) !== inStore) onRoute(pathname)
        }
        ensureBrowserRegistered()
    }

    ensureAttached()
    const watchdog = setInterval(ensureAttached, ATTACH_CHECK_MS)

    return () => {
        clearInterval(watchdog)
        stopHistoryListener?.()
        unregisterBrowser()
        inStore = false
        setAppId("")
    }
}
