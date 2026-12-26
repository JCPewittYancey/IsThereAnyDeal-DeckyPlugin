import { Navigation, staticClasses } from 'decky-frontend-lib';
import { useEffect, useState } from 'react'
import { isThereAnyDealService } from '../service/IsThereAnyDealService';
import { EditionPrice } from '../service/IsThereAnyDealService';
import { CACHE } from '../utils/Cache';
import { SETTINGS, Setting } from '../utils/Settings';

/** How long each edition stays on screen when a page sells several */
const ROTATE_MS = 4000

function formatPrice(price: EditionPrice, multiple: boolean): string {
  if (!price.deal) {
    // Single edition: same wording as the original plugin
    if (!multiple) return price.message === "no deals found" ? "No deals found" : "Game does not exist on IsThereAnyDeal"
    return `${price.edition.name}: ${price.message}`
  }
  const { shop, price: amount } = price.deal
  return `Lowest price on ${shop.name}: ${amount.currency} ${amount.amount}`
}

const PriceComparison = () => {
  const [appId, setAppid] = useState<string>()
  const [prices, setPrices] = useState<EditionPrice[]>([])
  const [index, setIndex] = useState(0)
  const [label, setLabel] = useState("")
  const [isVisible, setIsVisible] = useState(false)
  const [paddingBottom, setPaddingBottom] = useState(SETTINGS.defaults.paddingBottom)
  const [fontSize, setFontSize] = useState(SETTINGS.defaults.fontSize)

  useEffect(() => {
    function loadAppId() {
      CACHE.loadValue(CACHE.APP_ID_KEY).then(setAppid);
      SETTINGS.load(Setting.PADDING_BOTTOM).then(setPaddingBottom)
      SETTINGS.load(Setting.FONTSIZE).then(setFontSize)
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
    isThereAnyDealService.getEditionPrices(appId)
      .then((result) => {
        if (cancelled) return
        if (result.length === 0) throw new Error("No deals found")
        setPrices(result)
        setIsVisible(true)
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

  const current: EditionPrice | undefined = prices[index]
  const multiple = prices.length > 1
  const editionLine = current && multiple && current.deal ? current.edition.name : ""
  const priceLine = current ? formatPrice(current, multiple) : label
  const counter = multiple ? ` (${index + 1}/${prices.length})` : ""
  
  return (
    <div
    className={staticClasses.PanelSectionTitle}

    onClick={async () => {
      current?.deal?.url && Navigation.NavigateToExternalWeb(current.deal.url)
    }}
    
    style={{
      width: 420,
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      flexWrap: "wrap",
      paddingLeft: 16,
      paddingRight: 16,
      paddingTop: 7,
      paddingBottom: paddingBottom,
      fontSize: fontSize,
      zIndex: 7002, // volume bar is 7000
      position: "fixed",
      bottom: 0, // position at the bottom of the screen
      left: '50%', // position at the middle of the screen
      transform: `translateX(-50%) translateY(${isVisible ? 0 : 100}%)`, // center the div and move it up or down based on appId
      transition: "transform 0.22s cubic-bezier(0, 0.73, 0.48, 1)",
    }}>
      {editionLine && (
        <div style={{ width: "100%", textAlign: "center", fontSize: "0.85em", opacity: 0.8, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {editionLine}
        </div>
      )}
      <div style={{ textAlign: "center" }}>{priceLine}{counter}</div>
    </div> 
  )
  
}

export default PriceComparison