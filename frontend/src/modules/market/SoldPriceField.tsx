import { SOLD_PRICE_HINT, soldPrice } from './market';

/**
 * The optional final price when marking a sale done (requirement v2.32 §13.3). Starts empty on purpose:
 * prices are agreed in the chat, so the app never guesses one. Only the seller ever sees it.
 */
export function SoldPriceField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const bad = !soldPrice(value).ok;
  return (
    <label className="block">
      <span className="text-[12.5px] font-semibold text-ink">Sold for (optional)</span>
      <span className="mt-1 flex items-center gap-1.5">
        <span className="font-bold text-muted">$</span>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label="Sold for (optional), in dollars"
          aria-invalid={bad}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-10 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 text-base text-ink"
        />
      </span>
      <span className={`mt-1 block text-[11.5px] ${bad ? 'text-accent' : 'text-muted'}`}>{bad ? SOLD_PRICE_HINT : 'Only you see this.'}</span>
    </label>
  );
}
