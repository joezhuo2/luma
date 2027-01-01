import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CardFrame } from "@/components/cards/CardFrame";
import type { CardField, CardProps } from "@/components/cards/card";
import { useHomeBackdrops } from "@/lib/settings/homeExtras";
import { useImageBackdrop } from "@/lib/weather/imageBackdrop";

export type HomeCardProps = Partial<CardProps> & { onClick?: () => void };

const ITEMS: CardField = { key: "items", type: "number", label: "Items at most", min: 1, max: 20, default: 20 };
const EXTRA: CardField = { key: "extra", type: "switch", label: "Chart and extras", default: true, when: ({ w, h }) => w * h > 2 };
const LIST_ITEMS: CardField = { ...ITEMS, when: ({ w, h }) => w * h > 1 };

export const HOME_FIELDS: readonly CardField[] = [ITEMS, EXTRA];
export const LIST_FIELDS: readonly CardField[] = [LIST_ITEMS, EXTRA];
export const PORTAL_FIELDS: readonly CardField[] = [LIST_ITEMS];

export const homeSize = ({ w = 1, h = 1, settings = {} }: Partial<CardProps>) => ({
  w,
  h,
  max: typeof settings.items === "number" ? settings.items : 20,
  big: w * h > 2 && settings.extra !== false,
});

const SPACES = {
  orbit: ["home-space home-space-orbit h-full", "home-card-orbit"],
  atmosphere: ["home-space home-space-atmosphere h-full", "home-card-atmosphere"],
  engine: ["home-space home-space-engine h-full", "home-card-engine"],
  horizon: ["home-space home-space-horizon h-full", "home-card-horizon"],
  archive: ["home-space home-space-archive h-full", "home-card-archive"],
  nebula: ["home-space home-space-nebula h-full", "home-card-nebula"],
  portal: ["home-space home-space-portal h-full", "home-card-portal"],
} as const;

type Props = HTMLAttributes<HTMLDivElement> & {
  space: keyof typeof SPACES;
  image?: Parameters<typeof useImageBackdrop>[0];
  scene?: ReactNode;
  spaceProps?: HTMLAttributes<HTMLDivElement> & { style?: CSSProperties; [data: `data-${string}`]: string | true | undefined };
  icon?: LucideIcon;
  actions?: ReactNode;
  onOpen?: () => void;
  loading?: boolean;
};

function BackdropImage({ image }: { image: NonNullable<Props["image"]> }) {
  const { url, opacity } = useImageBackdrop(image, "card");
  return (
    <span aria-hidden="true" className="home-backdrop-scene">
      {url && <span className="home-backdrop-image" style={{ backgroundImage: `url("${url}")`, opacity }} />}
    </span>
  );
}

export function HomeCard({ space, image, scene, spaceProps, ...frame }: Props) {
  const on = useHomeBackdrops();
  if (!on) return <CardFrame {...frame} />;
  const [outer, surface] = SPACES[space];
  return (
    <div {...spaceProps} className={outer}>
      {scene}
      {image && <BackdropImage image={image} />}
      <CardFrame surface={surface} {...frame} />
    </div>
  );
}
