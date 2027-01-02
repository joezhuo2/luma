import { useContext, useId, useRef, useState, type ReactNode } from "react";
import { RefreshCw, X } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { Button } from "@/components/ui/button";
import { DialogTitle } from "@/components/ui/dialog";
import { DateField, ThemedSelect } from "@/components/ui/field-controls";
import { IconButton } from "@/components/ui/icon-button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { NumberInput } from "@/components/ui/number-input";
import { Switch } from "@/components/ui/switch";
import { useAppActions } from "@/contexts/AppContext";
import { useFinance } from "@/hooks/useFinance";
import type { Currency } from "@/lib/finance/fx";
import { isInstalled } from "@/lib/settings/installedModules";
import { wishItem } from "@/lib/items/itemSources";
import { leaveWhen, useOpened } from "@/lib/items/openItem";
import { isDesktop } from "@/lib/native/platform";
import { toLocalDateStr } from "@/lib/utils";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import { FIELD, useAccountOptions, useCategoryOptions } from "../shared";
import { AMAZON_CARTS, cartStore, openInPortal, readCart } from "./cart";
import { CURRENCIES, lastPoint, PRIORITIES, relink, safeLink, storeOf, typePrice, vaultCurrency, type OwnField, type Priority, type WishItem } from "./model";
import { wishlist } from "./store";
import { useDraft } from "./useDraft";
import { errorText } from "@/lib/values";

const LABEL = "text-xs text-muted-foreground";
const PANEL = "max-h-[90vh] max-w-md space-y-4 overflow-y-auto p-6";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <span className={LABEL}>{label}</span>
      {children}
    </div>
  );
}

function Head({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <DialogTitle className="min-w-0 truncate text-lg tracking-normal">{title}</DialogTitle>
      <IconButton icon={X} label="Close" variant="ghost" onClick={onClose} />
    </div>
  );
}

const typed = (value: string) => (Number(value) > 0 ? Math.round(Number(value) * 100) / 100 : null);

