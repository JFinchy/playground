/**
 * Every style in the lab, once, as plain CSS declarations. `pnpm generate`
 * writes each non-utility engine's native source from this, so all of them ship
 * the same rules; the utility engines say it again in utility classes
 * (engines/utility-classes.ts). `pnpm style-lab --check` compares the computed
 * style of every element against the Tailwind build.
 *
 * Longhands where StyleX requires them (borders); values are Tailwind 4's.
 */
export type Decl = Record<string, string>;

export interface Rule {
  base: Decl;
  hover?: Decl;
  active?: Decl;
  /** min-width 40rem, 48rem, 64rem, 80rem, 96rem */
  sm?: Decl;
  md?: Decl;
  lg?: Decl;
  xl?: Decl;
  xxl?: Decl;
}

export const BREAKPOINTS = { sm: "40rem", md: "48rem", lg: "64rem", xl: "80rem", xxl: "96rem" } as const;

const color = {
  white: "#fff",
  gray50: "oklch(98.5% 0.002 247.839)",
  gray100: "oklch(96.7% 0.003 264.542)",
  gray200: "oklch(92.8% 0.006 264.531)",
  gray400: "oklch(70.7% 0.022 261.325)",
  gray500: "oklch(55.1% 0.027 264.364)",
  gray600: "oklch(44.6% 0.03 256.802)",
  gray900: "oklch(21% 0.034 264.665)",
  blue600: "oklch(54.6% 0.245 262.881)",
  blue700: "oklch(48.8% 0.243 264.376)",
  red500: "oklch(63.7% 0.237 25.331)",
  green600: "oklch(62.7% 0.194 149.214)",
  green700: "oklch(52.7% 0.154 150.069)",
};

const text = {
  sm: { fontSize: "0.875rem", lineHeight: "1.25rem" },
  lg: { fontSize: "1.125rem", lineHeight: "1.75rem" },
  xl: { fontSize: "1.25rem", lineHeight: "1.75rem" },
  xxl: { fontSize: "1.5rem", lineHeight: "2rem" },
  xxxl: { fontSize: "1.875rem", lineHeight: "2.25rem" },
};

const shadow = {
  sm: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
  md: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  lg: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  xl: "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
};

const ease = "cubic-bezier(0.4, 0, 0.2, 1)";
const colors: Decl = {
  transitionProperty: "color, background-color, border-color, outline-color, text-decoration-color, fill, stroke",
  transitionTimingFunction: ease,
  transitionDuration: "150ms",
};

const flex: Decl = { display: "flex" };
const column: Decl = { display: "flex", flexDirection: "column" };
const between: Decl = { display: "flex", justifyContent: "space-between", alignItems: "center" };
const grow: Decl = { flexGrow: "1", flexShrink: "1", flexBasis: "0%" };
const fill: Decl = { width: "100%", height: "100%", objectFit: "cover" };
// One side's width, every side's colour: what `border-b border-gray-200` computes to.
const borderTop = (c: string): Decl => ({ borderTopWidth: "1px", borderTopStyle: "solid", borderColor: c });
const borderBottom = (c: string): Decl => ({ borderBottomWidth: "1px", borderBottomStyle: "solid", borderColor: c });
const border = (width: string, c: string): Decl => ({ borderWidth: width, borderStyle: "solid", borderColor: c });
const px = (v: string): Decl => ({ paddingLeft: v, paddingRight: v });
const py = (v: string): Decl => ({ paddingTop: v, paddingBottom: v });

const container: Rule = {
  base: { width: "100%", marginLeft: "auto", marginRight: "auto", ...px("1rem") },
  sm: { maxWidth: BREAKPOINTS.sm },
  md: { maxWidth: BREAKPOINTS.md },
  lg: { maxWidth: BREAKPOINTS.lg },
  xl: { maxWidth: BREAKPOINTS.xl },
  xxl: { maxWidth: BREAKPOINTS.xxl },
};

const button: Decl = { backgroundColor: color.blue600, color: color.white, borderRadius: "0.5rem", ...colors };

