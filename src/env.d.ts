declare module "*.css?inline" {
  const css: string;
  export default css;
}

/** "closed" in the shipped build (REQ-UI-1); the e2e build uses "open" so tests can query it. */
declare const __GFD_SHADOW_MODE__: "open" | "closed";
