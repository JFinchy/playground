import { writable } from 'svelte/store';

/** Whether the cart drawer is open. Shared by the header button and the drawer. */
export const cartOpen = writable(false);
