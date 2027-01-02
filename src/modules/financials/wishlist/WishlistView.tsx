import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Check, Copy, Heart, Plus, RefreshCw, ShoppingCart, X } from "lucide-react";
import { toast } from "@/lib/app/toast";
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
import { arrange, cardLayouts } from "@/lib/cards/cardLayout";
import { budgetLines, categorise } from "@/lib/finance/finance";
import { useBaseTransactions, useUsdCad } from "@/lib/finance/fx";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { useOpenRequest } from "@/lib/items/openItem";
import { spotItem } from "@/lib/items/spotItem";
import { draftNow, useLinkSent } from "@/hooks/useDraft";
import { linkKey } from "@/lib/finance/productLink";
import { toLocalDateStr } from "@/lib/utils";
import { CARD_TITLE, FIELD } from "../shared";
import { wishlistCards } from "../specs";
import { budgetFit, byStore, newItem, safeLink, type WishItem } from "./model";
import { useDamagedList, useReading, useWishlist, wishlist } from "./store";
import { useDraft } from "./useDraft";
import { BoughtDialog, CartDialog, EditItemDialog } from "./WishlistDialogs";
import { CartCard, type Dialog, ItemRow, Totals } from "./WishlistRows";

type Tab = "wishlist" | "carts" | "bought";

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
