import { ServerAPI, ServerResponse } from "decky-frontend-lib";
import { Deal } from "../models/Deal";
import { Game } from "../models/Game";
import { SETTINGS, Setting } from "../utils/Settings";
import Storefronts from "../models/Storefront";
import { CACHE } from "../utils/Cache";

type Price = { amount: number; amountInt: number; currency: string }

interface DealResponse {
    id: string;
    deals: Deal[];
    historyLow?: { all?: Price | null; y1?: Price | null; m3?: Price | null } | null;
}

function normalizeForCompare(text: string): string {
    // Length-preserving: one character in, one character out
    return text.toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u2013\u2014\u2012]/g, "-")
}

/**
 * Drops the base game's name from the front of a DLC title:
 *   ("Cities: Skylines - 90's Pop Radio", "Cities: Skylines") -> "90's Pop Radio"
 * Leaves the title alone when it doesn't start with the game name.
 */
export function stripBaseGameName(title: string, baseName: string | undefined): string {
    const clean = title.replace(/[\u2122\u00ae\u00a9]/g, "").trim()
    const base = (baseName ?? "").replace(/[\u2122\u00ae\u00a9]/g, "").trim()
    if (!base) return clean
    const t = normalizeForCompare(clean)
    const b = normalizeForCompare(base)
    if (!t.startsWith(b)) return clean
    const rest = clean.slice(base.length)
    const separator = rest.match(/^\s*[-:|–—]+\s*/)
    if (!separator) return clean // e.g. "Cities: Skylines II" is not a DLC of "Cities: Skylines"
    const stripped = rest.slice(separator[0].length).trim()
    return stripped || clean
}

interface GameResponse {
    found: boolean;
    game: Game;
}

interface ServerResponseResult {
    body: string
}

/** One purchase option on a Steam store page (base game, Deluxe Edition, ...). */
export interface Edition {
    /** Name as Steam shows it, without the price */
    name: string
    /** Steam package (sub) ID, or null for the app itself */
    packageId: number | null
    /** IsThereAnyDeal game ID, or null when ITAD does not track this edition */
    itadId: string | null
}

/** What the price bar shows for one edition. */
export interface EditionPrice {
    edition: Edition
    deal: Deal | null
    /** Set when there is no deal to show: "not tracked", "no deals found", ... */
    message: string | null
}

/** A DLC that is discounted somewhere right now. */
export interface DlcSale {
    steamAppId: number
    itadId: string
    deal: Deal
    /** Filled in by getDlcNames */
    name?: string
}

interface SteamSub {
    packageid: number
    option_text?: string
    is_free_license?: boolean
}

interface SteamPackageGroup {
    subs?: SteamSub[]
    is_recurring_subscription?: string | boolean
}

const STEAM_SHOP_ID_ITAD = 61

/** Packages Steam lists on store pages that aren't for personal purchase (e.g. internet cafés). */
const NON_CONSUMER_PACKAGE_RE = /\bcommercial\s+licen[cs]e\b/i

/**
 * Turns Steam's option_text into an edition name. Examples of the raw value:
 *   'Flintlock: The Siege of Dawn - <span class="discount_original_price">$39.99</span> $9.99'
 *   'Flintlock – Deluxe Edition - $44.99'
 */
export function editionNameFromOptionText(optionText: string): string {
    let text = optionText.replace(/<span[^>]*discount_original_price[^>]*>[\s\S]*?<\/span>/gi, "")
    text = text.replace(/<[^>]+>/g, "")
    text = text.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    const lastSeparator = text.lastIndexOf(" - ")
    if (lastSeparator > 0) text = text.slice(0, lastSeparator)
    return text.replace(/\s+/g, " ").trim()
}

export let isThereAnyDealService: IsThereAnyDealService

export class IsThereAnyDealService {
  private readonly serverAPI: ServerAPI;
  // I know this basically does nothing, but it makes me feel better
  private readonly notWhatYouThinkItIs = "T1dabE4yUTRObVUxWldWaE9HUTJaVFF5TkRCbFpXVmpaR1UzWVdRME0yVTRNbVF3Wldaa01nPT0="

  constructor(serverAPI: ServerAPI) {
    this.serverAPI = serverAPI;
  }

  static init(serverAPI: ServerAPI) {
    isThereAnyDealService = new IsThereAnyDealService(serverAPI);
  }

