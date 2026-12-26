import { Deal } from "../models/Deal"

export type PriceDisplay = "current" | "low" | "both"

export const PRICE_DISPLAY_OPTIONS: { value: PriceDisplay; label: string }[] = [
    { value: "both", label: "Current and historical low" },
    { value: "current", label: "Current lowest price" },
    { value: "low", label: "Historical low only" },
]

const formatters = new Map<string, Intl.NumberFormat>()

/** "$1.60", "€1.60", "CA$1.60": the currency's symbol and always two decimals. */
export function money(p: { amount: number; currency: string }): string {
    try {
        let formatter = formatters.get(p.currency)
        if (!formatter) {
            formatter = new Intl.NumberFormat(undefined, { style: "currency", currency: p.currency })
            formatters.set(p.currency, formatter)
        }
        return formatter.format(p.amount)
    } catch {
        return `${p.currency} ${p.amount.toFixed(2)}`
    }
}

/**
 * Price text for one deal, e.g.
 *   current: "Lowest price on Steam: $34.99"
 *   low:     "Historical low: $24.99"
 *   both:    "Lowest price on Steam: $34.99 · Low: $24.99"
 * withCut adds the discount after the current price: "$4.99 (-75%)".
 */
export function formatDeal(deal: Deal, display: PriceDisplay, withCut = false): string {
    const cut = withCut && deal.cut > 0 ? ` (-${deal.cut}%)` : ""
    const current = `Lowest price on ${deal.shop.name}: ${money(deal.price)}${cut}`
    const low = deal.lowestEver
    if (display === "current" || !low) return current
    if (display === "low") return `Historical low: ${money(low)}`
    return `${current} · Low: ${money(low)}`
}
