/**
 * One color per framework, shared by every view that compares them (the
 * Performance Dashboard, the side-by-side compare page). Color follows the
 * framework, never its rank, so a chart filtered to three frameworks keeps
 * their colors.
 *
 * Validated with the dataviz palette checker in alphabetical order (how the
 * dashboard draws them): all checks pass; the worst adjacent CVD ΔE is 7.8
 * (phoenix/next), which is legal only with a second encoding, so every use
 * must also show the framework's name next to its color.
 */
export const FRAMEWORK_COLOR: Record<string, string> = {
  leptos: "#ee7fac",
  next: "#2a78d6",
  phoenix: "#7b2cbf",
  react: "#eb6834",
  solid: "#1baf7a",
  svelte: "#eda100",
};

export const FALLBACK_FRAMEWORK_COLOR = "#4a3aa7";

export const frameworkColor = (framework: string): string =>
  FRAMEWORK_COLOR[framework] ?? FALLBACK_FRAMEWORK_COLOR;
