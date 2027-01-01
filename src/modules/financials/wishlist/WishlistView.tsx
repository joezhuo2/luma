import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { Check, Copy, Heart, ImageOff, Pencil, Plus, RefreshCw, ShoppingBag, ShoppingCart, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { CardControls } from "@/components/cards/CardControls";
import { CardFrame } from "@/components/cards/CardFrame";
import { CardGrid } from "@/components/cards/CardGrid";
import type { CardProps } from "@/components/cards/card";
import { HeaderActions } from "@/components/layout/HeaderActions";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { PillTabs } from "@/components/ui/pill-tabs";
import { useFinancialCategories, useTransactions } from "@/contexts/AppContext";
import { useFinance } from "@/hooks/useFinance";
import { arrange, cardLayouts, type CardValues } from "@/lib/cards/cardLayout";
import { budgetLines, categorise, money } from "@/lib/finance/finance";
import { useBaseTransactions, useUsdCad } from "@/lib/finance/fx";
import { EASE_OUT } from "@/lib/motion/motion";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { itemKey } from "@/lib/items/items";
import { useOpenRequest } from "@/lib/items/openItem";
import type { DraftFor } from "@/lib/items/sendTo";
import { spotItem } from "@/lib/items/spotItem";
import { ItemActions } from "@/components/links/Related";
import { draftNow, useLinkSent } from "@/hooks/useDraft";
import { openExternal } from "@/lib/native/platform";
import { linkKey } from "@/lib/finance/productLink";
import { undoToast } from "@/lib/app/undo";
import { toLocalDateStr } from "@/lib/utils";
import { CARD_TITLE, FIELD } from "../shared";
import { wishlistCards } from "../specs";
import { cartStore, readCart } from "./cart";
import { atTarget, AVAILABILITY_LABEL, budgetFit, byStore, newItem, price, priceStats, relink, safeLink, sumByCurrency, type BudgetFit, type Cart, type CartLine, type Money, type WishItem } from "./model";
import { useDamagedList, useReading, useWishlist, wishlist } from "./store";
import { useDraft } from "./useDraft";
import { BoughtDialog, CartDialog, EditItemDialog } from "./WishlistDialogs";
import { errorText } from "@/lib/values";

type Tab = "wishlist" | "carts" | "bought";
type Dialog = { kind: "edit" | "bought"; id: string } | { kind: "cart"; start?: string } | { kind: "new"; item: WishItem; from: DraftFor<"wish"> } | null;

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

function Totals({ totals, unpriced }: { totals: Money[]; unpriced: number }) {
  return (
    <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
      <span data-private>{totals.map((t) => price(t.total, t.currency)).join(" + ")}</span>
      {unpriced > 0 && <span className="ml-2 text-xs font-normal text-muted-foreground">{unpriced} without a price</span>}
    </span>
  );
}

function ItemRow({ item, fit, busy, parts, onDialog }: { item: WishItem; fit: BudgetFit | null; busy: boolean; parts: CardValues; onDialog: (d: Dialog) => void }) {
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

function CartCard({ cart, onDialog }: { cart: Cart; onDialog: (d: Dialog) => void }) {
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

function DamagedNotice({ data }: { data: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data);
      setCopied(true);
    } catch {
      toast.error("The old data could not be copied", { description: "Click the Luna window, then try again." });
    }
  };
  return (
    <div role="alert" className="glass-card flex items-center gap-3 p-5">
      <p className="min-w-0 flex-1 text-sm">Your saved wishlist could not be read, so it was started again empty. Luna kept the old data: copy it to add your links again.</p>
      <IconButton icon={copied ? Check : Copy} label={copied ? "Copied" : "Copy the old data"} variant="ghost" onClick={() => void copy()} />
      <IconButton icon={X} label="Dismiss" variant="ghost" onClick={() => wishlist.dismissDamaged()} />
    </div>
  );
}

const WishlistContext = createContext<{ tab: Tab; setTab: (tab: Tab) => void; setDialog: (dialog: Dialog) => void } | null>(null);

function WishlistCard({ settings }: CardProps) {
  const { tab, setTab, setDialog } = useContext(WishlistContext)!;
  const { items, carts } = useWishlist();
  const reading = useReading();
  const transactions = useBaseTransactions();
  const categories = useFinancialCategories();
  const rate = useUsdCad();
  const budgets = useMemo(() => budgetLines(transactions, categories, toLocalDateStr().slice(0, 7)), [transactions, categories]);
  const open = items.filter((i) => !i.boughtAt);
  const bought = items.filter((i) => i.boughtAt);
  const groups = byStore(tab === "bought" ? bought : open);
  const fits = open.map((i) => budgetFit(i, budgets, rate)).filter((f) => f !== null);

  return (
    <CardFrame icon={Heart}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PillTabs<Tab>
            label="Wishlist sections"
            value={tab}
            onChange={setTab}
            items={[
              { id: "wishlist", label: "Wanted", count: open.length },
              { id: "carts", label: "Carts", count: carts.length },
              { id: "bought", label: "Bought", count: bought.length },
            ]}
          />
          {tab === "wishlist" && fits.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {fits.filter((f) => f.fits).length} of {fits.length} fit this month's budgets, each on its own
            </p>
          )}
        </div>

        {tab === "carts" ? (
          carts.length === 0 ? (
            <div className="space-y-3 text-sm text-muted-foreground">
              <p>No carts read yet.</p>
              <IconButton icon={ShoppingCart} label="Import a cart" onClick={() => setDialog({ kind: "cart" })} />
            </div>
          ) : (
            carts.map((cart) => <CartCard key={cart.id} cart={cart} onDialog={setDialog} />)
          )
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tab === "bought" ? "Nothing bought yet." : "Nothing on your wishlist yet. Paste a product link above."}</p>
        ) : (
          groups.map((group) => (
            <section key={group.store.toLowerCase()} aria-label={group.store}>
              <div className="flex items-center justify-between gap-3">
                <p className={`min-w-0 truncate ${CARD_TITLE}`}>{group.store}</p>
                <Totals totals={group.totals} unpriced={group.unpriced} />
              </div>
              <ul className="divide-y divide-border/40">
                <AnimatePresence initial={false}>
                  {group.items.map((item) => (
                    <ItemRow key={item.id} item={item} fit={item.boughtAt ? null : budgetFit(item, budgets, rate)} busy={reading.has(item.id)} parts={settings} onDialog={setDialog} />
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          ))
        )}
      </div>
    </CardFrame>
  );
}

const CARDS = wishlistCards(WishlistCard);

export default function WishlistView() {
  const { items } = useWishlist();
  const damaged = useDamagedList();
  const [tab, setTab] = useState<Tab>("wishlist");
  const [dialog, setDialog] = useState<Dialog>(null);
  const { value: draft, change, forget } = useDraft("link", { link: "" });
  const [wrong, setWrong] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const running = useRef(false);
  const history = useTransactions();
  const { rules } = useFinance();

  const open = items.filter((i) => !i.boughtAt);
  const editing = dialog && "id" in dialog ? items.find((i) => i.id === dialog.id) : undefined;

  const listed = (url: string, except?: string) => wishlist.getState().items.find((i) => i.id !== except && !i.boughtAt && i.url && linkKey(i.url) === linkKey(url));
  const alreadyListed = (item: WishItem) => toast.info("Already on your wishlist", { description: item.name });

  const reveal = (next: Tab) => {
    setTab(next);
    const layout = cardLayouts.get("financials");
    if (layout.hidden.includes("wishlist")) cardLayouts.show("financials", "wishlist", arrange(layout, CARDS));
  };

  useOpenRequest("wish", (asked) => {
    const item = items.find((i) => i.id === asked.id);
    if (!item) return void toast("That wishlist item no longer exists");
    reveal(item.boughtAt ? "bought" : "wishlist");
    return spotItem(asked);
  });

  const linkSent = useLinkSent();
  const sent = useAppUi((s) => s.draft?.target === "wish");
  useEffect(() => {
    const from = sent ? draftNow("wish") : null;
    if (from) setDialog({ kind: "new", from, item: newItem(from.fields.url ? safeLink(from.fields.url) : null, new Date(), { name: from.fields.name, typed: ["name"] }) });
  }, [sent]);
  const closeNew = () => {
    if (draftNow("wish")) appUi.setDraft(null);
    setDialog(null);
  };

  const add = async () => {
    const url = safeLink(draft.link);
    if (!url) return setWrong(true);
    change({ link: "" });
    forget();
    reveal("wishlist");
    const known = listed(url);
    if (known) return void alreadyListed(known);
    const item = newItem(url, new Date());
    wishlist.add([item]);
    const read = await wishlist.check(item.id);
    const now = wishlist.getState().items.find((i) => i.id === item.id);
    if (!now?.url) return;
    const twin = listed(now.url, now.id);
    if (twin) {
      wishlist.remove(now.id);
      return void alreadyListed(twin);
    }
    if (!now.categoryId) {
      const categoryId = categorise(now.name, rules, history);
      if (categoryId) wishlist.change(item.id, (i) => ({ ...i, categoryId: i.categoryId || categoryId }));
    }
    if (!read) setDialog((d) => d ?? { kind: "edit", id: item.id });
  };

  const refresh = async () => {
    if (running.current) return;
    running.current = true;
    setRefreshing(true);
    const due = open.filter((i) => i.url);
    let failed = 0;
    for (const item of due) {
      if (!(await wishlist.check(item.id))) failed++;
      await new Promise((ok) => setTimeout(ok, 800));
    }
    running.current = false;
    setRefreshing(false);
    if (failed) toast.error(`${failed} of ${due.length} prices could not be read`, { description: "Their last prices are kept." });
    else toast.success("Prices are up to date");
  };

  const shared = useMemo(() => ({ tab, setTab, setDialog }), [tab]);

  return (
    <div className="space-y-4">
      {damaged && <DamagedNotice data={damaged} />}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="flex min-w-0 flex-1 basis-72 items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <input
              aria-label="Product link"
              aria-invalid={wrong}
              placeholder="Paste a product link"
              value={draft.link}
              onChange={(e) => {
                change({ link: e.target.value });
                setWrong(false);
              }}
              className={`${FIELD} min-w-0 flex-1 basis-56`}
            />
            <Button type="submit" size="sm" disabled={!draft.link.trim()}>
              <Plus aria-hidden="true" /> Add
            </Button>
          </form>
          <HeaderActions
            section="wishlist"
            actions={[
              { id: "cart", icon: ShoppingCart, label: "Import a cart", onSelect: () => setDialog({ kind: "cart" }) },
              { id: "refresh", icon: RefreshCw, label: "Check all prices", hint: "Luna also checks each price about once a day", busy: refreshing, disabled: !open.some((i) => i.url), onSelect: () => void refresh() },
            ]}
          />
          <CardControls page="financials" cards={CARDS} />
        </div>
        {wrong && <p role="alert" className="text-xs text-destructive">That is not a link. Copy the address of the product page and paste it here.</p>}
      </div>

      <WishlistContext.Provider value={shared}>
        <CardGrid page="financials" cards={CARDS} />
      </WishlistContext.Provider>

      <AnimatePresence>
        {dialog?.kind === "edit" && editing && <EditItemDialog key={`edit:${editing.id}`} item={editing} onClose={() => setDialog(null)} />}
        {dialog?.kind === "new" && (
          <EditItemDialog
            key="new"
            item={dialog.item}
            onAdd={(item) => {
              wishlist.add([item]);
              linkSent(dialog.from, { id: item.id, title: item.name });
              reveal("wishlist");
              if (item.url) void wishlist.check(item.id);
            }}
            onClose={closeNew}
          />
        )}
        {dialog?.kind === "bought" && editing && <BoughtDialog key={`bought:${editing.id}`} item={editing} onClose={() => setDialog(null)} />}
        {dialog?.kind === "cart" && (
          <CartDialog
            key="cart"
            start={dialog.start}
            onClose={() => setDialog(null)}
            onDone={() => {
              setDialog(null);
              reveal("carts");
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
