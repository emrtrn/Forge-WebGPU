/** K11 permits desktop Chrome and Edge. Use product brands where the browser exposes them. */
export function supportsForgeBrowser(browser: Navigator): boolean {
  const hints = (browser as Navigator & {
    userAgentData?: { readonly mobile: boolean; readonly brands: readonly { readonly brand: string }[] };
  }).userAgentData;
  const agent = browser.userAgent;
  if (hints?.mobile || /\b(?:Android|Mobile|iPhone|iPad|iPod)\b/.test(agent)) return false;
  if (hints?.brands.length) return hints.brands.some(({ brand }) => brand === "Google Chrome" || brand === "Microsoft Edge");

  // Client Hints may be unavailable outside a secure context.
  return /\b(?:Chrome|HeadlessChrome|Edg)\/\d/.test(agent) &&
    !/\b(?:OPR|Vivaldi|YaBrowser|SamsungBrowser)\//.test(agent);
}
