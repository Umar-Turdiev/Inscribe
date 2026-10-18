import { scrollToGalleryComponent } from './gallery-navigation';

describe('gallery navigation', () => {
  it('scrolls and focuses the requested component without navigating the document', () => {
    const section = document.createElement('section');
    section.id = 'slider';
    const heading = document.createElement('h2');
    heading.id = 'slider-heading';
    heading.tabIndex = -1;
    section.append(heading);
    document.body.append(section);
    const scroll = vi.fn();
    section.scrollIntoView = scroll;
    const before = window.location.href;
    try {
      // Exercise the same serialized handler that runs inside srcdoc.
      const navigate = new Function('return (' + scrollToGalleryComponent.toString() + ')')();
      navigate('slider');
      expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
      expect(document.activeElement).toBe(heading);
      expect(window.location.href).toBe(before);
      expect(() => navigate('missing')).not.toThrow();
    } finally {
      section.remove();
    }
  });
});
