import { Field, PanelSection, PanelSectionRow } from 'decky-frontend-lib'
import { useEffect, useState } from 'react'
import { CACHE } from '../utils/Cache'
import { formatDeal, PriceDisplay } from '../utils/formatDeal'
import { DlcSale, isThereAnyDealService } from '../service/IsThereAnyDealService'

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; sales: DlcSale[] }
  | { status: "error"; message: string }

/**
 * Every on-sale DLC for the game whose store page is open, biggest discount first.
 * Rows are focusable so a controller can scroll through long lists.
 */
const DlcSalesSection = ({ enabled, display }: { enabled: boolean; display: PriceDisplay }) => {
  const [appId, setAppId] = useState<string>()
  const [state, setState] = useState<State>({ status: "idle" })

  useEffect(() => {
    const load = () => { CACHE.loadValue(CACHE.APP_ID_KEY).then(setAppId) }
    load()
    CACHE.subscribe("DlcSalesSection", load)
    return () => CACHE.unsubscribe("DlcSalesSection")
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!enabled || !appId) {
      setState({ status: "idle" })
      return
    }
    setState({ status: "loading" })
    isThereAnyDealService.getDlcSales(appId)
      .then((sales) => isThereAnyDealService.getDlcNames(sales, appId))
      .then((sales) => { if (!cancelled) setState({ status: "done", sales }) })
      .catch((e: Error) => { if (!cancelled) setState({ status: "error", message: e?.message ?? "Lookup failed" }) })
    return () => { cancelled = true }
  }, [appId, enabled])

  if (!enabled) return null

  let body
  if (!appId) {
    body = <div style={{ fontSize: 12 }}>Open a game's store page to see its DLC on sale.</div>
  } else if (state.status === "loading") {
    body = <div style={{ fontSize: 12 }}>Looking up DLC…</div>
  } else if (state.status === "error") {
    body = <div style={{ fontSize: 12 }}>{state.message}</div>
  } else if (state.status === "done" && state.sales.length === 0) {
    body = <div style={{ fontSize: 12 }}>No DLC on sale right now.</div>
  } else if (state.status === "done") {
    body = state.sales.map((sale) => (
      <PanelSectionRow key={sale.itadId}>
        <Field
          focusable
          highlightOnFocus
          padding="compact"
          label={sale.name}
          description={formatDeal(sale.deal, display, true)}
        />
      </PanelSectionRow>
    ))
  }

  const count = state.status === "done" && state.sales.length > 0 ? ` (${state.sales.length})` : ""
  return <PanelSection title={`DLC on sale${count}`}>{body}</PanelSection>
}

export default DlcSalesSection