export function EditItemDialog({ item, onAdd, onClose }: { item: WishItem; onAdd?: (item: WishItem) => void; onClose: () => void }) {
  const last = lastPoint(item);
  const [initial] = useState(() => ({
    name: item.name,
    url: item.url ?? "",
    image: item.image ?? "",
    store: item.store,
    price: last ? String(last.price) : "",
    listPrice: last?.listPrice ? String(last.listPrice) : "",
    currency: last?.currency ?? "CAD",
    target: item.target ? String(item.target) : "",
    priority: item.priority as string,
    categoryId: item.categoryId,
    notes: item.notes,
  }));
  const { value: form, change, forget } = useDraft(onAdd ? null : `edit:${item.id}`, initial);
  const categories = useCategoryOptions();
  const edited = (field: keyof typeof initial) => form[field] !== initial[field];
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some(edited);
  const url = form.url.trim() ? safeLink(form.url) : null;
  const image = form.image.trim() ? safeLink(form.image) : null;
  const badUrl = !!form.url.trim() && !url;
  const badImage = !!form.image.trim() && !image?.startsWith("https:");
  const valid = !!form.name.trim() && !badUrl && !badImage;

  const leave = () => {
    forget();
    onClose();
  };
  useOpened(onAdd ? null : wishItem(item), leaveWhen(dirty, onClose));
  const save = () => {
    if (!valid) return;
    const own = (["name", "image", "store"] as OwnField[]).filter((f) => edited(f) && form[f].trim());
    const apply = (i: WishItem): WishItem => {
      const now = lastPoint(i);
      const price = edited("price") ? typed(form.price) : (now?.price ?? null);
      const link = edited("url") ? url : i.url;
      return {
        ...relink(i, link),
        name: edited("name") ? form.name.trim() : i.name,
        image: edited("image") ? image : i.image,
        store: edited("store") ? form.store.trim() || storeOf(link) : i.store,
        target: edited("target") ? typed(form.target) : i.target,
        priority: edited("priority") ? (form.priority as Priority) : i.priority,
        categoryId: edited("categoryId") ? form.categoryId : i.categoryId,
        notes: edited("notes") ? form.notes.trim() : i.notes,
        typed: [...new Set([...i.typed, ...own])].filter((f) => !edited(f) || form[f].trim()),
        points:
          price !== null && (edited("price") || edited("listPrice") || edited("currency"))
            ? typePrice(i.points, { at: new Date().toISOString(), price, listPrice: edited("listPrice") ? typed(form.listPrice) : (now?.listPrice ?? null), currency: edited("currency") ? form.currency : (now?.currency ?? form.currency) })
            : i.points,
      };
    };
    if (onAdd) onAdd(apply(item));
    else wishlist.change(item.id, apply);
    leave();
  };

  return (
    <ModalDialog onClose={leave} dirty={dirty} className={PANEL}>
      <Head title={onAdd ? "Add to the wishlist" : "Edit item"} onClose={onClose} />
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Name">
          <input data-autofocus aria-label="Name" value={form.name} onChange={(e) => change({ name: e.target.value })} className={FIELD} />
        </Field>
        <Field label="Link">
          <input aria-label="Link" aria-invalid={badUrl} value={form.url} onChange={(e) => change({ url: e.target.value })} className={FIELD} />
          {badUrl && <p className="text-xs text-destructive">Use a web address, such as https://store.com/item.</p>}
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Price">
            <NumberInput unstyled step="0.01" aria-label="Price" value={form.price} onChange={(e) => change({ price: e.target.value })} className={FIELD} />
          </Field>
          <Field label="List price">
            <NumberInput unstyled step="0.01" aria-label="List price" value={form.listPrice} onChange={(e) => change({ listPrice: e.target.value })} className={FIELD} />
          </Field>
          <Field label="Currency">
            <ThemedSelect aria-label="Currency" value={form.currency} onChange={(currency) => change({ currency })} options={[...new Set([form.currency, ...CURRENCIES])].map((c) => ({ value: c, label: c }))} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Target price (${form.currency})`}>
            <NumberInput unstyled step="0.01" aria-label="Target price" value={form.target} onChange={(e) => change({ target: e.target.value })} className={FIELD} />
          </Field>
          <Field label="Priority">
            <ThemedSelect aria-label="Priority" value={form.priority} onChange={(priority) => change({ priority })} options={PRIORITIES} />
          </Field>
          <Field label="Store">
            <input aria-label="Store" value={form.store} onChange={(e) => change({ store: e.target.value })} className={FIELD} />
          </Field>
          <Field label="Budget category">
            <ThemedSelect aria-label="Budget category" value={form.categoryId} onChange={(categoryId) => change({ categoryId })} options={categories} />
          </Field>
        </div>
        <Field label="Picture link">
          <input aria-label="Picture link" aria-invalid={badImage} value={form.image} onChange={(e) => change({ image: e.target.value })} className={FIELD} />
          {badImage && <p className="text-xs text-destructive">Use a picture address that starts with https://.</p>}
        </Field>
        <Field label="Notes">
          <textarea aria-label="Notes" rows={3} value={form.notes} onChange={(e) => change({ notes: e.target.value })} className={`${FIELD} resize-y`} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={leave}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={!valid}>
            {onAdd ? "Add" : "Save"}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}

export function BoughtDialog({ item, onClose }: { item: WishItem; onClose: () => void }) {
  const { addTransaction } = useAppActions();
  const { accounts } = useFinance();
  const last = lastPoint(item);
  const currency = vaultCurrency(last?.currency ?? null);
  const [initial] = useState(() => ({
    log: true,
    amount: last && currency ? String(last.price) : "",
    currency: currency ?? ("CAD" as Currency),
    date: toLocalDateStr(),
    categoryId: item.categoryId,
    accountId: accounts[0]?.id ?? "",
  }));
  const { value: form, change: set, forget } = useDraft(`bought:${item.id}`, initial);
  const cancel = () => {
    forget();
    onClose();
  };
  const categories = useCategoryOptions();
  const accountOptions = useAccountOptions();
  const [saving, setSaving] = useState(false);
  const amount = typed(form.amount);
  const valid = !form.log || (amount !== null && !!form.date);

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    const logged = !form.log || (await addTransaction({ name: item.name, amount: amount as number, type: "expense", categoryId: form.categoryId, date: form.date, accountId: form.accountId || null, currency: form.currency }).catch(() => false));
    setSaving(false);
    if (!logged) return void toast.error("The expense was not saved", { description: "The item is still on your wishlist. Try again." });
    wishlist.change(item.id, (i) => ({ ...i, boughtAt: new Date().toISOString() }));
    toast.success(form.log ? "Bought, and logged as an expense" : "Moved to Bought");
    cancel();
  };

  return (
    <ModalDialog onClose={onClose} locked={saving} className={PANEL}>
      <Head title={`Bought ${item.name}`} onClose={onClose} />
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="flex items-center justify-between gap-3 text-sm">
          Log as an expense
          <Switch checked={form.log} onCheckedChange={(log) => set({ log })} />
        </label>
        {form.log && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount paid">
              <NumberInput unstyled step="0.01" aria-label="Amount paid" value={form.amount} onChange={(e) => set({ amount: e.target.value })} className={FIELD} />
            </Field>
            <Field label="Currency">
              <ThemedSelect
                aria-label="Currency"
                value={form.currency}
                onChange={(c) => set({ currency: c as Currency })}
                options={[
                  { value: "CAD", label: "CAD" },
                  { value: "USD", label: "USD" },
                ]}
              />
            </Field>
            <Field label="Date">
              <DateField aria-label="Date" value={form.date} onChange={(date) => set({ date })} />
            </Field>
            <Field label="Category">
              <ThemedSelect aria-label="Category" value={form.categoryId} onChange={(categoryId) => set({ categoryId })} options={categories} />
            </Field>
            {accounts.length > 0 && (
              <Field label="Account">
                <ThemedSelect aria-label="Account" value={form.accountId} onChange={(accountId) => set({ accountId })} options={accountOptions} />
              </Field>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={cancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={!valid || saving}>
            {saving ? "Saving" : "Mark as bought"}
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}

const OTHER = "other";

export function CartDialog({ start, onClose, onDone }: { start?: string; onClose: () => void; onDone: () => void }) {
  const navigate = useContext(NoteNavigateContext);
  const known = !start || AMAZON_CARTS.some((s) => s.value === start);
  const { value: form, change, forget } = useDraft(start ? null : "cart", { store: known ? (start ?? AMAZON_CARTS[0].value) : OTHER, address: known ? "" : (start as string) });
  const [problem, setProblem] = useState<"signed-out" | string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = useRef(true);
  const hint = useId();
  const url = form.store === OTHER ? safeLink(form.address) : form.store;
  const secure = !!url?.startsWith("https:");

  const close = () => {
    open.current = false;
    onClose();
  };
  const read = async () => {
    if (!url || !secure || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await readCart(url);
      if (result.state === "done") {
        toast.success(result.cart.lines.length ? `${result.cart.lines.length} ${result.cart.lines.length === 1 ? "item" : "items"} read from your ${result.cart.store} cart` : `Your ${result.cart.store} cart is empty`);
        forget();
        if (open.current) onDone();
        return;
      }
      setProblem(result.state === "signed-out" ? "signed-out" : "Luna found no cart on that page. Check the address, or add the items by link.");
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const signIn = () => {
    if (!url) return;
    if (!isInstalled("portal")) return void toast.error("Install The Portal in Settings, Packages to sign in");
    const error = openInPortal(url);
    if (error) return void toast.error("The store could not be added to The Portal", { description: error });
    close();
    navigate?.("portal");
  };

  return (
    <ModalDialog onClose={close} described className={PANEL}>
      <Head title="Import a cart" onClose={close} />
      <p id={hint} className="text-sm text-muted-foreground">
        Luna opens your cart page with your sign-in from The Portal and only reads it. It never changes the cart or buys anything. Some stores, Amazon among them, forbid automated reading in their terms, so it is your choice to use this.
      </p>
      {isDesktop() ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void read();
          }}
        >
          <Field label="Store">
            <ThemedSelect aria-label="Store" value={form.store} disabled={busy} onChange={(store) => { change({ store }); setProblem(null); }} options={[...AMAZON_CARTS, { value: OTHER, label: "Another store" }]} />
          </Field>
          {form.store === OTHER && (
            <Field label="Address of your cart page">
              <input aria-label="Address of your cart page" placeholder="https://store.com/cart" disabled={busy} value={form.address} onChange={(e) => { change({ address: e.target.value }); setProblem(null); }} className={FIELD} />
              {!!form.address.trim() && !secure && <p className="text-xs text-destructive">Use an address that starts with https://.</p>}
            </Field>
          )}
          <div role="status">
            {problem && (
              <p className="text-sm text-destructive">{problem === "signed-out" ? `Sign in to ${url ? cartStore(url) : "the store"} in The Portal, then import again.` : problem}</p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            {problem === "signed-out" && (
              <Button type="button" size="sm" variant="outline" onClick={signIn}>
                Open in The Portal
              </Button>
            )}
            <Button type="submit" size="sm" disabled={!secure || busy}>
              {busy && <RefreshCw className="motion-safe:animate-spin" aria-hidden="true" />}
              {busy ? "Reading" : "Read my cart"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-sm">Carts can be read in the desktop app only.</p>
      )}
    </ModalDialog>
  );
}
