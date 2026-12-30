/**
 * spec.ts said in utility classes, shared by Tailwind and UnoCSS. Both scan
 * this file for class names, so every one is written out in full.
 */
import type { ClassMap } from "../spec";

// `transition-colors`, spelled out: UnoCSS's has a different property list and
// duration from Tailwind 4's.
const COLORS =
  "transition-[color,background-color,border-color,outline-color,text-decoration-color,fill,stroke] duration-150";

export const utilityClasses: ClassMap = {
  root: "flex flex-col min-h-screen bg-gray-50 text-gray-900",
  header: "bg-white border-b border-gray-200 sticky top-0 z-10",
  headerInner: "container mx-auto px-4 h-16 flex justify-between items-center",
  brand: "flex items-center gap-8",
  logo: "text-xl font-black tracking-tight text-blue-600",
  logoAccent: "font-light text-gray-400",
  navLink: "text-sm font-medium text-gray-600 hover:text-blue-600",
  cartButton: `relative p-2 text-gray-600 hover:text-blue-600 ${COLORS}`,
  cartIcon: "h-6 w-6",
  badge:
    "absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full border-2 border-white",
  main: "container mx-auto px-4 flex-1 py-8",
  grid: "grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6",
  card: "bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col",
  imageLink: "block h-48 overflow-hidden bg-gray-100",
  image: "w-full h-full object-cover",
  cardBody: "p-4 flex flex-col flex-1",
  titleLink: "block",
  title: `font-bold text-gray-900 mb-1 hover:text-blue-600 ${COLORS}`,
  description: "text-gray-500 text-sm line-clamp-2 mb-4 flex-1",
  cardFooter: "flex justify-between items-center pt-2 border-t border-gray-50",
  price: "font-bold text-lg text-gray-900",
  addButton:
    `bg-blue-600 text-white rounded-lg ${COLORS} px-4 py-2 text-sm font-medium hover:bg-blue-700 active:scale-95`,
  drawer:
    "fixed top-0 bottom-0 right-0 w-96 bg-white shadow-xl transition-transform ease-in-out duration-300 z-50 flex flex-col",
  drawerOpen: "translate-x-0",
  drawerClosed: "translate-x-full",
  drawerHeader: "p-4 border-b border-gray-200 flex justify-between items-center bg-gray-50",
  drawerTitle: "text-xl font-bold",
  drawerClose: "text-gray-500 hover:text-gray-900",
  drawerBody: "flex-1 overflow-y-auto p-4",
  empty: "text-gray-500 text-center mt-10",
  lines: "flex flex-col gap-4",
  line: "flex justify-between items-center border-b border-gray-200 pb-2",
  lineName: "font-medium",
  lineMeta: "text-sm text-gray-500",
  lineTotal: "font-bold",
  drawerFooter: "p-4 border-t border-gray-200 bg-gray-50 flex flex-col gap-4",
  totalRow: "flex justify-between items-center",
  totalLabel: "font-bold text-lg",
  totalValue: "font-bold text-xl text-green-600",
  checkout: "w-full bg-green-600 text-white py-3 rounded-lg font-bold hover:bg-green-700",
  overlay: "fixed top-0 right-0 bottom-0 left-0 bg-black/50 z-40",
  detail: "bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden",
  detailInner: "p-6",
  back: "text-blue-600 text-sm font-medium mb-6 inline-block hover:text-blue-700",
  detailGrid: "grid grid-cols-1 md:grid-cols-2 gap-8",
  detailImageBox: "bg-gray-100 rounded-lg aspect-square overflow-hidden",
  detailImage: "w-full h-full object-cover",
  detailCol: "flex flex-col",
  detailName: "text-3xl font-black text-gray-900 mb-2",
  detailPrice: "text-2xl font-bold text-blue-600 mb-6",
  detailText: "text-sm text-gray-600 mb-8",
  detailButton:
    `bg-blue-600 text-white rounded-lg ${COLORS} w-full py-3 px-6 font-bold text-lg shadow-md hover:bg-blue-700 hover:shadow-lg active:scale-95`,
};
