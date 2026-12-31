import { lazyCard } from "@/components/cards/lazyCard";
import { mailCards } from "./specs";

const detail = () => import("./DetailCards");

export default mailCards(
  {
    headlines: lazyCard(() => import("./HeadlinesCard")),
    "all-mail": lazyCard(() => import("./AllMailCard")),
    bills: lazyCard(() => detail().then((m) => ({ default: m.BillsCard }))),
    subscriptions: lazyCard(() => import("./SubscriptionsCard")),
    orders: lazyCard(() => detail().then((m) => ({ default: m.OrdersCard }))),
    security: lazyCard(() => detail().then((m) => ({ default: m.SecurityCard }))),
    accounts: lazyCard(() => import("./AccountsCard")),
  },
  true,
);
