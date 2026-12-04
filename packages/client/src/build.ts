import { DEV_BUILD } from "@whereabouts/shared/protocol/ticket"

/** The commit this bundle was built from (the Nix build sets it), or DEV_BUILD. */
export const CLIENT_BUILD: string = import.meta.env.VITE_BUILD ?? DEV_BUILD
