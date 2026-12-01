declare module "virtual:emdash-plugin-waitlist/config" {
  export const options: import("../options.js").BuildOptions;
}

/** `tsc` alone cannot read `.astro` files; `astro check` resolves them to the real component. */
declare module "*.astro" {
  const component: import("astro/runtime/server/index.js").AstroComponentFactory;
  export default component;
}
