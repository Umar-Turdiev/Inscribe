/** A built-in host affordance, not a request to regenerate App or Widget code. */
export function isWidgetBackgroundOpenRequest(text: string): boolean {
  return /\bwidget\b/i.test(text) && /\b(?:tap(?:s|ped|ping)?|press(?:es|ed|ing)?|click(?:s|ed|ing)?|touch(?:es|ed|ing)?)\b/i.test(text) &&
    /\b(?:open(?:s|ing)?|launch(?:es|ing)?)\s+(?:(?:the|its|this|my|current|selected|full|directly|just)\s+){0,4}app\b/i.test(text) &&
    /\b(?:background|blank|empty|anywhere|anyehere)\b|\b(?:except|not)\b[^.;\n]{0,30}\bbuttons?\b/i.test(text) &&
    !/\b(?:don't|dont|do not|never)\b[^.;\n]{0,90}\b(?:open|launch)\b|\bnot\s+(?:to\s+)?(?:open|launch)\b/i.test(text) &&
    !/\b(?:make|change|set|turn|redesign|restyle|paint|add|colou?r|fonts?|layout|size|bigger|smaller|animation|transition|theme|style|data|records?|goals?|reset|delete|remove|vibration|haptic|sound|notification|menu|screen|page)\b|\b(?:new|another|different)\s+app\b/i.test(text);
}

/** Serialized into the owning widget's sandbox; native/custom controls retain their actions. */
export function installWidgetNavigation(doc: Document, open: () => Promise<unknown>, report: (reason: unknown) => void): () => void {
  const click = (event: MouseEvent) => {
    const target = event.target as Element | null;
    if (event.defaultPrevented || !target?.closest) return;
    if (target.closest('button,input,textarea,select,a,label,[role="button"],[role="slider"],[contenteditable]')) return;
    const custom = target.closest('[data-widget-interactive]');
    // Older generated widgets marked the whole root, unintentionally disabling background taps.
    if (custom && !custom.matches('.home-widget,#root')) return;
    void open().catch(report);
  };
  doc.addEventListener('click', click);
  return () => doc.removeEventListener('click', click);
}
