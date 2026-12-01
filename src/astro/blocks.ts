import type { AstroComponentFactory } from "astro/runtime/server/index.js";
import { FORM_BLOCK_TYPE } from "../core/form-block.js";
import WaitlistBlock from "./WaitlistBlock.astro";

/** Read by EmDash through the descriptor's `componentsEntry`, keyed by Portable Text `_type`. */
export const blockComponents: Readonly<Record<typeof FORM_BLOCK_TYPE, AstroComponentFactory>> = {
  [FORM_BLOCK_TYPE]: WaitlistBlock,
};
