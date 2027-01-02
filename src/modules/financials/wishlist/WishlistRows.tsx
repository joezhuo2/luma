import { useState } from "react";
import { m } from "framer-motion";
import { Check, ImageOff, Pencil, Plus, RefreshCw, ShoppingBag, Trash2, Undo2 } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { IconButton } from "@/components/ui/icon-button";
import { type CardValues } from "@/lib/cards/cardLayout";
import { money } from "@/lib/finance/finance";
import { EASE_OUT } from "@/lib/motion/motion";
import { itemKey } from "@/lib/items/items";
import type { DraftFor } from "@/lib/items/sendTo";
import { ItemActions } from "@/components/links/Related";
import { openExternal } from "@/lib/native/platform";
import { linkKey } from "@/lib/finance/productLink";
import { undoToast } from "@/lib/app/undo";
import { cartStore, readCart } from "./cart";
import {
  atTarget,
  AVAILABILITY_LABEL,
  newItem,
  price,
  priceStats,
  relink,
  sumByCurrency,
  type BudgetFit,
  type Cart,
  type CartLine,
  type Money,
  type WishItem,
} from "./model";
import { useWishlist, wishlist } from "./store";
import { errorText } from "@/lib/values";

export type Dialog = { kind: "edit" | "bought"; id: string } | { kind: "cart"; start?: string } | { kind: "new"; item: WishItem; from: DraftFor<"wish"> } | null;

const ROW = { initial: { opacity: 0, height: 0 }, animate: { opacity: 1, height: "auto" }, exit: { opacity: 0, height: 0 }, transition: { duration: 0.2, ease: EASE_OUT } };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
const moment = (iso: string) => new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Picture({ src }: { src: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-secondary/50 text-muted-foreground">
      {src && broken !== src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} className="h-full w-full object-contain" /> : <ImageOff className="h-4 w-4" aria-hidden="true" />}
    </div>
  );
}

function Name({ name, url }: { name: string; url: string | null }) {
  if (!url) return <p className="truncate text-sm font-medium">{name}</p>;
  return (
    <button type="button" title={name} onClick={() => void openExternal(url.replace(/^http:/, "https:")).catch(() => toast.error("The store could not be opened"))} className="block max-w-full truncate rounded text-left text-sm font-medium transition-colors hover:text-primary active:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
      {name}
    </button>
  );
}

export function Totals({ totals, unpriced }: { totals: Money[]; unpriced: number }) {
  return (
    <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
      <span data-private>{totals.map((t) => price(t.total, t.currency)).join(" + ")}</span>
      {unpriced > 0 && <span className="ml-2 text-xs font-normal text-muted-foreground">{unpriced} without a price</span>}
    </span>
  );
}