export const spec = {
  root: { base: { ...column, minHeight: "100vh", backgroundColor: color.gray50, color: color.gray900 } },
  header: { base: { backgroundColor: color.white, ...borderBottom(color.gray200), position: "sticky", top: "0", zIndex: "10" } },
  headerInner: { ...container, base: { ...container.base, ...between, height: "4rem" } },
  brand: { base: { ...flex, alignItems: "center", gap: "2rem" } },
  logo: { base: { ...text.xl, fontWeight: "900", letterSpacing: "-0.025em", color: color.blue600 } },
  logoAccent: { base: { fontWeight: "300", color: color.gray400 } },
  navLink: { base: { ...text.sm, fontWeight: "500", color: color.gray600 }, hover: { color: color.blue600 } },
  cartButton: { base: { position: "relative", padding: "0.5rem", color: color.gray600, ...colors }, hover: { color: color.blue600 } },
  cartIcon: { base: { width: "1.5rem", height: "1.5rem" } },
  badge: {
    base: {
      position: "absolute", top: "-0.5rem", right: "-0.5rem", backgroundColor: color.red500, color: color.white,
      fontSize: "10px", fontWeight: "700", width: "1.25rem", height: "1.25rem", display: "flex", alignItems: "center",
      justifyContent: "center", borderRadius: "calc(infinity * 1px)", ...border("2px", color.white),
    },
  },
  main: { ...container, base: { ...container.base, ...grow, ...py("2rem") } },
  grid: {
    base: { display: "grid", gridTemplateColumns: "repeat(1, minmax(0, 1fr))", gap: "1.5rem" },
    md: { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
    lg: { gridTemplateColumns: "repeat(4, minmax(0, 1fr))" },
  },
  card: {
    base: {
      backgroundColor: color.white, borderRadius: "0.75rem", ...border("1px", color.gray200), boxShadow: shadow.sm,
      transitionProperty: "all", transitionTimingFunction: ease, transitionDuration: "200ms", overflow: "hidden", ...column,
    },
    hover: { boxShadow: shadow.md },
  },
  imageLink: { base: { display: "block", height: "12rem", overflow: "hidden", backgroundColor: color.gray100 } },
  image: { base: fill },
  cardBody: { base: { padding: "1rem", ...column, ...grow } },
  titleLink: { base: { display: "block" } },
  title: { base: { fontWeight: "700", color: color.gray900, marginBottom: "0.25rem", ...colors }, hover: { color: color.blue600 } },
  description: {
    base: {
      color: color.gray500, ...text.sm, overflow: "hidden", display: "-webkit-box", WebkitBoxOrient: "vertical",
      WebkitLineClamp: "2", marginBottom: "1rem", ...grow,
    },
  },
  cardFooter: { base: { ...between, paddingTop: "0.5rem", ...borderTop(color.gray50) } },
  price: { base: { fontWeight: "700", ...text.lg, color: color.gray900 } },
  addButton: {
    base: { ...button, ...px("1rem"), ...py("0.5rem"), ...text.sm, fontWeight: "500" },
    hover: { backgroundColor: color.blue700 },
    active: { scale: "0.95" },
  },
  drawer: {
    base: {
      position: "fixed", top: "0", bottom: "0", right: "0", width: "24rem", backgroundColor: color.white,
      boxShadow: shadow.xl, transitionProperty: "transform, translate, scale, rotate",
      transitionTimingFunction: ease, transitionDuration: "300ms", zIndex: "50", ...column,
    },
  },
  drawerOpen: { base: { translate: "0 0" } },
  drawerClosed: { base: { translate: "100% 0" } },
  drawerHeader: { base: { padding: "1rem", ...borderBottom(color.gray200), ...between, backgroundColor: color.gray50 } },
  drawerTitle: { base: { ...text.xl, fontWeight: "700" } },
  drawerClose: { base: { color: color.gray500 }, hover: { color: color.gray900 } },
  drawerBody: { base: { ...grow, overflowY: "auto", padding: "1rem" } },
  empty: { base: { color: color.gray500, textAlign: "center", marginTop: "2.5rem" } },
  lines: { base: { ...column, gap: "1rem" } },
  line: { base: { ...between, ...borderBottom(color.gray200), paddingBottom: "0.5rem" } },
  lineName: { base: { fontWeight: "500" } },
  lineMeta: { base: { ...text.sm, color: color.gray500 } },
  lineTotal: { base: { fontWeight: "700" } },
  drawerFooter: { base: { padding: "1rem", ...borderTop(color.gray200), backgroundColor: color.gray50, ...column, gap: "1rem" } },
  totalRow: { base: between },
  totalLabel: { base: { fontWeight: "700", ...text.lg } },
  totalValue: { base: { fontWeight: "700", ...text.xl, color: color.green600 } },
  checkout: {
    base: { width: "100%", backgroundColor: color.green600, color: color.white, ...py("0.75rem"), borderRadius: "0.5rem", fontWeight: "700" },
    hover: { backgroundColor: color.green700 },
  },
  overlay: {
    base: { position: "fixed", top: "0", right: "0", bottom: "0", left: "0", backgroundColor: "color-mix(in oklab, #000 50%, transparent)", zIndex: "40" },
  },
  detail: {
    base: { backgroundColor: color.white, borderRadius: "0.75rem", boxShadow: shadow.sm, ...border("1px", color.gray200), overflow: "hidden" },
  },
  detailInner: { base: { padding: "1.5rem" } },
  back: {
    base: { color: color.blue600, ...text.sm, fontWeight: "500", marginBottom: "1.5rem", display: "inline-block" },
    hover: { color: color.blue700 },
  },
  detailGrid: {
    base: { display: "grid", gridTemplateColumns: "repeat(1, minmax(0, 1fr))", gap: "2rem" },
    md: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
  },
  detailImageBox: { base: { backgroundColor: color.gray100, borderRadius: "0.5rem", aspectRatio: "1 / 1", overflow: "hidden" } },
  detailImage: { base: fill },
  detailCol: { base: column },
  detailName: { base: { ...text.xxxl, fontWeight: "900", color: color.gray900, marginBottom: "0.5rem" } },
  detailPrice: { base: { ...text.xxl, fontWeight: "700", color: color.blue600, marginBottom: "1.5rem" } },
  detailText: { base: { ...text.sm, color: color.gray600, marginBottom: "2rem" } },
  detailButton: {
    base: { ...button, width: "100%", ...py("0.75rem"), ...px("1.5rem"), fontWeight: "700", ...text.lg, boxShadow: shadow.md },
    hover: { backgroundColor: color.blue700, boxShadow: shadow.lg },
    active: { scale: "0.95" },
  },
} satisfies Record<string, Rule>;

export type Slot = keyof typeof spec;
export type ClassMap = Record<Slot, string>;