  public getIsThereAnyDealGameFromSteamAppId = async (appId:string): Promise<Game> => {
    const gameCacheKeyBase = "steamAppIdToItadGame-"

    // Check if game exists in cache if so return it
    const game = await CACHE.loadValue(gameCacheKeyBase + appId)
    if(game) return game;

    // Get the isThereAnyDeal gameID from a steam appId
    const serverResponseGameId: ServerResponse<ServerResponseResult> =
                    await this.serverAPI.fetchNoCors<ServerResponseResult>(
                        `https://api.isthereanydeal.com/games/lookup/v1?key=${atob(atob(this.notWhatYouThinkItIs))}&appid=${appId}`,
                        {
                            method: 'GET',
                        }
                    );
    
    
    if(!serverResponseGameId.success) throw new Error("Game does not exist on IsThereAnyDeal")
    const gameResponse: GameResponse = JSON.parse(serverResponseGameId.result.body) 

    // Save game to cache to minimize API calls
    CACHE.setValue(gameCacheKeyBase + appId, gameResponse.game)

    return gameResponse.game
  }


  public getBestDealForGameId = async (gameId: string): Promise<Deal> => {
    const deals = await this.getBestDealsForGameIds([gameId])
    const deal = deals.get(gameId)
    if (!deal) throw new Error("No deals found")
    return deal
  }

  /** Best deal per ITAD game ID, in one request. Games without an allowed deal are left out. */
  public getBestDealsForGameIds = async (gameIds: string[]): Promise<Map<string, Deal>> => {
    const result = new Map<string, Deal>()
    if (gameIds.length === 0) return result

    const country: string = await SETTINGS.load(Setting.COUNTRY)
    const allowVouchersInPrices = await SETTINGS.load(Setting.ALLOW_VOUCHERS_IN_PRICES)

    const serverResponseDeals: ServerResponse<ServerResponseResult> =
        await this.serverAPI.fetchNoCors<ServerResponseResult>(
        `https://api.isthereanydeal.com/games/prices/v2?key=${atob(atob(this.notWhatYouThinkItIs))}&country=${country}&nondeals=true&vouchers=${allowVouchersInPrices}`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            //@ts-ignore
            json: gameIds,
        }
    );

    if(!serverResponseDeals.success) throw new Error("IsThereAnyDeal is unavailable")
    const dealResponse: DealResponse[] = JSON.parse(serverResponseDeals.result.body)

    const enabledIds = await Storefronts.getEnabledStorefronts().then(storefronts => new Set(storefronts.map(key => Storefronts.meta[key].id)));