export function ItemRow({ item, fit, busy, parts, onDialog }: { item: WishItem; fit: BudgetFit | null; busy: boolean; parts: CardValues; onDialog: (d: Dialog) => void }) {
  const stats = priceStats(item);
  const show = (n: number) => price(n, stats!.current.currency);
  const accept = () => {
    wishlist.change(item.id, (i) => relink(i, i.moved));
    void wishlist.check(item.id);
  };
  const remove = () => undoToast(`${item.name} deleted`, wishlist.remove(item.id));
  return (
    <m.li {...ROW} data-item={itemKey({ kind: "wish", id: item.id })} className="overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 py-3">
        {parts.pictures && <Picture src={item.image} />}
        <div className="min-w-0 flex-1 basis-40 space-y-1">
          <Name name={item.name} url={item.url} />
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm tabular-nums">
            {stats ? <span data-private className="font-semibold">{show(stats.current.price)}</span> : <span className="text-muted-foreground">{busy ? "Reading the page" : "No price yet"}</span>}
            {!!stats?.discount && (
              <>
                <s data-private className="text-xs text-muted-foreground">{show(stats.current.listPrice as number)}</s>
                <span className="text-xs font-semibold text-accent">{stats.discount}% off</span>
              </>
            )}
            {item.availability && item.availability !== "in" && <span className="text-xs text-muted-foreground">{AVAILABILITY_LABEL[item.availability]}</span>}
            {item.priority !== "normal" && <span className="text-xs text-muted-foreground">{item.priority === "high" ? "High priority" : "Low priority"}</span>}
          </p>
          {stats && parts.history && (
            <p className="text-xs tabular-nums text-muted-foreground">
              Since {day(stats.since)}: lowest <span data-private>{show(stats.lowest)}</span> · highest <span data-private>{show(stats.highest)}</span>
              {stats.bestDiscount > 0 && ` · biggest discount ${stats.bestDiscount}%`}
            </p>
          )}
          {(item.target !== null || fit) && (
            <p className="flex flex-wrap gap-x-3 text-xs">
              {item.target !== null && <span data-private className={atTarget(item) ? "text-accent" : "text-muted-foreground"}>{stats ? `Target ${show(item.target)}` : `Target ${item.target}`}</span>}
              {fit && (
                <span className={fit.fits ? "text-accent" : "text-destructive"}>
                  {fit.fits ? "Fits" : "Over"} your {fit.name} budget, <span data-private>{fit.left >= 0 ? `${money(fit.left)} left` : `${money(-fit.left)} overspent`}</span>
                </span>
              )}
            </p>
          )}
          {item.notes && parts.notes && <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{item.notes}</p>}
          {item.error && !busy && (
            <p className="text-xs text-destructive">
              {item.error}. {stats ? `Showing the price from ${day(item.checkedAt ?? stats.current.at)}.` : "Your link is kept. Use Edit to type the details."}
            </p>
          )}
          {item.moved && !busy && (
            <div className="flex items-center gap-2">
              <Name name={item.moved} url={item.moved} />
              <IconButton icon={Check} label="Use this address" hint="Only if it is the same product" variant="ghost" onClick={accept} />
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          {item.boughtAt ? (
            <IconButton icon={Undo2} label="Back to the wishlist" hint="An expense you logged stays in The Vault" variant="ghost" onClick={() => wishlist.change(item.id, (i) => ({ ...i, boughtAt: null }))} />
          ) : (
            <>
              {item.url && <IconButton icon={RefreshCw} label="Check the price" hint={item.checkedAt ? `Last read ${moment(item.checkedAt)}` : undefined} variant="ghost" spinning={busy} disabled={busy} onClick={() => void wishlist.check(item.id)} />}
              <IconButton icon={Pencil} label="Edit" variant="ghost" onClick={() => onDialog({ kind: "edit", id: item.id })} />
              <IconButton icon={ShoppingBag} label="Mark as bought" variant="ghost" onClick={() => onDialog({ kind: "bought", id: item.id })} />
            </>
          )}
          <ItemActions item={{ kind: "wish", id: item.id, title: item.name }} className="flex h-8 w-8 items-center justify-center p-0 [&_svg]:h-4 [&_svg]:w-4" />
          <IconButton icon={Trash2} label="Delete" variant="ghost" onClick={remove} />
        </div>
      </div>
    </m.li>
  );
}

function CartRow({ line, store }: { line: CartLine; store: string }) {
  const { items } = useWishlist();
  const listed = items.some((i) => (line.url ? !!i.url && linkKey(i.url) === linkKey(line.url) : i.name === line.name && i.store === store));
  const add = () => {
    const now = new Date();
    const known = line.price !== null && line.currency;
    wishlist.add([newItem(line.url, now, { name: line.name, image: line.image, store, typed: ["name"], points: known ? [{ at: now.toISOString(), price: line.price as number, listPrice: null, currency: line.currency as string }] : [] })]);
  };
  return (
    <li className="flex items-center gap-3 py-3">
      <Picture src={line.image} />
      <div className="min-w-0 flex-1 space-y-1">
        <Name name={line.name} url={line.url} />
        <p className="text-sm tabular-nums">
          {line.price !== null && line.currency ? <span data-private>{price(line.price, line.currency)}</span> : <span className="text-muted-foreground">No price</span>}
          {line.quantity > 1 && <span className="text-xs text-muted-foreground"> × {line.quantity}</span>}
        </p>
      </div>
      <IconButton icon={listed ? Check : Plus} label={listed ? "On your wishlist" : "Add to the wishlist"} variant="ghost" disabled={listed} onClick={add} />
    </li>
  );
}

export function CartCard({ cart, onDialog }: { cart: Cart; onDialog: (d: Dialog) => void }) {
  const [busy, setBusy] = useState(false);
  const again = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await readCart(cart.url);
      if (result.state === "signed-out") onDialog({ kind: "cart", start: cart.url });
      else if (result.state === "changed") toast.error(`Luna found no cart at ${cartStore(cart.url)}`, { description: "The last cart it read is still shown." });
    } catch (err) {
      toast.error(`Your ${cart.store} cart could not be read`, { description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={`${cart.store} cart`}>
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 truncate font-medium">
          {cart.store} <span className="ml-1 text-xs font-normal text-muted-foreground">Read {moment(cart.at)}</span>
        </p>
        <Totals {...sumByCurrency(cart.lines)} />
        <div className="flex items-center gap-1">
          <IconButton icon={RefreshCw} label="Read the cart again" variant="ghost" spinning={busy} disabled={busy} onClick={() => void again()} />
          <IconButton icon={Trash2} label="Remove from Luna" hint="The cart in the store stays as it is" variant="ghost" onClick={() => undoToast(`${cart.store} cart removed from Luna`, wishlist.removeCart(cart.id))} />
        </div>
      </div>
      {cart.lines.length === 0 ? (
        <p className="pt-3 text-sm text-muted-foreground">This cart was empty.</p>
      ) : (
        <ul className="divide-y divide-border/40">
          {cart.lines.map((line, i) => (
            <CartRow key={`${line.url ?? line.name}:${i}`} line={line} store={cart.store} />
          ))}
        </ul>
      )}
    </section>
  );
}
