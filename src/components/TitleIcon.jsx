import {
  Armchair,
  Baby,
  Banknote,
  BookOpen,
  Briefcase,
  Building2,
  Cake,
  Calculator,
  CalendarDays,
  ChartColumn,
  ChartLine,
  ChartBar,
  Clock,
  Coins,
  Compass,
  Database,
  Ellipsis,
  Factory,
  FileText,
  Flame,
  Fuel,
  Gauge,
  GraduationCap,
  HandCoins,
  HandHeart,
  House,
  HouseHeart,
  History,
  Hourglass,
  Key,
  Landmark,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  List,
  Map,
  MapPin,
  Percent,
  PiggyBank,
  Receipt,
  RefreshCw,
  Scale,
  Ship,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Telescope,
  TrendingUp,
  TriangleAlert,
  User,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
  Zap,
} from "lucide-react";
import "./TitleIcon.css";

/**
 * The dashboard's one outline icon set (Lucide), by the names views.js and
 * the cards use. Every icon draws at the same stroke width (globals.css
 * svg.lucide).
 */
const ICONS = {
  dashboard: LayoutDashboard,
  tag: Tag,
  receipt: Receipt,
  briefcase: Briefcase,
  coins: Coins,
  house: House,
  key: Key,
  percent: Percent,
  trend: TrendingUp,
  line: ChartLine,
  bars: ChartColumn,
  hbars: ChartBar,
  users: Users,
  usersRound: UsersRound,
  userPlus: UserPlus,
  user: User,
  baby: Baby,
  landmark: Landmark,
  dots: Ellipsis,
  map: Map,
  pin: MapPin,
  list: List,
  cap: GraduationCap,
  armchair: Armchair,
  refresh: RefreshCw,
  fuel: Fuel,
  bolt: Zap,
  flame: Flame,
  clock: Clock,
  building: Building2,
  factory: Factory,
  calendar: CalendarDays,
  link: Link2,
  sliders: SlidersHorizontal,
  piggy: PiggyBank,
  cart: ShoppingCart,
  sparkle: Sparkles,
  calculator: Calculator,
  scale: Scale,
  ship: Ship,
  wallet: Wallet,
  lifebuoy: LifeBuoy,
  banknote: Banknote,
  handCoins: HandCoins,
  handHeart: HandHeart,
  compass: Compass,
  cake: Cake,
  layers: Layers,
  fileText: FileText,
  book: BookOpen,
  database: Database,
  alert: TriangleAlert,
  gauge: Gauge,
  telescope: Telescope,
  history: History,
  hourglass: Hourglass,
  houseHeart: HouseHeart,
};

/** Whether a name is one of the set's icons. */
export const hasTitleIcon = (name) => Boolean(ICONS[name]);

/**
 * A card's or dial's title icon: a small soft-tinted rounded square before
 * the title text, hidden from screen readers (the title says what the card
 * is). `bare` drops the square (tabs).
 */
export default function TitleIcon({ name, bare = false, size = 18, className }) {
  const Icon = ICONS[name];
  if (!Icon) return null;
  return (
    <span className={className ?? (bare ? undefined : "title-icon")} aria-hidden="true">
      <Icon size={size} aria-hidden="true" focusable="false" />
    </span>
  );
}