    for (const game of dealResponse) {
        const best = this.pickBestDeal(game.deals ?? [], enabledIds)
        if (!best) continue
        // Historical low among allowed stores; ITAD's overall low as a fallback
        let low: Price | null = null
        for (const deal of game.deals ?? []) {
            if (!this.isDealAllowed(deal, enabledIds) || !deal.storeLow) continue
            if (!low || deal.storeLow.amount < low.amount) low = deal.storeLow
        }
        best.lowestEver = low ?? game.historyLow?.all ?? null
        result.set(game.id, best)
    }
    return result
  }

  /** Lowest allowed price; if Steam ties with the lowest, prefer Steam. */
  private pickBestDeal(deals: Deal[], enabledIds: Set<number>): Deal | null {
    let lowestPriceDeal: Deal | null = null;
    let steamDeal: Deal | null = null;
    const STEAM_SHOP_ID = Storefronts.meta.Steam.id;

    for (const deal of deals) {
        // store steamDeal regardless for tie-break logic
        if (deal.shop.id === STEAM_SHOP_ID) {
            steamDeal = deal
        }
        if (!this.isDealAllowed(deal, enabledIds)) {
            continue
        }
        if (!lowestPriceDeal || deal.price.amount < lowestPriceDeal.price.amount) {
            lowestPriceDeal = deal;
        }
    }

    if (!lowestPriceDeal) return null
    if (steamDeal && steamDeal.price.amount === lowestPriceDeal.price.amount) {
        return steamDeal
    }
    return lowestPriceDeal
  }

  /**
   * The editions sold on a Steam store page, each matched to its IsThereAnyDeal game.
   * Falls back to just the app when Steam lists no purchase options.
   */
  private steamAppData = new Map<string, Promise<any | null>>()
  private dlcSales = new Map<string, { at: number; request: Promise<DlcSale[]> }>()
  private itadTitles = new Map<string, string>()

  /** Steam's store data for an app (name, package_groups, dlc), fetched once per app. */
  public getSteamAppData = (appId: string): Promise<any | null> => {
    const existing = this.steamAppData.get(appId)
    if (existing) return existing
    const request = (async () => {
      try {
        const country: string = (await SETTINGS.load(Setting.COUNTRY)) || "US"
        const steamResponse: ServerResponse<ServerResponseResult> =
          await this.serverAPI.fetchNoCors<ServerResponseResult>(
            `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&cc=${encodeURIComponent(country.toLowerCase())}`,
            { method: 'GET' }
          )
        if (!steamResponse.success) return null
        const body = JSON.parse(steamResponse.result.body)
        return body?.[appId]?.success ? body[appId].data : null
      } catch (e) {
        return null
      }
    })()
    this.steamAppData.set(appId, request)
    // Don't keep failures around: a later visit should try again
    request.then((data) => { if (!data) this.steamAppData.delete(appId) })
    return request
  }

  /** Steam shop IDs ("app/123", "sub/456") to ITAD game IDs, in chunks. */
  private lookupSteamShopIds = async (shopIds: string[]): Promise<Record<string, string | null>> => {
    const mapping: Record<string, string | null> = {}
    for (let i = 0; i < shopIds.length; i += 100) {
      const chunk = shopIds.slice(i, i + 100)
      try {
        const lookupResponse: ServerResponse<ServerResponseResult> =
          await this.serverAPI.fetchNoCors<ServerResponseResult>(
            `https://api.isthereanydeal.com/lookup/id/shop/${STEAM_SHOP_ID_ITAD}/v1?key=${atob(atob(this.notWhatYouThinkItIs))}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              //@ts-ignore
              json: chunk,
            }
          )
        if (lookupResponse.success) Object.assign(mapping, JSON.parse(lookupResponse.result.body) ?? {})
      } catch (e) {
        // leave this chunk unmapped
      }
    }
    return mapping
  }

  /**
   * DLC of an app that is on sale somewhere right now (its lowest allowed price is a
   * discount), biggest discount first. Names are not included: see getDlcNames.
   */
  public getDlcSales = (appId: string): Promise<DlcSale[]> => {
    const existing = this.dlcSales.get(appId)
    // Sale prices change, so the list is reused for 30 minutes at most
    if (existing && Date.now() - existing.at < 30 * 60 * 1000) return existing.request
    const request = (async () => {
      const data = await this.getSteamAppData(appId)
      const dlcIds: number[] = Array.isArray(data?.dlc) ? data.dlc : []
      if (dlcIds.length === 0) return []

      const mapping = await this.lookupSteamShopIds(dlcIds.map((id) => "app/" + id))
      const itadToSteam = new Map<string, number>()
      for (const id of dlcIds) {
        const itadId = mapping["app/" + id]
        if (itadId && !itadToSteam.has(itadId)) itadToSteam.set(itadId, id)
      }

      const ids = [...itadToSteam.keys()]
      const sales: DlcSale[] = []
      for (let i = 0; i < ids.length; i += 50) {
        const deals = await this.getBestDealsForGameIds(ids.slice(i, i + 50))
        for (const [itadId, deal] of deals) {
          if ((deal.cut ?? 0) > 0) sales.push({ steamAppId: itadToSteam.get(itadId)!, itadId, deal })
        }
      }
      sales.sort((a, b) => (b.deal.cut - a.deal.cut) || (a.deal.price.amount - b.deal.price.amount))
      return sales
    })()
    this.dlcSales.set(appId, { at: Date.now(), request })
    request.catch(() => this.dlcSales.delete(appId))
    return request
  }

  /** Fills in DLC names from IsThereAnyDeal, a few requests at a time, cached per game. */
  public getDlcNames = async (sales: DlcSale[], baseAppId?: string): Promise<DlcSale[]> => {
    const baseName: string | undefined = baseAppId ? (await this.getSteamAppData(baseAppId))?.name : undefined
    const missing = sales.filter((sale) => !this.itadTitles.has(sale.itadId))
    for (let i = 0; i < missing.length; i += 4) {
      await Promise.all(missing.slice(i, i + 4).map(async (sale) => {
        try {
          const infoResponse: ServerResponse<ServerResponseResult> =
            await this.serverAPI.fetchNoCors<ServerResponseResult>(
              `https://api.isthereanydeal.com/games/info/v2?key=${atob(atob(this.notWhatYouThinkItIs))}&id=${encodeURIComponent(sale.itadId)}`,
              { method: 'GET' }
            )
          if (infoResponse.success) {
            const info = JSON.parse(infoResponse.result.body)
            if (info?.title) this.itadTitles.set(sale.itadId, String(info.title))
          }
        } catch (e) {
          // name stays unknown
        }
      }))
    }
    return sales.map((sale) => {
      const title = this.itadTitles.get(sale.itadId)
      return { ...sale, name: title ? stripBaseGameName(title, baseName) : `DLC ${sale.steamAppId}` }
    })
  }

  public getEditionsForSteamAppId = async (appId: string): Promise<Edition[]> => {
    const cacheKey = "steamAppIdToEditions-" + appId
    const cached = await CACHE.loadValue(cacheKey)
    if (cached) return cached

    const editions: Edition[] = []

    // 1. Purchase options from Steam
    const data = await this.getSteamAppData(appId)
    if (data) {
      const groups: SteamPackageGroup[] = data.package_groups ?? []
      const seenPackages = new Set<number>()
      for (const group of groups) {
        const recurring = group.is_recurring_subscription === true || group.is_recurring_subscription === "true"
        if (recurring) continue
        for (const sub of group.subs ?? []) {
          if (sub.is_free_license || seenPackages.has(sub.packageid)) continue
          seenPackages.add(sub.packageid)
          const name = editionNameFromOptionText(sub.option_text ?? "") || data.name || `Package ${sub.packageid}`
          if (NON_CONSUMER_PACKAGE_RE.test(name)) continue
          editions.push({ name, packageId: sub.packageid, itadId: null })
        }
      }
      if (editions.length === 0 && data.name) {
        editions.push({ name: data.name, packageId: null, itadId: null })
      }
    }

    // 2. Match the app and every package to IsThereAnyDeal in one request
    const shopIds = ["app/" + appId, ...editions.filter(e => e.packageId !== null).map(e => "sub/" + e.packageId)]
    const mapping = await this.lookupSteamShopIds(shopIds)

    const appItadId = mapping["app/" + appId] ?? null
    if (editions.length === 0) {
      // No purchase options from Steam: behave like the original single-price plugin
      if (appItadId) {
        editions.push({ name: "", packageId: null, itadId: appItadId })
      } else {
        const game = await this.getIsThereAnyDealGameFromSteamAppId(appId)
        editions.push({ name: game.title, packageId: null, itadId: game.id })
      }
    } else {
      for (const edition of editions) {
        edition.itadId = edition.packageId === null ? appItadId : (mapping["sub/" + edition.packageId] ?? null)
      }
      // A package of the base game often maps to the same ITAD entry as the app: keep the first only
      const seen = new Set<string>()
      const deduped: Edition[] = []
      for (const edition of editions) {
        if (edition.itadId && seen.has(edition.itadId)) continue
        if (edition.itadId) seen.add(edition.itadId)
        deduped.push(edition)
      }
      // If Steam's base package isn't mapped but the app is, the first option is the base game
      if (deduped.length > 0 && !deduped[0].itadId && appItadId && !seen.has(appItadId)) {
        deduped[0].itadId = appItadId
      }
      // Base game (the app's own ITAD entry) first
      deduped.sort((a, b) => Number(b.itadId === appItadId && !!appItadId) - Number(a.itadId === appItadId && !!appItadId))
      editions.splice(0, editions.length, ...deduped)
    }

    CACHE.setValue(cacheKey, editions)
    return editions
  }

  /** Editions with their best deal, in display order. */
  public getEditionPrices = async (appId: string): Promise<EditionPrice[]> => {
    const editions = await this.getEditionsForSteamAppId(appId)
    const ids = editions.map(e => e.itadId).filter((id): id is string => !!id)
    const deals = await this.getBestDealsForGameIds(ids)
    return editions.map(edition => {
      if (!edition.itadId) return { edition, deal: null, message: "not tracked by IsThereAnyDeal" }
      const deal = deals.get(edition.itadId) ?? null
      return { edition, deal, message: deal ? null : "no deals found" }
    })
  }

    /**
     * Checks if a deal is allowed based on the allowed storefronts, only allow deals where the DRM matches one of the enabled storefronts.
     *
     * @param deal - the deal with DRM info
     * @param enabledIds - the set of enabled storefronts
     * @returns true if the deal is allowed, false otherwise
     */
    private isDealAllowed(deal: Deal, enabledIds: Set<number>): boolean {
        // If no storefronts settings found, allow all
        if (!enabledIds || enabledIds.size === 0) {
            return true;
        }

        // If DRM is empty or missing, assume the key is specific to the shop that provided it
        if (!deal.drm || deal.drm.length === 0) {
            const shopId = Number(deal.shop.id);
            return enabledIds.has(shopId);
        }

        // collect DRM ids present on the deal and check for any match with enabled ids
        for (const drm of deal.drm) {
            const drmId = Number(drm.id);
            if (enabledIds.has(drmId)) {
                return true;
            }
        }

        return false;
    }


}
