import { Navigation, staticClasses } from 'decky-frontend-lib';
import { useEffect, useState } from 'react'
import { isThereAnyDealService } from '../service/IsThereAnyDealService';
import { EditionPrice, DlcSale } from '../service/IsThereAnyDealService';
import { CACHE } from '../utils/Cache';
import { SETTINGS, Setting } from '../utils/Settings';
import { formatDeal, PriceDisplay } from '../utils/formatDeal';

/** How long each edition stays on screen when a page sells several */
const ROTATE_MS = 4000
/** At most this many on-sale DLC join the rotation; the Quick Access panel lists all */
const MAX_DLC_IN_BAR = 5

type BarItem =
  | { kind: "edition"; price: EditionPrice }
  | { kind: "dlc"; sale: DlcSale }

function formatPrice(price: EditionPrice, multiple: boolean, display: PriceDisplay): string {
  if (!price.deal) {
    // Single edition: same wording as the original plugin
    if (!multiple) return price.message === "no deals found" ? "No deals found" : "Game does not exist on IsThereAnyDeal"
    return `${price.edition.name}: ${price.message}`
  }
  return formatDeal(price.deal, display)
}

const PriceComparison = () => {
  const [appId, setAppid] = useState<string>()
  const [prices, setPrices] = useState<BarItem[]>([])
  const [index, setIndex] = useState(0)
  const [label, setLabel] = useState("")
  const [isVisible, setIsVisible] = useState(false)
  const [paddingBottom, setPaddingBottom] = useState(SETTINGS.defaults.paddingBottom)
  const [fontSize, setFontSize] = useState(SETTINGS.defaults.fontSize)
  const [display, setDisplay] = useState<PriceDisplay>(SETTINGS.defaults.priceDisplay)

  useEffect(() => {
    function loadAppId() {
      CACHE.loadValue(CACHE.APP_ID_KEY).then(setAppid);
      SETTINGS.load(Setting.PADDING_BOTTOM).then(setPaddingBottom)
      SETTINGS.load(Setting.FONTSIZE).then(setFontSize)
      SETTINGS.load(Setting.PRICE_DISPLAY).then((v) => v && setDisplay(v))
    }
    loadAppId();
    CACHE.subscribe("PriceComparison", loadAppId);

    return () => {
      CACHE.unsubscribe("PriceComparison");
    };
  }, []);

  // Look up every edition on the page when the game changes
  useEffect(() => {
    let cancelled = false
    setPrices([])
    setIndex(0)
    if (!appId) {
      setIsVisible(false)
      return
    }
    // On-sale DLC join after the editions, once they are known; never blocks the price
    const addDlc = async (editionPrices: EditionPrice[]) => {
      if ((await SETTINGS.load(Setting.INCLUDE_DLC)) === false) return
      const sales = await isThereAnyDealService.getDlcSales(appId)
      if (cancelled || sales.length === 0) return
      const named = await isThereAnyDealService.getDlcNames(sales.slice(0, MAX_DLC_IN_BAR), appId)
      if (cancelled) return
      setPrices([
        ...editionPrices.map((price): BarItem => ({ kind: "edition", price })),
        ...named.map((sale): BarItem => ({ kind: "dlc", sale })),
      ])
    }

    isThereAnyDealService.getEditionPrices(appId)
      .then((result) => {
        if (cancelled) return
        if (result.length === 0) throw new Error("No deals found")
        setPrices(result.map((price) => ({ kind: "edition", price })))
        setIsVisible(true)
        return addDlc(result)
      })
      .catch((error: Error) => {
        if (cancelled) return
        setPrices([])
        setLabel(error.message)
        setIsVisible(true)
      })
    return () => { cancelled = true }
  }, [appId])

  // Rotate through the editions, base game first
  useEffect(() => {
    if (prices.length <= 1) return
    const timer = setInterval(() => setIndex((i) => (i + 1) % prices.length), ROTATE_MS)
    return () => clearInterval(timer)
  }, [prices])

  const item: BarItem | undefined = prices[index]
  const multiple = prices.length > 1
  const editionCount = prices.filter((p) => p.kind === "edition").length
  const current: EditionPrice | undefined = item?.kind === "edition" ? item.price : undefined
  const sale: DlcSale | undefined = item?.kind === "dlc" ? item.sale : undefined
  let editionLine = ""
  let priceLine = label
  if (current) {
    editionLine = multiple && current.deal ? current.edition.name : ""
    priceLine = formatPrice(current, editionCount > 1 || multiple, display)
  } else if (sale) {
    editionLine = `DLC: ${sale.name ?? sale.steamAppId}`
    priceLine = formatDeal(sale.deal, display, true)
  }
  const counter = multiple ? ` (${index + 1}/${prices.length})` : ""
  
  return (
    <div
    className={staticClasses.PanelSectionTitle}

    onClick={async () => {
      const url = current?.deal?.url ?? sale?.deal.url
      url && Navigation.NavigateToExternalWeb(url)
    }}
    
    style={{
      // Right edge fixed just left of the footer button hints; extra width grows to the left only
      boxSizing: "border-box",
      minWidth: 420,
      width: "max-content",
      maxWidth: "calc(50% + 162px)",
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      flexWrap: "nowrap",
      paddingLeft: 16,
      paddingRight: 16,
      paddingTop: 7,
      paddingBottom: paddingBottom,
      fontSize: fontSize,
      zIndex: 7002, // volume bar is 7000
      position: "fixed",
      bottom: 0, // position at the bottom of the screen
      right: "calc(50% - 178px)", // 32px left of where the original centered 420px bar ended, clear of the button hints
      transform: `translateY(${isVisible ? 0 : 100}%)`, // slide up or down based on appId
      transition: "transform 0.22s cubic-bezier(0, 0.73, 0.48, 1)",
    }}>
      {editionLine && (
        <span style={{ flexShrink: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", opacity: 0.8 }}>
          {editionLine}
        </span>
      )}
      {editionLine && <span style={{ flexShrink: 0, opacity: 0.8, margin: "0 0.5em" }}>·</span>}
      <span style={{ flexShrink: 0, whiteSpace: "nowrap" }}>{priceLine}{counter}</span>
    </div> 
  )
  
}

export default PriceComparison