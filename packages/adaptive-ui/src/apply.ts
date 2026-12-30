import type { ClassifierState } from './classifier'

/**
 * The whole effect on the page: two attributes for CSS to react to. Nothing is moved,
 * focused or animated. Pass null to remove them.
 */
export function apply(root: Element, state: ClassifierState | null): void {
  if (state) root.setAttribute('data-aui-state', state.state)
  else root.removeAttribute('data-aui-state')
  if (state?.struggling) root.setAttribute('data-aui-friction', 'high')
  else root.removeAttribute('data-aui-friction')
}
