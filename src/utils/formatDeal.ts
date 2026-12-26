import { Deal } from "../models/Deal"

export type PriceDisplay = "current" | "low" | "both"

export const PRICE_DISPLAY_OPTIONS: { value: PriceDisplay; label: string }[] = [
    { value: "both", label: "Current and historical low" },
    { value: "current", label: "Current lowest price" },
    { value: "low", label: "Historical low only" },
]

function money(p: { amount: number; currency: string }): string {
    return `${p.currency} ${p.amount}`
}

/**
 * Price text for one deal, e.g.
 *   current: "Lowest price on Steam: USD 34.99"
 *   low:     "Historical low: USD 24.99"
 *   both:    "Lowest price on Steam: USD 34.99 · Low: USD 24.99"
 * withCut adds the discount after the current price: "USD 4.99 (-75%)".
 */
export function formatDeal(deal: Deal, display: PriceDisplay, withCut = false): string {
    const cut = withCut && deal.cut > 0 ? ` (-${deal.cut}%)` : ""
    const current = `Lowest price on ${deal.shop.name}: ${money(deal.price)}${cut}`
    const low = deal.lowestEver
    if (display === "current" || !low) return current
    if (display === "low") return `Historical low: ${money(low)}`
    return `${current} · Low: ${money(low)}`
}
