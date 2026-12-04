/** This self-contained handler is serialized into the trusted gallery sandbox. */
export function scrollToGalleryComponent(id: string): void {
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'instant' });
  document.getElementById(`${id}-heading`)?.focus({ preventScroll: true });
}
